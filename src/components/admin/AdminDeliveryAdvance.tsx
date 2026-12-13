import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  BarChart3,
  Calendar,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  Eye,
  FileText,
  Filter,
  History,
  Info,
  MapPin,
  Package,
  Phone,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Truck,
  Undo2,
  User,
  X,
} from 'lucide-react';
import type {
  AdvanceGateway,
  AdvanceSource,
  Order,
  Product,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types';
import { ClickableOrderId } from '../common/ClickableOrderId';
import { useLanguage } from '../../context/LanguageContext';
import { saveSettingsToDB, updateOrderInDB } from '../../lib/firebase';
import { hasPermission } from '../../lib/permissions';
import { CodPaymentsSkeleton } from '../PageSkeletons';
import {
  patchMasterPaymentOptions,
  resolveMasterPaymentOptions,
  type MasterPaymentOptions,
} from '../../utils/paymentOptionsMaster';
import { isTestOrderRecord } from '../../utils/codCollectionEngine';
import {
  buildNormalizedAdvanceRecords,
  CANONICAL_ADVANCE_GATEWAYS,
  cancelAdvanceEntry,
  computeAdvanceSummaryMetrics,
  createManualAdvanceEntry,
  findDuplicateAdvanceTrxId,
  getActiveVerifiedAdvanceTotalForOrder,
  getAdvanceGatewayLabel,
  getAdvanceSourceLabel,
  getAdvanceStatusLabel,
  getSuggestedManualAdvanceAmount,
  isCashAdvanceGateway,
  isOrderTerminalCancelledOrReturned,
  isWalletAdvanceGateway,
  refundAdvanceEntry,
  resolveStaffActor,
  verifyAdvanceEntry,
  type AdvanceDisplayStatus,
  type NormalizedAdvanceRecord,
} from '../../utils/advancePaymentEngine';
import { printAdvancePaymentReceipt } from '../../utils/premiumPdfTemplate';

interface AdminDeliveryAdvanceProps {
  orders: Order[];
  products?: Product[];
  onVerifyPayment: (orderId: string) => void;
  onUpdateOrderStatus?: (
    orderId: string,
    status: any,
    courier?: string,
    tracking?: string
  ) => void;
  onUpdateOrder?: (orderId: string, updates: Partial<Order>) => void | Promise<void>;
  onOpenOrderDetails?: (order: Order) => void;
  onOpenInvoice?: (order: Order) => void;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: Record<string, any>
  ) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  effectivePermissions?: string[];
  settings?: SiteSettings;
  onUpdateSettings?: (settings: SiteSettings) => void | Promise<void>;
  isLoading?: boolean;
}

type AdvanceViewTab =
  | 'all'
  | 'delivery'
  | 'full'
  | 'pending'
  | 'verified'
  | 'adjusted'
  | 'refunded'
  | 'cancelled'
  | 'landing_settings';

type DateRangeFilter = 'all' | 'today' | 'week' | 'month';
type SourceFilter = 'all' | AdvanceSource;
type SortOption = 'newest' | 'amount_desc' | 'amount_asc';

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

function gatewayToFilterKey(gw: AdvanceGateway): string {
  if (gw === 'Bank Transfer') return 'bank';
  return gw.toLowerCase();
}

function csvEscape(val: string | number | undefined | null): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/* ============================================================================
 * C1: Advance Type Split Donut Chart (clean type breakdown — no mixed totals row)
 * ========================================================================== */
interface DonutSlice {
  id: 'delivery' | 'full' | 'pending' | 'refunded';
  label: string;
  value: number;
  count: number;
  color: string;
}

const AdvanceSplitDonutChart: React.FC<{
  slices: DonutSlice[];
  activeTab: AdvanceViewTab;
  onSelectSlice: (id: 'delivery' | 'full' | 'pending' | 'refunded') => void;
  isBn: boolean;
}> = ({ slices, activeTab, onSelectSlice, isBn }) => {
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
          {isBn ? 'অগ্রিম ধরন বিভাজন' : 'Advance Type Split'}
        </h3>
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-5">
        <div className="relative w-[168px] h-[168px] shrink-0">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            className="w-full h-full -rotate-90"
            role="img"
            aria-label={isBn ? 'অগ্রিম ধরন বিভাজন' : 'Advance Type Split'}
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
                  className="cursor-pointer transition-all duration-150"
                  onMouseEnter={() => setHoveredId(seg.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onClick={() => onSelectSlice(seg.id)}
                />
              );
            })}
          </svg>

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

        <div className="flex-1 w-full space-y-1.5">
          {slices.map((s) => {
            const canFilter = hasData && s.value > 0;
            const isSelected = activeTab === s.id;
            return (
              <button
                key={s.id}
                type="button"
                disabled={!canFilter}
                onClick={() => {
                  if (canFilter) onSelectSlice(s.id);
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
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * C2: Advance Collections by Gateway Bar Chart (includes ক্যাশ, no cryptic badge)
 * ========================================================================== */
interface GatewayRow {
  gateway: AdvanceGateway;
  label: string;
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
          {isBn ? 'মাধ্যম অনুযায়ী অগ্রিম সংগ্রহ' : 'Advance Collections by Gateway'}
        </h3>
      </div>

      <div className="space-y-2.5">
        {rows.map((row) => {
          const pct =
            hasData && niceMax > 0
              ? Math.max(row.amount > 0 ? 4 : 0, (row.amount / niceMax) * 100)
              : 0;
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
              } ${
                hasData && row.amount > 0
                  ? 'hover:bg-[#FFF9EC]/70 dark:hover:bg-slate-800/60 cursor-pointer'
                  : 'cursor-default'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {row.label}
                </span>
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

        {hasData && niceMax > 0 && (
          <div className="flex items-center justify-between text-[10px] font-medium text-slate-400 dark:text-slate-500 pt-1 border-t border-[#EAE0C8]/60 dark:border-slate-800 tabular-nums">
            <span>{formatTaka(0, isBn)}</span>
            <span>{formatTaka(Math.round(niceMax / 2), isBn)}</span>
            <span>{formatTaka(niceMax, isBn)}</span>
          </div>
        )}
      </div>

      <div className="mt-4 pt-3 border-t border-[#EAE0C8] dark:border-slate-800">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {rows.map((row) => (
            <div
              key={`${row.gateway}-summary`}
              className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FFF9EC]/70 dark:bg-slate-800/60 border border-[#EAE0C8]/70 dark:border-slate-800 text-[11px]"
            >
              <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                {row.label}
              </span>
              <span className="tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                <span className="text-slate-400 dark:text-slate-500">
                  {isBn ? `${formatNumber(row.count, true)}টি` : row.count}
                </span>
                {' · '}
                <strong className="text-slate-900 dark:text-white">
                  {formatTaka(row.amount, isBn)}
                </strong>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * C3: Daily Advance Collection Trend Chart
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
            const vH =
              d.verifiedAmount > 0 ? Math.max(3, (d.verifiedAmount / niceMax) * plotH) : 0;
            const pH =
              d.pendingAmount > 0 ? Math.max(3, (d.pendingAmount / niceMax) * plotH) : 0;
            const showDate =
              data.length <= 8 ||
              idx === 0 ||
              idx === data.length - 1 ||
              idx % Math.ceil(data.length / 6) === 0;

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
  products = [],
  onUpdateOrder,
  onOpenOrderDetails,
  onOpenInvoice,
  onRecordAuditLog,
  currentRole,
  currentStaff,
  effectivePermissions,
  settings,
  onUpdateSettings,
  isLoading = false,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const handleDownloadAdvanceReceipt = (record: NormalizedAdvanceRecord) => {
    printAdvancePaymentReceipt({
      record,
      settings,
      products,
      language: isBn ? 'bn' : 'en',
    });
  };

  const canVerifyAdvance = useMemo(
    () =>
      hasPermission(
        currentRole,
        effectivePermissions ?? currentStaff?.permissions,
        'payments.verify'
      ),
    [currentRole, effectivePermissions, currentStaff?.permissions]
  );

  // Filters & view state
  const [activeTab, setActiveTab] = useState<AdvanceViewTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [gatewayFilter, setGatewayFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [dateFilter, setDateFilter] = useState<DateRangeFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [chartsOpen, setChartsOpen] = useState<boolean>(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Action feedback banner
  const [bannerFeedback, setBannerFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Detail modal state (tracks `${order.id}::${entry.id}` so live `orders` state refreshes it automatically)
  const [selectedRecordKey, setSelectedRecordKey] = useState<string | null>(null);
  const [busyRecordKey, setBusyRecordKey] = useState<string | null>(null);

  // Manual Entry Modal state ("অগ্রিম যোগ করুন")
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualOrderQuery, setManualOrderQuery] = useState('');
  const [manualOrderId, setManualOrderId] = useState<string>('');
  const [manualType, setManualType] = useState<'delivery_only' | 'full'>('delivery_only');
  const [manualAmount, setManualAmount] = useState<string>('');
  const [manualGateway, setManualGateway] = useState<AdvanceGateway>('bKash');
  const [manualSenderNumber, setManualSenderNumber] = useState('');
  const [manualTrxId, setManualTrxId] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSubmitting, setManualSubmitting] = useState(false);

  // Cancel ("বাতিল করুন") Modal state
  const [cancelTarget, setCancelTarget] = useState<NormalizedAdvanceRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  // Refund ("ফেরত দিন") Modal state
  const [refundTarget, setRefundTarget] = useState<NormalizedAdvanceRecord | null>(null);
  const [refundGateway, setRefundGateway] = useState<AdvanceGateway>('bKash');
  const [refundNumber, setRefundNumber] = useState('');
  const [refundTrxId, setRefundTrxId] = useState('');
  const [refundNote, setRefundNote] = useState('');
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refundSubmitting, setRefundSubmitting] = useState(false);

  // Payment Option Settings save feedback state
  const [settingsSaveState, setSettingsSaveState] = useState<
    { status: 'idle' | 'saving' | 'saved' | 'error'; text?: string }
  >({ status: 'idle' });

  const masterPaymentOptions = useMemo(
    () => resolveMasterPaymentOptions(settings),
    [settings]
  );

  const showToast = (type: 'success' | 'error', text: string) => {
    setBannerFeedback({ type, text });
    if (type === 'success') {
      setTimeout(() => {
        setBannerFeedback((cur) => (cur?.text === text ? null : cur));
      }, 4500);
    }
  };

  const persistOrderUpdates = async (orderId: string, updates: Partial<Order>) => {
    if (onUpdateOrder) {
      await Promise.resolve(onUpdateOrder(orderId, updates));
    } else {
      await updateOrderInDB(orderId, updates);
    }
  };

  const handleToggleMasterPaymentOption = async (
    key: keyof MasterPaymentOptions,
    checked: boolean
  ) => {
    setSettingsSaveState({
      status: 'saving',
      text: isBn ? 'সংরক্ষণ হচ্ছে...' : 'Saving...',
    });
    try {
      const baseSettings = settings || ({} as SiteSettings);
      const updated = patchMasterPaymentOptions(baseSettings, { [key]: checked });
      const patchOnly: Partial<SiteSettings> = {
        enableCod: updated.enableCod,
        enableDeliveryOnlyPayment: updated.enableDeliveryOnlyPayment,
        enableFullPayment: updated.enableFullPayment,
      };
      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(patchOnly as SiteSettings));
      } else {
        await saveSettingsToDB(updated);
      }
      setSettingsSaveState({
        status: 'saved',
        text: isBn ? 'সংরক্ষিত হয়েছে' : 'Saved',
      });
      setTimeout(() => {
        setSettingsSaveState((cur) => (cur.status === 'saved' ? { status: 'idle' } : cur));
      }, 3000);
    } catch (err: any) {
      setSettingsSaveState({
        status: 'error',
        text: err?.message || (isBn ? 'সংরক্ষণ ব্যর্থ হয়েছে।' : 'Failed to save.'),
      });
    }
  };

  const safeOrders = useMemo(
    () => (Array.isArray(orders) ? orders : []).filter((o) => Boolean(o && o.id && !isTestOrderRecord(o))),
    [orders]
  );

  // Eligible unpaid / partially paid non-test orders for Manual Advance Entry
  const manualEligibleOrders = useMemo(() => {
    const q = manualOrderQuery.trim().toLowerCase();
    return safeOrders
      .filter((o) => {
        if (isOrderTerminalCancelledOrReturned(o)) return false;
        const total = Math.max(0, Math.round(Number(o.totalAmount || 0)));
        const activeVerified = getActiveVerifiedAdvanceTotalForOrder(o);
        const codPaid =
          o.paymentStatus === 'Paid' || Number(o.codCollectedAmount || 0) >= total;
        if (codPaid && activeVerified >= total) return false;
        return total - activeVerified > 0;
      })
      .filter((o) => {
        if (!q) return true;
        return (
          o.id.toLowerCase().includes(q) ||
          (o.customerName || '').toLowerCase().includes(q) ||
          (o.customerMobile || '').toLowerCase().includes(q) ||
          (o.deliveryMobile || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 25);
  }, [safeOrders, manualOrderQuery]);

  const selectedManualOrder = useMemo(
    () => safeOrders.find((o) => o.id === manualOrderId) || null,
    [safeOrders, manualOrderId]
  );

  // Live duplicate TrxID detection inside Manual Advance form
  const manualDuplicateCollision = useMemo(() => {
    if (isCashAdvanceGateway(manualGateway) || !manualTrxId.trim()) return null;
    return findDuplicateAdvanceTrxId(manualTrxId, safeOrders);
  }, [manualGateway, manualTrxId, safeOrders]);

  // All normalized advance records (test orders excluded)
  const allAdvanceRecords = useMemo(
    () => buildNormalizedAdvanceRecords(safeOrders),
    [safeOrders]
  );

  const selectedRecord = useMemo(
    () =>
      selectedRecordKey
        ? allAdvanceRecords.find((r) => r.key === selectedRecordKey) || null
        : null,
    [allAdvanceRecords, selectedRecordKey]
  );

  // Freshness timestamp
  const lastUpdatedText = useMemo(() => {
    let latestTs = 0;
    allAdvanceRecords.forEach((r) => {
      [r.entry.verifiedAt, r.entry.recordedAt, r.order.updatedAt, r.order.createdAt].forEach(
        (iso) => {
          if (!iso) return;
          const t = new Date(iso).getTime();
          if (!Number.isNaN(t) && t > latestTs) latestTs = t;
        }
      );
    });
    const refDate = latestTs > 0 ? new Date(latestTs) : new Date();
    return formatAbsoluteDateTime(refDate, isBn);
  }, [allAdvanceRecords, isBn]);

  // Date-scoped advance records
  const dateScopedRecords = useMemo(() => {
    if (dateFilter === 'all') return allAdvanceRecords;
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

    return allAdvanceRecords.filter((r) => {
      const k = getDhakaDateKey(r.entry.recordedAt || r.order.createdAt);
      if (!k) return false;
      return k >= minKey && k <= todayKey;
    });
  }, [allAdvanceRecords, dateFilter]);

  const dateRangeLabel = useMemo(() => {
    if (dateFilter === 'today') return isBn ? 'আজ' : 'Today';
    if (dateFilter === 'week') return isBn ? 'বিগত ৭ দিন' : 'Past 7 Days';
    if (dateFilter === 'month') return isBn ? 'এই মাস' : 'This Month';
    return isBn ? 'সব তারিখ' : 'All Dates';
  }, [dateFilter, isBn]);

  const metrics = useMemo(
    () => computeAdvanceSummaryMetrics(dateScopedRecords),
    [dateScopedRecords]
  );

  // Counts for filter chips
  const chipCounts = useMemo(() => {
    let delivery = 0;
    let full = 0;
    let pending = 0;
    let verified = 0;
    let adjusted = 0;
    let refunded = 0;
    let cancelled = 0;

    for (const r of dateScopedRecords) {
      if (r.advanceType === 'delivery_only') delivery += 1;
      else full += 1;

      if (r.displayStatus === 'pending_verification') pending += 1;
      else if (r.displayStatus === 'verified') verified += 1;
      else if (r.displayStatus === 'adjusted') adjusted += 1;
      else if (r.displayStatus === 'refunded') refunded += 1;
      else if (r.displayStatus === 'cancelled') cancelled += 1;
    }

    return {
      all: dateScopedRecords.length,
      delivery,
      full,
      pending,
      verified,
      adjusted,
      refunded,
      cancelled,
    };
  }, [dateScopedRecords]);

  // Analytics (C1 Donut, C2 Gateway Bars including ক্যাশ, C3 Daily Trend)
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
      ...(metrics.refundedCount > 0
        ? [
            {
              id: 'refunded' as const,
              label: isBn ? 'ফেরত' : 'Refunded',
              value: metrics.refundedTotal,
              count: metrics.refundedCount,
              color: '#BE123C',
            },
          ]
        : []),
    ];

    const gwMap = new Map<
      AdvanceGateway,
      { filterKey: string; amount: number; count: number }
    >();
    CANONICAL_ADVANCE_GATEWAYS.forEach((gw) => {
      gwMap.set(gw, { filterKey: gatewayToFilterKey(gw), amount: 0, count: 0 });
    });

    dateScopedRecords.forEach((r) => {
      if (r.displayStatus === 'cancelled' || r.displayStatus === 'refunded') return;
      const prev = gwMap.get(r.gateway)!;
      prev.amount += r.amount;
      prev.count += 1;
    });

    const gatewayRows: GatewayRow[] = CANONICAL_ADVANCE_GATEWAYS.map((gw) => {
      const val = gwMap.get(gw)!;
      return {
        gateway: gw,
        label: getAdvanceGatewayLabel(gw, isBn),
        filterKey: val.filterKey,
        amount: val.amount,
        count: val.count,
      };
    });

    const dailyMap = new Map<
      string,
      { verifiedAmount: number; pendingAmount: number }
    >();
    dateScopedRecords.forEach((r) => {
      if (r.displayStatus === 'cancelled' || r.displayStatus === 'refunded') return;
      const dateKey = getDhakaDateKey(r.entry.recordedAt || r.order.createdAt);
      if (!dateKey) return;
      const prev = dailyMap.get(dateKey) || { verifiedAmount: 0, pendingAmount: 0 };
      if (r.displayStatus === 'verified' || r.displayStatus === 'adjusted') {
        prev.verifiedAmount += r.amount;
      } else {
        prev.pendingAmount += r.amount;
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
  }, [dateScopedRecords, metrics, isBn]);

  // Filtered & sorted records
  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return dateScopedRecords
      .filter((r) => {
        if (activeTab === 'delivery' && r.advanceType !== 'delivery_only') return false;
        if (activeTab === 'full' && r.advanceType !== 'full') return false;
        if (activeTab === 'pending' && r.displayStatus !== 'pending_verification') return false;
        if (activeTab === 'verified' && r.displayStatus !== 'verified') return false;
        if (activeTab === 'adjusted' && r.displayStatus !== 'adjusted') return false;
        if (activeTab === 'refunded' && r.displayStatus !== 'refunded') return false;
        if (activeTab === 'cancelled' && r.displayStatus !== 'cancelled') return false;

        if (gatewayFilter !== 'all') {
          if (gatewayToFilterKey(r.gateway) !== gatewayFilter.toLowerCase()) return false;
        }

        if (sourceFilter !== 'all' && r.source !== sourceFilter) {
          return false;
        }

        if (q) {
          const matches =
            r.order.id.toLowerCase().includes(q) ||
            (r.order.customerName || '').toLowerCase().includes(q) ||
            (r.order.customerMobile || '').toLowerCase().includes(q) ||
            (r.order.deliveryMobile || '').toLowerCase().includes(q) ||
            r.senderNumber.toLowerCase().includes(q) ||
            r.transactionId.toLowerCase().includes(q) ||
            (r.entry.note || '').toLowerCase().includes(q) ||
            r.gateway.toLowerCase().includes(q) ||
            r.gatewayLabelBn.toLowerCase().includes(q);
          if (!matches) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'amount_desc') return b.amount - a.amount;
        if (sortBy === 'amount_asc') return a.amount - b.amount;
        return (
          (new Date(b.entry.recordedAt || b.order.createdAt || 0).getTime() || 0) -
          (new Date(a.entry.recordedAt || a.order.createdAt || 0).getTime() || 0)
        );
      });
  }, [dateScopedRecords, activeTab, gatewayFilter, sourceFilter, searchQuery, sortBy]);

  const hasActiveFilters =
    (activeTab !== 'all' && activeTab !== 'landing_settings') ||
    searchQuery.trim() !== '' ||
    gatewayFilter !== 'all' ||
    sourceFilter !== 'all' ||
    dateFilter !== 'all' ||
    sortBy !== 'newest';

  const handleResetFilters = () => {
    setActiveTab('all');
    setSearchQuery('');
    setGatewayFilter('all');
    setSourceFilter('all');
    setDateFilter('all');
    setSortBy('newest');
  };

  const handleCopyText = (val: string) => {
    try {
      navigator.clipboard.writeText(val);
      setCopiedKey(val);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {}
  };

  /* ==========================================================================
   * ACTION HANDLERS (Manual Add, Verify, Cancel/Reversal, Refund)
   * ======================================================================== */

  const openManualModal = () => {
    setManualOrderQuery('');
    setManualOrderId('');
    setManualType('delivery_only');
    setManualAmount('');
    setManualGateway('bKash');
    setManualSenderNumber('');
    setManualTrxId('');
    setManualNote('');
    setManualError(null);
    setShowManualModal(true);
  };

  const handleSelectManualOrder = (ord: Order) => {
    setManualOrderId(ord.id);
    const suggested = getSuggestedManualAdvanceAmount(ord, manualType);
    setManualAmount(suggested > 0 ? String(suggested) : '');
    setManualError(null);
  };

  const handleChangeManualType = (nextType: 'delivery_only' | 'full') => {
    setManualType(nextType);
    if (selectedManualOrder) {
      const suggested = getSuggestedManualAdvanceAmount(selectedManualOrder, nextType);
      setManualAmount(suggested > 0 ? String(suggested) : '');
    }
  };

  const handleSubmitManualAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedManualOrder) {
      setManualError(isBn ? 'অনুগ্রহ করে একটি অর্ডার নির্বাচন করুন।' : 'Please select an order.');
      return;
    }

    const res = createManualAdvanceEntry({
      order: selectedManualOrder,
      allOrders: safeOrders,
      payload: {
        advanceType: manualType,
        amount: Number(manualAmount),
        gateway: manualGateway,
        senderNumber: manualSenderNumber,
        transactionId: manualTrxId,
        note: manualNote,
      },
      staff: currentStaff || resolveStaffActor(null, currentRole),
    });

    if (res.ok === false) {
      setManualError(isBn ? res.errorBn : res.errorEn);
      return;
    }

    setManualSubmitting(true);
    setManualError(null);
    try {
      await persistOrderUpdates(res.orderId, res.orderUpdates);
      onRecordAuditLog?.(res.auditAction, 'payments', res.orderId, res.auditDetails, {
        orderId: res.orderId,
        entityType: 'money',
        entityId: res.entry.id,
      });
      setShowManualModal(false);
      showToast(
        'success',
        isBn
          ? `অর্ডার #${res.orderId}-এ অগ্রিম যোগ হয়েছে (যাচাই বাকি)।`
          : `Advance recorded on #${res.orderId} (Pending Verification).`
      );
    } catch (err: any) {
      setManualError(err?.message || (isBn ? 'সংরক্ষণ ব্যর্থ হয়েছে।' : 'Failed to save advance.'));
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleVerifyRecord = async (record: NormalizedAdvanceRecord) => {
    setBusyRecordKey(record.key);
    try {
      const res = verifyAdvanceEntry({
        order: record.order,
        entryId: record.entry.id,
        allOrders: safeOrders,
        staff: currentStaff || resolveStaffActor(null, currentRole),
        canVerify: canVerifyAdvance,
      });

      if (res.ok === false) {
        showToast('error', isBn ? res.errorBn : res.errorEn);
        return;
      }

      await persistOrderUpdates(res.orderId, res.orderUpdates);

      onRecordAuditLog?.(res.auditAction, 'payments', res.orderId, res.auditDetails, {
        orderId: res.orderId,
        entityType: 'money',
        entityId: res.entry.id,
      });

      const actor = resolveStaffActor(currentStaff, currentRole);
      const mergedOrder: Order = { ...record.order, ...res.orderUpdates };

      // Customer & Pinned Admin WhatsApp Notification (lazy-loaded on action)
      if (res.triggerWhatsApp) {
        import('../../lib/whatsappService')
          .then(({ triggerWhatsAppEvent }) =>
            triggerWhatsAppEvent({
              event: 'payment_received' as any,
              order: mergedOrder,
              staff: actor,
              customerPhone: record.order.customerMobile || record.order.deliveryMobile,
              customVariables: {
                '{{staffName}}': actor.name,
                '{{staffRole}}': actor.role,
                '{{paymentMethod}}': record.gateway,
                '{{trxId}}': record.transactionId || 'Cash',
                '{{paidAmount}}': String(res.orderUpdates.paidAmount ?? record.amount),
                '{{dueAmount}}': String(res.orderUpdates.dueAmount ?? 0),
              },
            })
          )
          .catch((waErr) => console.warn('[Advance Verify WhatsApp Error]:', waErr));

        import('../../lib/emailService')
          .then(({ triggerSuperAdminAuditAlert }) =>
            triggerSuperAdminAuditAlert(
              currentStaff,
              `Payment Verified by Staff: ${actor.name}`,
              'Payment',
              res.auditDetails
            )
          )
          .catch(() => {});
      }

      showToast(
        'success',
        isBn
          ? `অর্ডার #${res.orderId}-এর অগ্রিম যাচাই হয়েছে।`
          : `Advance verified for #${res.orderId}.`
      );
    } catch (err: any) {
      showToast(
        'error',
        err?.message || (isBn ? 'যাচাই করতে সমস্যা হয়েছে।' : 'Verification failed.')
      );
    } finally {
      setBusyRecordKey(null);
    }
  };

  const openCancelModal = (record: NormalizedAdvanceRecord) => {
    setCancelTarget(record);
    setCancelReason('');
    setCancelError(null);
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;

    const res = cancelAdvanceEntry({
      order: cancelTarget.order,
      entryId: cancelTarget.entry.id,
      reason: cancelReason,
      staff: currentStaff || resolveStaffActor(null, currentRole),
      canVerify: canVerifyAdvance,
    });

    if (res.ok === false) {
      setCancelError(isBn ? res.errorBn : res.errorEn);
      return;
    }

    setCancelSubmitting(true);
    setCancelError(null);
    try {
      await persistOrderUpdates(res.orderId, res.orderUpdates);
      onRecordAuditLog?.(res.auditAction, 'payments', res.orderId, res.auditDetails, {
        orderId: res.orderId,
        entityType: 'money',
        entityId: res.entry.id,
      });
      setCancelTarget(null);
      showToast(
        'success',
        isBn
          ? `অর্ডার #${res.orderId}-এর অগ্রিম বাতিল ও COD বাকি পুনরুদ্ধার হয়েছে।`
          : `Advance cancelled and COD due restored for #${res.orderId}.`
      );
    } catch (err: any) {
      setCancelError(err?.message || (isBn ? 'বাতিল করতে সমস্যা হয়েছে।' : 'Cancel failed.'));
    } finally {
      setCancelSubmitting(false);
    }
  };

  const openRefundModal = (record: NormalizedAdvanceRecord) => {
    setRefundTarget(record);
    setRefundGateway(record.gateway);
    setRefundNumber(
      record.senderNumber || record.order.customerMobile || record.order.deliveryMobile || ''
    );
    setRefundTrxId('');
    setRefundNote('');
    setRefundError(null);
  };

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;

    const res = refundAdvanceEntry({
      order: refundTarget.order,
      entryId: refundTarget.entry.id,
      payload: {
        refundGateway,
        refundNumber,
        refundTrxId,
        note: refundNote,
      },
      staff: currentStaff || resolveStaffActor(null, currentRole),
      canVerify: canVerifyAdvance,
    });

    if (res.ok === false) {
      setRefundError(isBn ? res.errorBn : res.errorEn);
      return;
    }

    setRefundSubmitting(true);
    setRefundError(null);
    try {
      await persistOrderUpdates(res.orderId, res.orderUpdates);
      onRecordAuditLog?.(res.auditAction, 'payments', res.orderId, res.auditDetails, {
        orderId: res.orderId,
        entityType: 'money',
        entityId: res.entry.id,
      });
      setRefundTarget(null);
      showToast(
        'success',
        isBn
          ? `অর্ডার #${res.orderId}-এর অগ্রিম ফেরত সম্পন্ন হয়েছে।`
          : `Advance refunded for #${res.orderId}.`
      );
    } catch (err: any) {
      setRefundError(err?.message || (isBn ? 'ফেরত সংরক্ষণ ব্যর্থ হয়েছে।' : 'Refund failed.'));
    } finally {
      setRefundSubmitting(false);
    }
  };

  const handleExportCSV = () => {
    if (filteredRecords.length === 0) return;
    const headers = isBn
      ? [
          'অর্ডার আইডি',
          'ক্রেতার নাম',
          'মোবাইল',
          'উৎস',
          'ধরন',
          'অগ্রিম পরিমাণ (৳)',
          'মোট অর্ডার বিল (৳)',
          'COD বাকি (৳)',
          'মাধ্যম',
          'প্রেরকের নম্বর',
          'TrxID',
          'অবস্থা',
          'কে তুলেছেন',
          'তোলার সময়',
          'কে যাচাই করেছেন',
          'যাচাইয়ের সময়',
          'নোট',
        ]
      : [
          'Order ID',
          'Customer Name',
          'Mobile',
          'Source',
          'Type',
          'Advance Amount (BDT)',
          'Order Total (BDT)',
          'COD Due (BDT)',
          'Gateway',
          'Sender Number',
          'TrxID',
          'Status',
          'Recorded By',
          'Recorded At',
          'Verified By',
          'Verified At',
          'Note',
        ];

    const rows = filteredRecords.map((r) =>
      [
        r.order.id,
        r.order.customerName || r.order.deliveryName || '',
        r.order.customerMobile || r.order.deliveryMobile || '',
        getAdvanceSourceLabel(r.source, isBn),
        r.advanceType === 'full'
          ? isBn
            ? 'সম্পূর্ণ অগ্রিম'
            : 'Full Advance'
          : isBn
          ? 'ডেলিভারি অগ্রিম'
          : 'Delivery Advance',
        r.amount,
        r.orderTotal,
        r.linkedCodDue,
        getAdvanceGatewayLabel(r.gateway, isBn),
        r.senderNumber || '',
        r.transactionId || '',
        getAdvanceStatusLabel(r.displayStatus, isBn),
        r.entry.recordedByName || '',
        formatAbsoluteDateTime(r.entry.recordedAt, isBn),
        r.entry.verifiedByName || '',
        r.entry.verifiedAt ? formatAbsoluteDateTime(r.entry.verifiedAt, isBn) : '',
        r.entry.note || r.entry.cancelReason || '',
      ]
        .map(csvEscape)
        .join(',')
    );

    const csv = '\uFEFF' + [headers.map(csvEscape).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kenax-advance-payments-${getDhakaDateKey(new Date()) || 'export'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  /* ==========================================================================
   * BADGE RENDERERS
   * ======================================================================== */

  const renderStatusBadge = (status: AdvanceDisplayStatus) => {
    const label = getAdvanceStatusLabel(status, isBn);
    if (status === 'adjusted') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-teal-50 text-[#0F766E] border border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800 whitespace-nowrap">
          <CheckCheck className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    }
    if (status === 'verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    }
    if (status === 'refunded') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap">
          <Undo2 className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    }
    if (status === 'cancelled') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-[#BE123C] border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800 whitespace-nowrap">
          <Ban className="w-3.5 h-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0 text-amber-600" />
        <span>{label}</span>
      </span>
    );
  };

  const renderSourceBadge = (source: AdvanceSource) => {
    const label = getAdvanceSourceLabel(source, isBn);
    const cls =
      source === 'manual'
        ? 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'
        : source === 'landing_page'
        ? 'bg-[#FFF9EC] text-[#0F766E] border-[#EAE0C8] dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800'
        : 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800';
    return (
      <span
        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${cls}`}
      >
        {label}
      </span>
    );
  };

  const renderGatewayBadge = (gw: AdvanceGateway) => (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-[#EAE0C8] dark:border-slate-700 whitespace-nowrap">
      {getAdvanceGatewayLabel(gw, isBn)}
    </span>
  );

  const filterPills: {
    key: Exclude<AdvanceViewTab, 'landing_settings'>;
    label: string;
    count: number;
  }[] = [
    { key: 'all', label: isBn ? 'সকল অগ্রিম' : 'All Advance', count: chipCounts.all },
    { key: 'delivery', label: isBn ? 'ডেলিভারি অগ্রিম' : 'Delivery Advance', count: chipCounts.delivery },
    { key: 'full', label: isBn ? 'সম্পূর্ণ অগ্রিম' : 'Full Advance', count: chipCounts.full },
    { key: 'pending', label: isBn ? 'যাচাই বাকি' : 'Pending', count: chipCounts.pending },
    { key: 'verified', label: isBn ? 'যাচাইকৃত' : 'Verified', count: chipCounts.verified },
    { key: 'adjusted', label: isBn ? 'সমন্বিত' : 'Adjusted', count: chipCounts.adjusted },
    { key: 'refunded', label: isBn ? 'ফেরত' : 'Refunded', count: chipCounts.refunded },
    { key: 'cancelled', label: isBn ? 'বাতিল' : 'Cancelled', count: chipCounts.cancelled },
  ];

  const isLandingSettings = activeTab === 'landing_settings';
  const exportDisabled = filteredRecords.length === 0;

  if (isLoading && orders.length === 0) {
    return <CodPaymentsSkeleton />;
  }

  return (
    <div className="bg-[#FFF9EC] dark:bg-slate-950/60 rounded-3xl border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 space-y-5 min-w-0 max-w-full overflow-x-hidden">
      {/* ====================================================================
       * TOP HEADER BANNER — SOLID Deep Teal #0F766E
       * ================================================================== */}
      <div className="bg-[#0F766E] rounded-2xl p-4 sm:p-6 text-white">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5 text-white" />
            </div>
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white truncate">
              {isBn ? 'অগ্রিম পেমেন্ট' : 'Advance Payment'}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isLandingSettings && (
              <button
                type="button"
                data-testid="add-manual-advance-btn"
                onClick={openManualModal}
                className="px-3.5 py-2 rounded-xl bg-[#F2A007] hover:bg-[#d98f06] text-slate-950 text-xs font-bold transition-colors inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'অগ্রিম যোগ করুন' : 'Add Advance'}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="toggle-payment-options-settings-btn"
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
                  <span>{isBn ? 'অগ্রিম লেজারে ফিরুন' : 'Back to Ledger'}</span>
                </>
              ) : (
                <>
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>{isBn ? 'পেমেন্ট অপশন সেটিংস' : 'Payment Option Settings'}</span>
                </>
              )}
            </button>

            {!isLandingSettings && (
              <button
                type="button"
                onClick={handleExportCSV}
                disabled={exportDisabled}
                title={
                  exportDisabled
                    ? isBn
                      ? 'কোনো রেকর্ড না থাকায় এক্সপোর্ট বন্ধ আছে'
                      : 'No records to export'
                    : isBn
                    ? 'লেজার CSV ডাউনলোড করুন'
                    : 'Export Ledger (CSV)'
                }
                className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition-colors border border-white/25 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'লেজার এক্সপোর্ট (CSV)' : 'Export Ledger (CSV)'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Feedback Banner */}
      {bannerFeedback && (
        <div
          role="status"
          className={`rounded-xl px-4 py-2.5 border flex items-center justify-between gap-2 text-xs font-semibold ${
            bannerFeedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-[#BE123C] dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-2">
            {bannerFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{bannerFeedback.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setBannerFeedback(null)}
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ====================================================================
       * PAYMENT OPTION SETTINGS VIEW (label + control only, visible save state)
       * ================================================================== */}
      {isLandingSettings ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-6 space-y-4 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EAE0C8] dark:border-slate-800 pb-3.5">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
              {isBn ? 'পেমেন্ট অপশন সেটিংস' : 'Payment Option Settings'}
            </h2>
            {settingsSaveState.status !== 'idle' && (
              <span
                data-testid="payment-options-save-status"
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${
                  settingsSaveState.status === 'saved'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    : settingsSaveState.status === 'error'
                    ? 'bg-rose-50 text-[#BE123C] border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                    : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                }`}
              >
                {settingsSaveState.status === 'saved' && <CheckCircle2 className="w-3.5 h-3.5" />}
                {settingsSaveState.status === 'error' && <AlertCircle className="w-3.5 h-3.5" />}
                {settingsSaveState.status === 'saving' && <Clock className="w-3.5 h-3.5" />}
                <span>{settingsSaveState.text}</span>
              </span>
            )}
          </div>

          <div className="space-y-3">
            <label className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800/40 hover:border-[#0F766E] transition-colors cursor-pointer">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {isBn ? '১. ক্যাশ অন ডেলিভারি' : '1. Cash on Delivery'}
              </span>
              <input
                type="checkbox"
                data-testid="toggle-master-cod"
                checked={masterPaymentOptions.enableCod}
                onChange={(e) => handleToggleMasterPaymentOption('enableCod', e.target.checked)}
                className="w-5 h-5 rounded accent-[#0F766E] cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800/40 hover:border-[#0F766E] transition-colors cursor-pointer">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {isBn ? '২. শুধু ডেলিভারি চার্জ অগ্রিম' : '2. Delivery Charge Advance Only'}
              </span>
              <input
                type="checkbox"
                data-testid="toggle-master-delivery-advance"
                checked={masterPaymentOptions.enableDeliveryOnlyPayment}
                onChange={(e) =>
                  handleToggleMasterPaymentOption('enableDeliveryOnlyPayment', e.target.checked)
                }
                className="w-5 h-5 rounded accent-[#0F766E] cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/40 dark:bg-slate-800/40 hover:border-[#0F766E] transition-colors cursor-pointer">
              <span className="text-sm font-bold text-slate-900 dark:text-white">
                {isBn ? '৩. সম্পূর্ণ অগ্রিম পেমেন্ট (১০০%)' : '3. Full Advance Payment (100%)'}
              </span>
              <input
                type="checkbox"
                data-testid="toggle-master-full-advance"
                checked={masterPaymentOptions.enableFullPayment}
                onChange={(e) =>
                  handleToggleMasterPaymentOption('enableFullPayment', e.target.checked)
                }
                className="w-5 h-5 rounded accent-[#0F766E] cursor-pointer shrink-0"
              />
            </label>
          </div>
        </div>
      ) : (
        <>
          {/* Scope & Freshness Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400 px-1">
            <div className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
              <Calendar className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
              <span>{isBn ? `সময়সীমা: ${dateRangeLabel}` : `Range: ${dateRangeLabel}`}</span>
            </div>
            <div className="inline-flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>
                {isBn ? `সর্বশেষ হালনাগাদ: ${lastUpdatedText}` : `Last updated: ${lastUpdatedText}`}
              </span>
            </div>
          </div>

          {/* ================================================================
           * 4 KPI SUMMARY CARDS
           * ============================================================== */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            {/* Card 1: Total Verified Advance */}
            <div className="p-4 sm:p-5 rounded-2xl bg-[#0F766E] text-white flex flex-col justify-between">
              <span className="text-xs font-semibold text-white/90 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-white/90 shrink-0" />
                <span>{isBn ? 'মোট যাচাইকৃত অগ্রিম' : 'Total Verified Advance'}</span>
              </span>
              <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <p className="text-2xl sm:text-3xl font-bold tracking-tight text-white tabular-nums">
                  {formatTaka(metrics.verifiedTotal, isBn)}
                </p>
                <span className="text-xs font-semibold text-white/85 tabular-nums">
                  · {isBn ? `${formatNumber(metrics.verifiedCount, true)}টি` : metrics.verifiedCount}
                </span>
              </div>
            </div>

            {/* Card 2: Delivery Advance */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-[#0F766E] shrink-0" />
                    <span>{isBn ? 'ডেলিভারি অগ্রিম' : 'Delivery Advance'}</span>
                  </span>
                  {metrics.verifiedDeliveryCount > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-400 border border-[#EAE0C8] dark:border-slate-700 tabular-nums">
                      {isBn
                        ? `${formatNumber(metrics.verifiedDeliveryCount, true)}টি`
                        : metrics.verifiedDeliveryCount}
                    </span>
                  )}
                </div>
                <p className="mt-3 text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatTaka(metrics.verifiedDeliveryTotal, isBn)}
                </p>
              </div>
              <div className="mt-3 pt-2.5 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">
                  {isBn ? 'COD বাকি' : 'COD Due'}
                </span>
                <span className="font-bold text-slate-800 dark:text-slate-200 tabular-nums shrink-0">
                  {formatTaka(metrics.advanceLinkedCodDue, isBn)}
                </span>
              </div>
            </div>

            {/* Card 3: Full Advance (100%) */}
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#0F766E] shrink-0" />
                    <span>{isBn ? 'সম্পূর্ণ অগ্রিম (১০০%)' : 'Full Advance (100%)'}</span>
                  </span>
                  {metrics.verifiedFullCount > 0 && (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 tabular-nums">
                      {isBn
                        ? `${formatNumber(metrics.verifiedFullCount, true)}টি`
                        : metrics.verifiedFullCount}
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
              {metrics.adjustedCount > 0 && (
                <div className="mt-3 pt-2.5 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>{isBn ? 'সমন্বিত' : 'Adjusted'}</span>
                  <span className="font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
                    {formatTaka(metrics.adjustedTotal, isBn)}
                  </span>
                </div>
              )}
            </div>

            {/* Card 4: Pending Verification — obvious filter card with Filter icon & active state */}
            <button
              type="button"
              onClick={() => setActiveTab((prev) => (prev === 'pending' ? 'all' : 'pending'))}
              className={`text-left p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border flex flex-col justify-between transition-all cursor-pointer ${
                activeTab === 'pending'
                  ? 'border-[#F2A007] ring-2 ring-[#F2A007]/40 bg-[#FFF9EC]/60'
                  : metrics.pendingCount > 0
                  ? 'border-[#F2A007]/60 dark:border-amber-700 hover:border-[#F2A007]'
                  : 'border-[#EAE0C8] dark:border-slate-800 hover:border-[#0F766E]'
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
                        ? `${formatNumber(metrics.pendingCount, true)}টি`
                        : metrics.pendingCount}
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

                {metrics.oldestPending && (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    {isBn
                      ? `পুরোনো: ${formatWaitDuration(
                          metrics.oldestPending.entry.recordedAt ||
                            metrics.oldestPending.order.createdAt,
                          true
                        )}`
                      : `Oldest: ${formatWaitDuration(
                          metrics.oldestPending.entry.recordedAt ||
                            metrics.oldestPending.order.createdAt,
                          false
                        )}`}
                  </p>
                )}
              </div>

              <div className="mt-3 pt-2.5 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 font-bold text-[#0F766E] dark:text-teal-400">
                  <Filter className="w-3 h-3" />
                  <span>
                    {activeTab === 'pending'
                      ? isBn
                        ? 'ফিল্টার সক্রিয়'
                        : 'Filter Active'
                      : isBn
                      ? 'যাচাই বাকি ফিল্টার'
                      : 'Filter Pending'}
                  </span>
                </span>
                {metrics.pendingCount > 0 && (
                  <span className="font-semibold text-amber-700 dark:text-amber-300">
                    {isBn ? 'পদক্ষেপ প্রয়োজন' : 'Action Required'}
                  </span>
                )}
              </div>
            </button>
          </div>

          {/* ================================================================
           * COLLAPSIBLE ANALYTICS SECTION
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
                  <AdvanceSplitDonutChart
                    slices={analytics.donutSlices}
                    activeTab={activeTab}
                    onSelectSlice={(id) =>
                      setActiveTab((prev) => (prev === id ? 'all' : id))
                    }
                    isBn={isBn}
                  />

                  <AdvanceGatewayBarChart
                    rows={analytics.gatewayRows}
                    gatewayFilter={gatewayFilter}
                    onSelectGateway={(fk) => setGatewayFilter(fk)}
                    isBn={isBn}
                  />
                </div>

                <DailyAdvanceTrendChart
                  data={analytics.dailyTrend}
                  rangeLabel={dateRangeLabel}
                  isBn={isBn}
                />
              </div>
            )}
          </div>

          {/* One-line verification note */}
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-[#EAE0C8] dark:border-slate-800 px-4 py-2.5 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <Info className="w-4 h-4 text-[#0F766E] shrink-0" />
            <span>
              {isBn
                ? 'অগ্রিম যাচাই করলে বাকি COD কমে, অডিট লগ সংরক্ষিত হয় এবং কাস্টমার হোয়াটসঅ্যাপ নোটিফিকেশন পান।'
                : 'Verifying an advance reduces COD due, logs the audit entry, and sends a WhatsApp notice.'}
            </span>
          </div>

          {/* ================================================================
           * FILTER BAR + TABLE / MOBILE CARDS
           * ============================================================== */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#EAE0C8] dark:border-slate-800 space-y-3.5">
              {/* Filter Pills */}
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
                      <span>{isBn ? 'সব ফিল্টার মুছুন' : 'Clear All'}</span>
                    </button>
                  )}

                  <span className="text-slate-600 dark:text-slate-400 font-medium tabular-nums">
                    {isBn
                      ? `${formatNumber(filteredRecords.length, true)}টি রেকর্ড`
                      : `${filteredRecords.length} records`}
                  </span>
                </div>
              </div>

              {/* Search + Gateway + Source + Date + Sort */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
                <div className="lg:col-span-4 relative min-w-0">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      isBn
                        ? 'অর্ডার আইডি, নাম, ফোন, প্রেরকের নম্বর বা TrxID'
                        : 'Order ID, name, phone, sender or TrxID'
                    }
                    className="w-full pl-9 pr-8 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label={isBn ? 'অনুসন্ধান মুছুন' : 'Clear search'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <select
                    value={gatewayFilter}
                    onChange={(e) => setGatewayFilter(e.target.value)}
                    aria-label={isBn ? 'মাধ্যম ফিল্টার' : 'Gateway filter'}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                  >
                    <option value="all">{isBn ? 'সকল মাধ্যম' : 'All Gateways'}</option>
                    <option value="bkash">{getAdvanceGatewayLabel('bKash', isBn)}</option>
                    <option value="nagad">{getAdvanceGatewayLabel('Nagad', isBn)}</option>
                    <option value="rocket">{getAdvanceGatewayLabel('Rocket', isBn)}</option>
                    <option value="bank">{getAdvanceGatewayLabel('Bank Transfer', isBn)}</option>
                    <option value="cash">{getAdvanceGatewayLabel('Cash', isBn)}</option>
                  </select>

                  <select
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
                    aria-label={isBn ? 'উৎস ফিল্টার' : 'Source filter'}
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] cursor-pointer"
                  >
                    <option value="all">{isBn ? 'সকল উৎস' : 'All Sources'}</option>
                    <option value="checkout">{getAdvanceSourceLabel('checkout', isBn)}</option>
                    <option value="landing_page">
                      {getAdvanceSourceLabel('landing_page', isBn)}
                    </option>
                    <option value="manual">{getAdvanceSourceLabel('manual', isBn)}</option>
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

            {/* Desktop Ledger Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#FFF9EC] dark:bg-slate-800/80 border-b border-[#EAE0C8] dark:border-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold">
                    <th className="py-3 px-3.5">{isBn ? 'অর্ডার' : 'Order'}</th>
                    <th className="py-3 px-3.5">{isBn ? 'ক্রেতা' : 'Customer'}</th>
                    <th className="py-3 px-3.5">{isBn ? 'মাধ্যম ও নম্বর' : 'Gateway & Sender'}</th>
                    <th className="py-3 px-3.5">TrxID</th>
                    <th className="py-3 px-3.5">{isBn ? 'উৎস' : 'Source'}</th>
                    <th className="py-3 px-3.5">{isBn ? 'ধরন' : 'Type'}</th>
                    <th className="py-3 px-3.5 text-right">{isBn ? 'পরিমাণ' : 'Amount'}</th>
                    <th className="py-3 px-3.5">{isBn ? 'অবস্থা' : 'Status'}</th>
                    <th className="py-3 px-3.5 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
                  {allAdvanceRecords.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 px-6 text-center">
                        <div className="max-w-md mx-auto space-y-3">
                          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {isBn
                              ? 'এখনো কোনো অগ্রিম পেমেন্ট রেকর্ড নেই।'
                              : 'No advance payment records yet.'}
                          </p>
                          <button
                            type="button"
                            onClick={openManualModal}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isBn ? 'অগ্রিম যোগ করুন' : 'Add Advance'}</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : filteredRecords.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-12 px-6 text-center">
                        <div className="max-w-md mx-auto space-y-3">
                          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                            {isBn
                              ? 'ফিল্টার অনুযায়ী কোনো অগ্রিম পেমেন্ট পাওয়া যায়নি।'
                              : 'No advance records match your filters.'}
                          </p>
                          {hasActiveFilters && (
                            <button
                              type="button"
                              onClick={handleResetFilters}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>{isBn ? 'সব ফিল্টার মুছুন' : 'Clear All Filters'}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredRecords.map((r) => {
                      const isFull = r.advanceType === 'full';
                      const isBusy = busyRecordKey === r.key;
                      return (
                        <tr
                          key={r.key}
                          onClick={() => setSelectedRecordKey(r.key)}
                          className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                        >
                          {/* Order */}
                          <td className="py-3.5 px-3.5 align-top whitespace-nowrap">
                            <ClickableOrderId
                              orderId={r.order.id}
                              className="text-xs font-bold text-[#0F766E] dark:text-teal-400"
                            />
                            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                              {formatAbsoluteDateTime(
                                r.entry.recordedAt || r.order.createdAt,
                                isBn
                              )}
                            </p>
                          </td>

                          {/* Customer */}
                          <td className="py-3.5 px-3.5 align-top max-w-[170px]">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">
                              {r.order.customerName || r.order.deliveryName || '—'}
                            </p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                              {r.order.customerMobile || r.order.deliveryMobile || '—'}
                            </p>
                          </td>

                          {/* Gateway & Sender Number */}
                          <td className="py-3.5 px-3.5 align-top whitespace-nowrap">
                            {renderGatewayBadge(r.gateway)}
                            {!isCashAdvanceGateway(r.gateway) && (
                              <p className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                                {r.senderNumber || '—'}
                              </p>
                            )}
                          </td>

                          {/* TrxID */}
                          <td
                            className="py-3.5 px-3.5 align-top whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1">
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                {isCashAdvanceGateway(r.gateway)
                                  ? '—'
                                  : r.transactionId || '—'}
                              </span>
                              {!isCashAdvanceGateway(r.gateway) && r.transactionId && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(r.transactionId)}
                                  title={isBn ? 'TrxID কপি করুন' : 'Copy TrxID'}
                                  className="text-slate-400 hover:text-[#0F766E] cursor-pointer p-0.5"
                                >
                                  {copiedKey === r.transactionId ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          </td>

                          {/* Source */}
                          <td className="py-3.5 px-3.5 align-top whitespace-nowrap">
                            {renderSourceBadge(r.source)}
                          </td>

                          {/* Type */}
                          <td className="py-3.5 px-3.5 align-top whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFF9EC] dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700">
                              {isFull
                                ? isBn
                                  ? 'সম্পূর্ণ অগ্রিম'
                                  : 'Full Advance'
                                : isBn
                                ? 'ডেলিভারি অগ্রিম'
                                : 'Delivery Advance'}
                            </span>
                          </td>

                          {/* Amount */}
                          <td className="py-3.5 px-3.5 align-top text-right whitespace-nowrap tabular-nums">
                            <p
                              className={`font-bold text-sm ${
                                r.displayStatus === 'cancelled' ||
                                r.displayStatus === 'refunded'
                                  ? 'text-slate-400 line-through'
                                  : r.displayStatus === 'verified' ||
                                    r.displayStatus === 'adjusted'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-[#0F766E] dark:text-teal-400'
                              }`}
                            >
                              {formatTaka(r.amount, isBn)}
                            </p>
                            {!isFull &&
                              r.linkedCodDue > 0 &&
                              r.displayStatus !== 'cancelled' &&
                              r.displayStatus !== 'refunded' && (
                                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mt-0.5">
                                  {isBn ? 'বাকি:' : 'Due:'} {formatTaka(r.linkedCodDue, isBn)}
                                </p>
                              )}
                          </td>

                          {/* Status */}
                          <td className="py-3.5 px-3.5 align-top whitespace-nowrap">
                            {renderStatusBadge(r.displayStatus)}
                          </td>

                          {/* Actions */}
                          <td
                            className="py-3.5 px-3.5 align-top text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {r.canVerify && canVerifyAdvance && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleVerifyRecord(r)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0B5D56] text-white font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>
                                    {isBusy
                                      ? '...'
                                      : isBn
                                      ? 'যাচাই করুন'
                                      : 'Verify'}
                                  </span>
                                </button>
                              )}

                              {r.canRefund && canVerifyAdvance && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openRefundModal(r)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#F2A007] hover:bg-[#d98f06] text-slate-950 font-bold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Undo2 className="w-3.5 h-3.5" />
                                  <span>{isBn ? 'ফেরত দিন' : 'Refund'}</span>
                                </button>
                              )}

                              {r.canCancel && canVerifyAdvance && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openCancelModal(r)}
                                  className="px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 text-[#BE123C] dark:text-rose-300 hover:bg-rose-100 font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
                                >
                                  <Ban className="w-3.5 h-3.5" />
                                  <span>{isBn ? 'বাতিল করুন' : 'Cancel'}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                data-testid={`advance-receipt-btn-${r.order.id}`}
                                onClick={() => handleDownloadAdvanceReceipt(r)}
                                title={isBn ? 'অগ্রিম রসিদ ডাউনলোড' : 'Download Advance Receipt'}
                                className="px-2.5 py-1.5 rounded-lg border border-[#0F766E]/30 bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 hover:bg-[#0F766E] hover:text-white font-semibold text-xs transition-colors cursor-pointer inline-flex items-center gap-1"
                              >
                                <Receipt className="w-3.5 h-3.5" />
                                <span>{isBn ? 'রসিদ' : 'Receipt'}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setSelectedRecordKey(r.key)}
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

            {/* Mobile Responsive Cards (< md) */}
            <div className="md:hidden">
              {allAdvanceRecords.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {isBn
                      ? 'এখনো কোনো অগ্রিম পেমেন্ট রেকর্ড নেই।'
                      : 'No advance payment records yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={openManualModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isBn ? 'অগ্রিম যোগ করুন' : 'Add Advance'}</span>
                  </button>
                </div>
              ) : filteredRecords.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {isBn
                      ? 'ফিল্টার অনুযায়ী কোনো অগ্রিম পেমেন্ট পাওয়া যায়নি।'
                      : 'No advance records match your filters.'}
                  </p>
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isBn ? 'সব ফিল্টার মুছুন' : 'Clear All'}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#EAE0C8] dark:divide-slate-800">
                  {filteredRecords.map((r) => {
                    const isFull = r.advanceType === 'full';
                    const isBusy = busyRecordKey === r.key;
                    return (
                      <div
                        key={r.key}
                        onClick={() => setSelectedRecordKey(r.key)}
                        className="p-4 space-y-3 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <ClickableOrderId
                                orderId={r.order.id}
                                className="text-xs font-bold text-[#0F766E] dark:text-teal-400"
                              />
                              {renderSourceBadge(r.source)}
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {formatAbsoluteDateTime(
                                r.entry.recordedAt || r.order.createdAt,
                                isBn
                              )}
                            </p>
                          </div>
                          {renderStatusBadge(r.displayStatus)}
                        </div>

                        <div className="flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 dark:text-white truncate">
                              {r.order.customerName || r.order.deliveryName || '—'}
                            </p>
                            <p className="text-slate-600 dark:text-slate-400 tabular-nums mt-0.5">
                              {r.order.customerMobile || r.order.deliveryMobile || '—'}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {isFull
                                ? isBn
                                  ? 'সম্পূর্ণ অগ্রিম'
                                  : 'Full Advance'
                                : isBn
                                ? 'ডেলিভারি অগ্রিম'
                                : 'Delivery Advance'}
                            </p>
                          </div>

                          <div className="text-right shrink-0 tabular-nums">
                            <p
                              className={`text-sm font-bold ${
                                r.displayStatus === 'cancelled' ||
                                r.displayStatus === 'refunded'
                                  ? 'text-slate-400 line-through'
                                  : r.displayStatus === 'verified' ||
                                    r.displayStatus === 'adjusted'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-[#0F766E] dark:text-teal-400'
                              }`}
                            >
                              {formatTaka(r.amount, isBn)}
                            </p>
                            {!isFull &&
                              r.linkedCodDue > 0 &&
                              r.displayStatus !== 'cancelled' &&
                              r.displayStatus !== 'refunded' && (
                                <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                                  {isBn ? 'COD বাকি:' : 'Due:'} {formatTaka(r.linkedCodDue, isBn)}
                                </p>
                              )}
                          </div>
                        </div>

                        <div
                          className="p-2.5 rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-700 space-y-2 text-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-between gap-2">
                            {renderGatewayBadge(r.gateway)}
                            {!isCashAdvanceGateway(r.gateway) && (
                              <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                                {r.senderNumber || '—'}
                              </span>
                            )}
                          </div>

                          {!isCashAdvanceGateway(r.gateway) && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold text-slate-800 dark:text-slate-100 truncate">
                                TrxID: {r.transactionId || '—'}
                              </span>
                              {r.transactionId && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyText(r.transactionId)}
                                  className="p-1 rounded-lg bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                                >
                                  {copiedKey === r.transactionId ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              )}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {r.canVerify && canVerifyAdvance && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleVerifyRecord(r)}
                                className="flex-1 py-1.5 px-3 rounded-lg bg-[#0F766E] text-white font-semibold text-xs cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? '...' : isBn ? 'যাচাই করুন' : 'Verify'}
                              </button>
                            )}
                            {r.canRefund && canVerifyAdvance && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openRefundModal(r)}
                                className="flex-1 py-1.5 px-3 rounded-lg bg-[#F2A007] text-slate-950 font-bold text-xs cursor-pointer"
                              >
                                {isBn ? 'ফেরত দিন' : 'Refund'}
                              </button>
                            )}
                            {r.canCancel && canVerifyAdvance && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openCancelModal(r)}
                                className="py-1.5 px-3 rounded-lg border border-rose-200 bg-rose-50 text-[#BE123C] font-semibold text-xs cursor-pointer"
                              >
                                {isBn ? 'বাতিল করুন' : 'Cancel'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleDownloadAdvanceReceipt(r)}
                              className="py-1.5 px-3 rounded-lg border border-[#0F766E]/30 bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 font-semibold text-xs inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Receipt className="w-3.5 h-3.5" />
                              <span>{isBn ? 'রসিদ' : 'Receipt'}</span>
                            </button>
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
       * MODAL 1: MANUAL ENTRY ("অগ্রিম যোগ করুন") — bottom sheet on mobile
       * ================================================================== */}
      {showManualModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setShowManualModal(false)}
        >
          <div
            data-testid="manual-advance-modal"
            className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92vh] flex flex-col shadow-xl overflow-hidden border border-[#EAE0C8] dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-white">
                {isBn ? 'অগ্রিম যোগ করুন' : 'Add Advance Payment'}
              </h3>
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitManualAdvance}
              className="p-5 overflow-y-auto space-y-4 text-xs sm:text-sm"
            >
              {/* Order Search & Picker */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  {isBn ? 'অর্ডার নির্বাচন করুন *' : 'Select Order *'}
                </label>

                {selectedManualOrder ? (
                  <div className="p-3 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#0F766E]/40 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0F766E] dark:text-teal-400">
                        #{selectedManualOrder.id} ·{' '}
                        {selectedManualOrder.customerName || selectedManualOrder.deliveryName}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                        {selectedManualOrder.customerMobile || selectedManualOrder.deliveryMobile} ·{' '}
                        {isBn ? 'মোট:' : 'Total:'}{' '}
                        {formatTaka(selectedManualOrder.totalAmount, isBn)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setManualOrderId('');
                        setManualAmount('');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
                    >
                      {isBn ? 'বদলান' : 'Change'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        value={manualOrderQuery}
                        onChange={(e) => setManualOrderQuery(e.target.value)}
                        placeholder={
                          isBn
                            ? 'অর্ডার আইডি বা মোবাইল নম্বর লিখুন'
                            : 'Search Order ID or phone number'
                        }
                        className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>

                    <div className="max-h-40 overflow-y-auto rounded-xl border border-[#EAE0C8] dark:border-slate-700 divide-y divide-[#EAE0C8]/60 dark:divide-slate-800">
                      {manualEligibleOrders.length === 0 ? (
                        <div className="p-3 text-center text-xs text-slate-500">
                          {isBn ? 'কোনো বকেয়া অর্ডার পাওয়া যায়নি' : 'No unpaid orders found'}
                        </div>
                      ) : (
                        manualEligibleOrders.map((ord) => (
                          <button
                            key={ord.id}
                            type="button"
                            onClick={() => handleSelectManualOrder(ord)}
                            className="w-full text-left px-3 py-2 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-xs cursor-pointer"
                          >
                            <div className="min-w-0">
                              <span className="font-bold text-[#0F766E] dark:text-teal-400">
                                #{ord.id}
                              </span>{' '}
                              <span className="font-semibold text-slate-800 dark:text-slate-100">
                                {ord.customerName || ord.deliveryName}
                              </span>
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                {ord.customerMobile || ord.deliveryMobile}
                              </p>
                            </div>
                            <span className="font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                              {formatTaka(ord.totalAmount, isBn)}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Type + Amount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isBn ? 'ধরন *' : 'Type *'}
                  </label>
                  <select
                    value={manualType}
                    onChange={(e) =>
                      handleChangeManualType(e.target.value as 'delivery_only' | 'full')
                    }
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                  >
                    <option value="delivery_only">
                      {isBn ? 'ডেলিভারি অগ্রিম' : 'Delivery Advance'}
                    </option>
                    <option value="full">
                      {isBn ? 'সম্পূর্ণ অগ্রিম' : 'Full Advance'}
                    </option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isBn ? 'পরিমাণ (৳) *' : 'Amount (৳) *'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={manualAmount}
                    onChange={(e) => setManualAmount(e.target.value)}
                    placeholder="৳"
                    className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              {/* Gateway */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  {isBn ? 'মাধ্যম *' : 'Gateway *'}
                </label>
                <select
                  value={manualGateway}
                  onChange={(e) => setManualGateway(e.target.value as AdvanceGateway)}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                >
                  {CANONICAL_ADVANCE_GATEWAYS.map((gw) => (
                    <option key={gw} value={gw}>
                      {getAdvanceGatewayLabel(gw, isBn)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Sender Number & TrxID / Reference (hidden for Cash) */}
              {!isCashAdvanceGateway(manualGateway) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                      {isBn ? 'প্রেরকের নম্বর' : 'Sender Number'}
                      {isWalletAdvanceGateway(manualGateway) && (
                        <span className="text-[#BE123C]"> *</span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={manualSenderNumber}
                      onChange={(e) => setManualSenderNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                      {manualGateway === 'Bank Transfer'
                        ? isBn
                          ? 'রেফারেন্স নম্বর / TrxID'
                          : 'Reference No. / TrxID'
                        : 'TrxID'}
                      {isWalletAdvanceGateway(manualGateway) && (
                        <span className="text-[#BE123C]"> *</span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={manualTrxId}
                      onChange={(e) => setManualTrxId(e.target.value)}
                      placeholder={manualGateway === 'Bank Transfer' ? 'REF-...' : 'TrxID'}
                      className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>
              )}

              {/* Live Duplicate TrxID Warning */}
              {manualDuplicateCollision && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[#BE123C] dark:text-rose-200 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {isBn
                      ? `সতর্কতা: এই TrxID ইতিমধ্যে অর্ডার #${manualDuplicateCollision.orderId}-এ ব্যবহৃত হয়েছে।`
                      : `Warning: This TrxID is already used on Order #${manualDuplicateCollision.orderId}.`}
                  </span>
                </div>
              )}

              {/* Optional Short Note */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                </label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  maxLength={240}
                  placeholder={isBn ? 'সংক্ষিপ্ত নোট' : 'Short note'}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              {manualError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-[#BE123C] dark:text-rose-200 text-xs font-semibold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{manualError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={manualSubmitting || Boolean(manualDuplicateCollision)}
                  className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {manualSubmitting
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving...'
                    : isBn
                    ? 'সংরক্ষণ করুন'
                    : 'Save Advance'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
       * MODAL 2: CANCEL / REVERSAL ("বাতিল করুন")
       * ================================================================== */}
      {cancelTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setCancelTarget(null)}
        >
          <div
            data-testid="cancel-advance-modal"
            className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-xl overflow-hidden border border-[#EAE0C8] dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#BE123C] text-white px-5 py-4 flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-white">
                {isBn ? 'অগ্রিম বাতিল করুন' : 'Cancel Advance Entry'}
              </h3>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancel} className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    #{cancelTarget.order.id} · {cancelTarget.gatewayLabelBn}
                  </p>
                  {cancelTarget.transactionId && (
                    <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                      TrxID: {cancelTarget.transactionId}
                    </p>
                  )}
                </div>
                <span className="text-sm font-bold text-[#BE123C] tabular-nums">
                  {formatTaka(cancelTarget.amount, isBn)}
                </span>
              </div>

              <div className="space-y-2">
                <label className="block font-bold text-slate-700 dark:text-slate-200">
                  {isBn ? 'বাতিলের কারণ *' : 'Cancellation Reason *'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(isBn
                    ? ['ভুল TrxID', 'ভুল পরিমাণ', 'টাকা পাওয়া যায়নি']
                    : ['Wrong TrxID', 'Wrong amount', 'Not received']
                  ).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCancelReason(preset)}
                      className="px-2.5 py-1 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[#0F766E] cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder={isBn ? 'কারণ লিখুন...' : 'Enter cancellation reason...'}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#BE123C]"
                />
              </div>

              {cancelError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[#BE123C] font-semibold">
                  {cancelError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {isBn ? 'ফিরে যান' : 'Close'}
                </button>
                <button
                  type="submit"
                  disabled={cancelSubmitting}
                  className="px-4 py-2 rounded-xl bg-[#BE123C] hover:bg-rose-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {cancelSubmitting
                    ? isBn
                      ? 'বাতিল হচ্ছে...'
                      : 'Cancelling...'
                    : isBn
                    ? 'বাতিল নিশ্চিত করুন'
                    : 'Confirm Cancel'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
       * MODAL 3: REFUND ("ফেরত দিন")
       * ================================================================== */}
      {refundTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setRefundTarget(null)}
        >
          <div
            data-testid="refund-advance-modal"
            className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-xl overflow-hidden border border-[#EAE0C8] dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-white">
                {isBn ? 'অগ্রিম ফেরত দিন' : 'Refund Advance'}
              </h3>
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRefund} className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    #{refundTarget.order.id} ·{' '}
                    {refundTarget.order.customerName || refundTarget.order.deliveryName}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {refundTarget.order.orderStatus}
                  </p>
                </div>
                <span className="text-sm font-bold text-[#0F766E] dark:text-teal-400 tabular-nums">
                  {formatTaka(refundTarget.amount, isBn)}
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700 dark:text-slate-200">
                  {isBn ? 'ফেরতের মাধ্যম *' : 'Refund Gateway *'}
                </label>
                <select
                  value={refundGateway}
                  onChange={(e) => setRefundGateway(e.target.value as AdvanceGateway)}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                >
                  {CANONICAL_ADVANCE_GATEWAYS.map((gw) => (
                    <option key={gw} value={gw}>
                      {getAdvanceGatewayLabel(gw, isBn)}
                    </option>
                  ))}
                </select>
              </div>

              {!isCashAdvanceGateway(refundGateway) && (
                <>
                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-700 dark:text-slate-200">
                      {isBn ? 'যেই নম্বরে ফেরত গেল' : 'Refund Recipient Number'}
                      {isWalletAdvanceGateway(refundGateway) && (
                        <span className="text-[#BE123C]"> *</span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={refundNumber}
                      onChange={(e) => setRefundNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-700 dark:text-slate-200">
                      {refundGateway === 'Bank Transfer'
                        ? isBn
                          ? 'রেফারেন্স নম্বর / TrxID'
                          : 'Reference No. / TrxID'
                        : 'TrxID'}
                      {isWalletAdvanceGateway(refundGateway) && (
                        <span className="text-[#BE123C]"> *</span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={refundTrxId}
                      onChange={(e) => setRefundTrxId(e.target.value)}
                      placeholder="TrxID"
                      className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </>
              )}

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-700 dark:text-slate-200">
                  {isBn ? 'নোট (ঐচ্ছিক)' : 'Note (Optional)'}
                </label>
                <input
                  type="text"
                  value={refundNote}
                  onChange={(e) => setRefundNote(e.target.value)}
                  placeholder={isBn ? 'সংক্ষিপ্ত নোট' : 'Optional note'}
                  className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              {refundError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[#BE123C] font-semibold">
                  {refundError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRefundTarget(null)}
                  className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={refundSubmitting}
                  className="px-4 py-2 rounded-xl bg-[#F2A007] hover:bg-[#d98f06] text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                >
                  {refundSubmitting
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Processing...'
                    : isBn
                    ? 'ফেরত নিশ্চিত করুন'
                    : 'Confirm Refund'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ====================================================================
       * MODAL 4: ADVANCE DETAIL VIEW
       * ================================================================== */}
      {selectedRecord && (() => {
        const r = selectedRecord;
        const o = r.order;
        const e = r.entry;
        const isFull = r.advanceType === 'full';
        const isBusy = busyRecordKey === r.key;
        const orderHistory = Array.isArray(o.advanceHistory) ? o.advanceHistory : [];

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-end sm:items-center justify-center sm:p-4"
            onClick={() => setSelectedRecordKey(null)}
          >
            <div
              className="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-xl overflow-hidden border border-[#EAE0C8] dark:border-slate-800"
              onClick={(ev) => ev.stopPropagation()}
            >
              <div className="bg-[#0F766E] text-white px-5 py-4 flex items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-white truncate">
                    {isBn ? `অগ্রিম পেমেন্ট #${o.id}` : `Advance Payment #${o.id}`}
                  </h3>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-white/15 text-white font-semibold">
                    {isFull
                      ? isBn
                        ? 'সম্পূর্ণ অগ্রিম'
                        : 'Full Advance'
                      : isBn
                      ? 'ডেলিভারি অগ্রিম'
                      : 'Delivery Advance'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRecordKey(null)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-5 text-sm">
                {/* Status Banner + Direct Actions */}
                <div className="p-4 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {renderStatusBadge(r.displayStatus)}
                    {renderSourceBadge(r.source)}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {r.canVerify && canVerifyAdvance && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleVerifyRecord(r)}
                        className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Check className="w-4 h-4" />
                        <span>{isBusy ? '...' : isBn ? 'যাচাই করুন' : 'Verify'}</span>
                      </button>
                    )}
                    {r.canRefund && canVerifyAdvance && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openRefundModal(r)}
                        className="px-3.5 py-2 rounded-xl bg-[#F2A007] hover:bg-[#d98f06] text-slate-950 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Undo2 className="w-4 h-4" />
                        <span>{isBn ? 'ফেরত দিন' : 'Refund'}</span>
                      </button>
                    )}
                    {r.canCancel && canVerifyAdvance && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openCancelModal(r)}
                        className="px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-[#BE123C] text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <Ban className="w-4 h-4" />
                        <span>{isBn ? 'বাতিল করুন' : 'Cancel'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Financial Breakdown */}
                <div className={`grid gap-2.5 ${isFull ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'}`}>
                  <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800 text-center">
                    <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                      {isBn ? 'অগ্রিম পরিমাণ' : 'Advance Amount'}
                    </span>
                    <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                      {formatTaka(r.amount, isBn)}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-center">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      {isBn ? 'মোট অর্ডার বিল' : 'Order Total'}
                    </span>
                    <p className="text-lg font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                      {formatTaka(r.orderTotal, isBn)}
                    </p>
                  </div>

                  {!isFull && (
                    <div className="p-3.5 rounded-xl bg-[#FFF9EC] dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 text-center">
                      <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        {isBn ? 'COD বাকি' : 'COD Due'}
                      </span>
                      <p className="text-lg font-bold text-[#0F766E] dark:text-teal-400 mt-1 tabular-nums">
                        {formatTaka(r.linkedCodDue, isBn)}
                      </p>
                    </div>
                  )}
                </div>

                {/* Payment Metadata + Audit Trail (Recorded By / Verified By / Note / Cancel / Refund) */}
                <div className="p-4 rounded-xl bg-[#FFF9EC] dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">
                        {isBn ? 'মাধ্যম' : 'Gateway'}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white mt-0.5 inline-block">
                        {r.gatewayLabelBn}
                      </span>
                    </div>

                    {!isCashAdvanceGateway(r.gateway) && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          {isBn ? 'প্রেরকের নম্বর' : 'Sender Number'}
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white mt-0.5 inline-block">
                          {r.senderNumber || '—'}
                        </span>
                      </div>
                    )}

                    {!isCashAdvanceGateway(r.gateway) && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">TrxID</span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono font-bold text-[#0F766E] dark:text-teal-400">
                            {r.transactionId || '—'}
                          </span>
                          {r.transactionId && (
                            <button
                              type="button"
                              onClick={() => handleCopyText(r.transactionId)}
                              className="p-1 rounded bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-700 cursor-pointer"
                            >
                              {copiedKey === r.transactionId ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">
                        {isBn ? 'কে তুলেছেন' : 'Recorded By'}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white mt-0.5 block">
                        {e.recordedByName || '—'}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {formatAbsoluteDateTime(e.recordedAt, isBn)}
                      </span>
                    </div>

                    {e.verifiedByName && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block">
                          {isBn ? 'কে যাচাই করেছেন' : 'Verified By'}
                        </span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 block">
                          {e.verifiedByName}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          {formatAbsoluteDateTime(e.verifiedAt, isBn)}
                        </span>
                      </div>
                    )}

                    {e.note && (
                      <div className="sm:col-span-2">
                        <span className="text-slate-500 dark:text-slate-400 block">
                          {isBn ? 'নোট' : 'Note'}
                        </span>
                        <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                          {e.note}
                        </p>
                      </div>
                    )}

                    {e.status === 'cancelled' && (
                      <div className="sm:col-span-2 p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[#BE123C] dark:text-rose-200">
                        <p className="font-bold">
                          {isBn ? 'বাতিলের কারণ:' : 'Cancel Reason:'} {e.cancelReason || '—'}
                        </p>
                        <p className="text-[11px] mt-0.5">
                          {e.cancelledByName} · {formatAbsoluteDateTime(e.cancelledAt, isBn)}
                        </p>
                      </div>
                    )}

                    {e.status === 'refunded' && (
                      <div className="sm:col-span-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200">
                        <p className="font-bold">
                          {isBn ? 'ফেরত মাধ্যম:' : 'Refunded via:'}{' '}
                          {getAdvanceGatewayLabel(e.refundGateway || r.gateway, isBn)}
                          {e.refundNumber ? ` · ${e.refundNumber}` : ''}
                          {e.refundTrxId ? ` · TrxID: ${e.refundTrxId}` : ''}
                        </p>
                        <p className="text-[11px] mt-0.5">
                          {e.refundedByName} · {formatAbsoluteDateTime(e.refundedAt, isBn)}
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* History of Advance Events on this Order */}
                {orderHistory.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{isBn ? 'অগ্রিম লেনদেন ইতিহাস' : 'Advance History'}</span>
                    </h4>
                    <div className="divide-y divide-[#EAE0C8] dark:divide-slate-800 rounded-xl border border-[#EAE0C8] dark:border-slate-800 bg-white dark:bg-slate-900">
                      {orderHistory.map((h) => (
                        <div
                          key={h.id}
                          className="px-3.5 py-2.5 flex items-start justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {h.action === 'recorded'
                                ? isBn
                                  ? 'যোগ করা হয়েছে'
                                  : 'Recorded'
                                : h.action === 'verified'
                                ? isBn
                                  ? 'যাচাইকৃত'
                                  : 'Verified'
                                : h.action === 'cancelled'
                                ? isBn
                                  ? 'বাতিল হয়েছে'
                                  : 'Cancelled'
                                : isBn
                                ? 'ফেরত দেওয়া হয়েছে'
                                : 'Refunded'}{' '}
                              · {formatTaka(h.amount, isBn)} (
                              {getAdvanceGatewayLabel(h.gateway, isBn)})
                            </p>
                            {h.reason && (
                              <p className="text-[11px] text-[#BE123C] mt-0.5">
                                {isBn ? 'কারণ:' : 'Reason:'} {h.reason}
                              </p>
                            )}
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              {h.actorName} · {formatAbsoluteDateTime(h.timestamp, isBn)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Customer Info */}
                <div className="rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8] dark:border-slate-800 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      {isBn ? 'ক্রেতার নাম' : 'Customer Name'}
                    </span>
                    <p className="font-bold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{o.customerName || '—'}</span>
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400 block">
                      {isBn ? 'মোবাইল নম্বর' : 'Mobile'}
                    </span>
                    <p className="font-bold text-slate-900 dark:text-white mt-0.5 flex items-center gap-1.5 tabular-nums">
                      <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{o.customerMobile || o.deliveryMobile || '—'}</span>
                    </p>
                  </div>
                  {(o.district || o.division) && (
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block">
                        {isBn ? 'জেলা' : 'District'}
                      </span>
                      <p className="font-semibold text-slate-800 dark:text-slate-200 mt-0.5 flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400" />
                        <span>{o.district || o.division}</span>
                      </p>
                    </div>
                  )}
                  {o.fullAddress && (
                    <div className="sm:col-span-2">
                      <span className="text-slate-500 dark:text-slate-400 block">
                        {isBn ? 'ঠিকানা' : 'Address'}
                      </span>
                      <p className="font-medium text-slate-800 dark:text-slate-200 mt-0.5">
                        {o.fullAddress}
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
                        ? `পণ্য (${formatNumber(o.items?.length || 0, true)}টি)`
                        : `Items (${o.items?.length || 0})`}
                    </span>
                  </h4>
                  <div className="divide-y divide-[#EAE0C8] dark:divide-slate-800 rounded-xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
                    {(o.items || []).map((item, idx) => (
                      <div
                        key={idx}
                        className="p-3 flex items-center justify-between gap-3 text-xs bg-white dark:bg-slate-900"
                      >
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
                                ? `পরিমাণ: ${formatNumber(item.quantity, true)}টি`
                                : `Qty: ${item.quantity}`}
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

              <div className="px-5 py-3.5 border-t border-[#EAE0C8] dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => handleDownloadAdvanceReceipt(selectedRecord)}
                    className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>{isBn ? 'অগ্রিম রসিদ ডাউনলোড' : 'Download Advance Receipt'}</span>
                  </button>
                  {onOpenInvoice && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenInvoice(o);
                        setSelectedRecordKey(null);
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
                  onClick={() => setSelectedRecordKey(null)}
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
