import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Loader2,
  MessageSquare,
  Printer,
  Search,
  X,
} from 'lucide-react';
import type { AiBrainConfig, ChatBotDailyAggregate, Order } from '../../../types';
import { isTestOrderRecord } from '../../../lib/chatBotBrainEngine';
import { fetchChatBotOrdersApi } from '../../../lib/chatBotApiClient';
import { CHATBOT_UNIFIED_UPDATED_EVENT } from '../../../lib/chatBotUnifiedSync';
import { getEngineMeta, getSourceBotBadgeLabel } from '../../../lib/aiEngineRegistry';
import { readXadikHandshakeSnapshot } from '../../../lib/aiStatusSnapshot';

interface ChatBotOrdersAnalyticsPanelProps {
  orders: Order[];
  activeBrain?: AiBrainConfig | null;
  loadingOverview?: boolean;
  unansweredCount?: number | null;
  analytics: {
    daily: ChatBotDailyAggregate[];
    byBot: Array<{
      botId: string;
      botName: string;
      conversations: number;
      orders: number;
      unanswered?: number;
      agentHandoffs?: number;
      conversionRate?: number;
    }>;
    totals: {
      conversations: number;
      orders: number;
      unanswered: number;
      agentHandoffs: number;
      conversionRate: number;
    };
    deletedConversationIds: string[];
  };
  dateFrom: string;
  dateTo: string;
  onChangeDateRange: (from: string, to: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onPrintInvoice?: (order: Order) => void;
}

type StatusGroup = 'pending' | 'confirmed' | 'shipped' | 'delivered' | 'cancelled' | 'other';
type StatusFilterValue = 'all' | StatusGroup;
type DatePreset = 'all' | 'today' | '7d' | '30d' | 'month' | 'custom';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

function toBnDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

function formatGroupedNumberBn(num: number): string {
  const safe = Number.isFinite(num) ? Math.round(num) : 0;
  const neg = safe < 0;
  const digits = String(Math.abs(safe));
  let grouped = '';
  for (let i = 0; i < digits.length; i += 1) {
    const posFromEnd = digits.length - i;
    grouped += digits[i];
    if (posFromEnd > 1 && posFromEnd % 3 === 1) {
      grouped += ',';
    }
  }
  return `${neg ? '-' : ''}${toBnDigits(grouped)}`;
}

function formatMoneyBn(amount?: number): string {
  return `৳${formatGroupedNumberBn(Number(amount || 0))}`;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Returns local YYYY-MM-DD in Asia/Dhaka using Intl without US slash format. */
function toDhakaDateKey(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {}
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function getDhakaParts(date: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const num = (type: string) => Number(parts.find((p) => p.type === 'year' && type === 'year' ? true : p.type === type)?.value || 0);
    return {
      year: num('year'),
      month: num('month'),
      day: num('day'),
      hour: num('hour'),
      minute: num('minute'),
    };
  } catch {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
    };
  }
}

function getBnTimeLabel(hour24: number, minute: number): string {
  let period = 'রাত';
  if (hour24 >= 4 && hour24 <= 11) period = 'সকাল';
  else if (hour24 >= 12 && hour24 <= 14) period = 'দুপুর';
  else if (hour24 >= 15 && hour24 <= 17) period = 'বিকাল';
  else if (hour24 >= 18 && hour24 <= 19) period = 'সন্ধ্যা';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${period} ${toBnDigits(hour12)}:${toBnDigits(pad2(minute))}`;
}

function formatBnShortDateTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const p = getDhakaParts(date);
  return `${toBnDigits(pad2(p.day))}/${toBnDigits(pad2(p.month))}/${toBnDigits(p.year)} · ${getBnTimeLabel(p.hour, p.minute)}`;
}

function formatBnFullDateTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const p = getDhakaParts(date);
  const monthName = BN_MONTHS[Math.max(0, Math.min(11, p.month - 1))] || '';
  return `${toBnDigits(p.day)} ${monthName} ${toBnDigits(p.year)}, ${getBnTimeLabel(p.hour, p.minute)}`;
}

function formatBnShortDateKey(dateKey?: string): string {
  if (!dateKey) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!m) return toBnDigits(dateKey);
  return `${toBnDigits(m[3])}/${toBnDigits(m[2])}/${toBnDigits(m[1])}`;
}

function getDateRangeForPreset(preset: Exclude<DatePreset, 'custom'>): { from: string; to: string } {
  if (preset === 'all') return { from: '', to: '' };
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  if (preset === 'today') return { from: to, to };
  if (preset === '7d') {
    const past = new Date(now.getTime() - 6 * 86_400_000);
    return { from: past.toISOString().slice(0, 10), to };
  }
  if (preset === '30d') {
    const past = new Date(now.getTime() - 29 * 86_400_000);
    return { from: past.toISOString().slice(0, 10), to };
  }
  // month
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { from: first.toISOString().slice(0, 10), to };
}

function detectDatePreset(from: string, to: string): DatePreset {
  if (!from && !to) return 'all';
  const today = getDateRangeForPreset('today');
  if (from === today.from && to === today.to) return 'today';
  const d7 = getDateRangeForPreset('7d');
  if (from === d7.from && to === d7.to) return '7d';
  const d30 = getDateRangeForPreset('30d');
  if (from === d30.from && to === d30.to) return '30d';
  const month = getDateRangeForPreset('month');
  if (from === month.from && to === month.to) return 'month';
  return 'custom';
}

function isBotOrder(order: Order): boolean {
  if (!order) return false;
  return Boolean(
    order.isAiBotOrder ||
      order.orderSource === 'chatbot' ||
      order.orderSource === 'ai_bot' ||
      String(order.createdByStaffName || '').toLowerCase().includes('bot')
  );
}

function mapOrderStatus(raw?: string): {
  group: StatusGroup;
  label: string;
  badgeStyle: React.CSSProperties;
} {
  const s = String(raw || '').trim().toLowerCase();
  if (!s || s === 'pending' || s === 'processing' || s === 'new' || s === 'hold' || s === 'on_hold' || s === 'on hold') {
    return {
      group: 'pending',
      label: 'অপেক্ষমাণ',
      badgeStyle: { backgroundColor: '#FEF3C7', color: '#92400E' },
    };
  }
  if (s === 'confirmed' || s === 'approved' || s === 'verified') {
    return {
      group: 'confirmed',
      label: 'নিশ্চিত',
      badgeStyle: { backgroundColor: '#CCFBF1', color: '#0F766E' },
    };
  }
  if (s === 'shipped' || s === 'in transit' || s === 'in_transit' || s === 'on the way' || s === 'dispatched') {
    return {
      group: 'shipped',
      label: 'পাঠানো হয়েছে',
      badgeStyle: { backgroundColor: '#DCFCE7', color: '#166534' },
    };
  }
  if (s === 'delivered' || s === 'completed') {
    return {
      group: 'delivered',
      label: 'ডেলিভারি হয়েছে',
      badgeStyle: { backgroundColor: '#DCFCE7', color: '#166534' },
    };
  }
  if (s === 'cancelled' || s === 'canceled' || s === 'rejected' || s === 'returned' || s === 'failed') {
    return {
      group: 'cancelled',
      label: 'বাতিল',
      badgeStyle: { backgroundColor: '#FEE2E2', color: '#991B1B' },
    };
  }
  return {
    group: 'other',
    label: raw ? String(raw).trim() : 'অন্যান্য',
    badgeStyle: { backgroundColor: '#F3F4F6', color: '#374151' },
  };
}

function getOrderPhone(order: Order): string {
  return String(
    order.customerMobile || order.customerPhone || order.deliveryMobile || order.mobile || order.phone || ''
  ).trim();
}

function getOrderAddress(order: Order): string {
  const parts = [
    order.fullAddress || order.deliveryAddress || order.shippingAddress || order.address,
    order.area,
    order.upazila,
    order.district,
    order.division || order.customerDivision,
  ]
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  // Prefer fullAddress if it already includes area/district
  const primary = parts[0];
  if (parts.length === 1 || (primary.length > 25 && parts.slice(1).some((p) => primary.includes(p)))) {
    return primary;
  }
  return Array.from(new Set(parts)).join(', ');
}

function getProductSummary(order: Order): string {
  const items = Array.isArray(order.items) ? order.items : [];
  if (items.length === 0) return '—';
  const firstName = String(items[0]?.productName || items[0]?.name || '').trim() || 'পণ্য';
  const extraCount = items.length - 1;
  if (extraCount <= 0) return firstName;
  return `${firstName} +${toBnDigits(extraCount)}টি`;
}

function getPaymentMethodBn(order: Order): string {
  const raw = String(order.paymentMethod || '').trim().toLowerCase();
  if (!raw || raw === 'cod' || raw.includes('cash')) return 'ক্যাশ অন ডেলিভারি';
  if (raw.includes('bkash')) return 'বিকাশ';
  if (raw.includes('nagad')) return 'নগদ';
  if (raw.includes('rocket')) return 'রকেট';
  if (raw.includes('bank')) return 'ব্যাংক পেমেন্ট';
  if (raw.includes('card')) return 'কার্ড';
  return String(order.paymentMethod || '—');
}

function getPaymentStatusBn(order: Order): string {
  const raw = String(order.paymentStatus || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'paid' || raw === 'verified') return 'পরিশোধিত';
  if (raw === 'partial' || raw === 'advance' || raw === 'partially_paid') return 'আংশিক পরিশোধিত';
  if (raw === 'unpaid' || raw === 'pending') return 'বকেয়া';
  if (raw === 'refunded') return 'ফেরত দেওয়া হয়েছে';
  return String(order.paymentStatus || '');
}

function getSourceBotLabel(order: Order): string {
  const botKey = order.sourceBot || order.botId || 'kenax';
  return getSourceBotBadgeLabel(botKey, order.sourceBotLabel || order.botName);
}

export const ChatBotOrdersAnalyticsPanel: React.FC<ChatBotOrdersAnalyticsPanelProps> = ({
  orders,
  activeBrain,
  loadingOverview = false,
  unansweredCount = null,
  analytics,
  dateFrom,
  dateTo,
  onChangeDateRange,
  onOpenConversation,
  onPrintInvoice,
}) => {
  const [showTestOrders, setShowTestOrders] = useState(false);
  const [workerBotOrders, setWorkerBotOrders] = useState<Order[]>([]);
  const [workerLoadedOnce, setWorkerLoadedOnce] = useState(false);
  const [workerLoading, setWorkerLoading] = useState(true);
  const [workerError, setWorkerError] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all');
  const [customDateMode, setCustomDateMode] = useState<boolean>(
    () => detectDatePreset(dateFrom, dateTo) === 'custom'
  );

  // Collapsible & Modal
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const closeModalBtnRef = useRef<HTMLButtonElement | null>(null);

  const loadWorkerOrders = useCallback(async () => {
    setWorkerLoading(true);
    setWorkerError(false);
    try {
      const res = await fetchChatBotOrdersApi();
      const normalized: Order[] = (res.orders || [])
        .map((rec: any) => ({
          ...(rec as Order),
          id: String(rec.id || rec.orderId || ''),
          customerName: String(rec.customerName || 'ক্রেতা'),
          customerMobile: String(rec.customerMobile || rec.customerPhone || ''),
          totalAmount: Number(rec.totalAmount || 0),
          orderStatus: rec.orderStatus || 'Pending',
          createdAt: rec.createdAt || new Date().toISOString(),
          isAiBotOrder: true,
          orderSource: 'chatbot',
          botId: rec.botId,
          botName: rec.botName,
          sourceBot: rec.sourceBot,
          sourceBotLabel: rec.sourceBotLabel,
          botConversationId: rec.botConversationId || rec.conversationId,
          isTest: Boolean(rec.isTest),
          isTestOrder: Boolean(rec.isTest || rec.isTestOrder),
        }))
        .filter((o) => Boolean(o.id));
      setWorkerBotOrders(normalized);
    } catch {
      setWorkerError(true);
    } finally {
      setWorkerLoadedOnce(true);
      setWorkerLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadWorkerOrders();
    };
    run();
    const onUnifiedUpdate = () => {
      if (active) void loadWorkerOrders();
    };
    window.addEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUnifiedUpdate);
    return () => {
      active = false;
      window.removeEventListener(CHATBOT_UNIFIED_UPDATED_EVENT, onUnifiedUpdate);
    };
  }, [loadWorkerOrders]);

  useEffect(() => {
    if (!selectedOrder) return;
    closeModalBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedOrder(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedOrder]);

  // Real XADIK connection status (1 inline dot + label, never hard-coded)
  const connectionStatus = useMemo(() => {
    const snap = readXadikHandshakeSnapshot();
    const isXadikActive =
      Boolean(activeBrain && getEngineMeta(activeBrain.provider || activeBrain.id).key === 'xadik_ai');
    if (loadingOverview && !activeBrain && !snap?.checked) {
      return { dot: '#9CA3AF', label: 'XADIK যাচাই চলছে' };
    }
    const connected = Boolean(
      (isXadikActive && activeBrain?.isConnected && activeBrain.lastTestOk !== false) ||
        (snap?.checked && snap.connected && snap.botOnline && snap.enabled)
    );
    if (connected) {
      return { dot: '#0F766E', label: 'XADIK সংযুক্ত' };
    }
    return { dot: '#F2A007', label: 'XADIK সংযুক্ত নয়' };
  }, [activeBrain, loadingOverview]);

  const deletedSet = useMemo(
    () => new Set(analytics.deletedConversationIds || []),
    [analytics.deletedConversationIds]
  );

  // Merge Firestore orders + synced bot orders, deduped by id, newest first
  const allBotOrders = useMemo(() => {
    const mergedMap = new Map<string, Order>();
    for (const o of orders || []) {
      if (o && o.id && isBotOrder(o)) {
        mergedMap.set(o.id, o);
      }
    }
    for (const wo of workerBotOrders) {
      if (!wo || !wo.id) continue;
      const existing = mergedMap.get(wo.id);
      mergedMap.set(
        wo.id,
        existing
          ? {
              ...wo,
              ...existing,
              sourceBot: existing.sourceBot || wo.sourceBot,
              sourceBotLabel: existing.sourceBotLabel || wo.sourceBotLabel,
            }
          : wo
      );
    }
    return Array.from(mergedMap.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  }, [orders, workerBotOrders]);

  // Orders matching current test-mode toggle
  const modeBotOrders = useMemo(
    () =>
      allBotOrders.filter((o) => {
        const isT = isTestOrderRecord(o);
        return showTestOrders ? isT : !isT;
      }),
    [allBotOrders, showTestOrders]
  );

  // Active date preset synced with props
  const derivedPreset = detectDatePreset(dateFrom, dateTo);
  const activeDatePreset: DatePreset = customDateMode ? 'custom' : derivedPreset;
  const default30d = useMemo(() => getDateRangeForPreset('30d'), []);

  // Orders matching date range + search + status
  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return modeBotOrders.filter((ord) => {
      if (dateFrom || dateTo) {
        const dk = toDhakaDateKey(ord.createdAt);
        if (dk) {
          if (dateFrom && dk < dateFrom) return false;
          if (dateTo && dk > dateTo) return false;
        }
      }
      if (statusFilter !== 'all') {
        if (mapOrderStatus(ord.orderStatus).group !== statusFilter) return false;
      }
      if (q) {
        const idHit = String(ord.id || '').toLowerCase().includes(q);
        const nameHit = String(ord.customerName || '').toLowerCase().includes(q);
        const phoneHit = getOrderPhone(ord).toLowerCase().includes(q);
        const productHit = (ord.items || []).some((it) =>
          String(it.productName || it.name || '').toLowerCase().includes(q)
        );
        if (!idHit && !nameHit && !phoneHit && !productHit) return false;
      }
      return true;
    });
  }, [modeBotOrders, dateFrom, dateTo, statusFilter, searchQuery]);

  // Real summary strip metrics (always match the currently shown filteredOrders)
  const summaryStats = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let totalAmount = 0;
    for (const ord of filteredOrders) {
      const group = mapOrderStatus(ord.orderStatus).group;
      if (group === 'pending') pending += 1;
      if (group === 'confirmed') confirmed += 1;
      totalAmount += Number(ord.totalAmount || 0);
    }
    return {
      total: filteredOrders.length,
      pending,
      confirmed,
      totalAmount,
    };
  }, [filteredOrders]);

  const hasOtherStatus = useMemo(
    () => modeBotOrders.some((o) => mapOrderStatus(o.orderStatus).group === 'other'),
    [modeBotOrders]
  );

  const hasActiveFilters = Boolean(
    searchQuery.trim() ||
      statusFilter !== 'all' ||
      showTestOrders ||
      customDateMode ||
      dateFrom !== default30d.from ||
      dateTo !== default30d.to
  );

  const handlePresetChange = (value: DatePreset) => {
    if (value === 'custom') {
      setCustomDateMode(true);
      return;
    }
    setCustomDateMode(false);
    const next = getDateRangeForPreset(value);
    onChangeDateRange(next.from, next.to);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setShowTestOrders(false);
    setCustomDateMode(false);
    onChangeDateRange(default30d.from, default30d.to);
  };

  const showInitialLoading = !workerLoadedOnce && workerLoading && allBotOrders.length === 0;
  const showHardError = workerError && allBotOrders.length === 0 && !workerLoading;

  const hasConversionBasis = analytics.totals.conversations > 0;
  const conversionRateDisplay = hasConversionBasis
    ? `${toBnDigits(
        Math.min(
          100,
          Math.round((analytics.totals.orders / analytics.totals.conversations) * 1000) / 10
        )
      )}%`
    : null;

  const maxDailyConv = useMemo(
    () => Math.max(1, ...analytics.daily.map((d) => d.conversations || 0)),
    [analytics.daily]
  );

  const fieldClasses =
    'h-[44px] lg:h-[40px] rounded-[8px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[13px] text-[#1F2937] dark:text-slate-100 placeholder:text-[#6B7280] focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 transition-colors';

  return (
    <div className="kx-bot-orders-font space-y-4 leading-[1.5]">
      {/* Block A — Header row (title left, 1-line inline connection status right) */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 className="text-[18px] font-semibold text-[#1F2937] dark:text-slate-100 leading-[1.4]">
          বটের অর্ডার
        </h1>
        <div className="inline-flex items-center gap-2 text-[13px] font-medium text-[#6B7280] dark:text-slate-300 leading-[1.4]">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: connectionStatus.dot }}
            aria-hidden="true"
          />
          <span>{connectionStatus.label}</span>
        </div>
      </div>

      {/* Block B — Single compact analytics strip (4 metrics, hairline dividers) */}
      <div className="rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="grid grid-cols-2 lg:grid-cols-4">
          <div className="px-4 py-3 lg:h-[60px] lg:flex lg:items-center lg:justify-between border-b lg:border-b-0 border-r border-[#E5E7EB] dark:border-slate-800">
            <div className="text-[12px] text-[#6B7280] dark:text-slate-400">মোট অর্ডার</div>
            <div className="text-[16px] font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums leading-[1.4]">
              {showInitialLoading ? '—' : toBnDigits(summaryStats.total)}
            </div>
          </div>
          <div className="px-4 py-3 lg:h-[60px] lg:flex lg:items-center lg:justify-between border-b lg:border-b-0 lg:border-r border-[#E5E7EB] dark:border-slate-800">
            <div className="text-[12px] text-[#6B7280] dark:text-slate-400">অপেক্ষমাণ</div>
            <div className="text-[16px] font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums leading-[1.4]">
              {showInitialLoading ? '—' : toBnDigits(summaryStats.pending)}
            </div>
          </div>
          <div className="px-4 py-3 lg:h-[60px] lg:flex lg:items-center lg:justify-between border-r border-[#E5E7EB] dark:border-slate-800">
            <div className="text-[12px] text-[#6B7280] dark:text-slate-400">নিশ্চিত</div>
            <div className="text-[16px] font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums leading-[1.4]">
              {showInitialLoading ? '—' : toBnDigits(summaryStats.confirmed)}
            </div>
          </div>
          <div className="px-4 py-3 lg:h-[60px] lg:flex lg:items-center lg:justify-between">
            <div className="text-[12px] text-[#6B7280] dark:text-slate-400">মোট টাকা</div>
            <div className="text-[16px] font-semibold text-[#0F766E] dark:text-teal-400 tabular-nums leading-[1.4]">
              {showInitialLoading ? '—' : formatMoneyBn(summaryStats.totalAmount)}
            </div>
          </div>
        </div>
      </div>

      {/* Block C — Slim toolbar (quiet at 0 orders: hide search & status filter when list is empty) */}
      {(() => {
        const showListFilters =
          modeBotOrders.length > 0 || Boolean(searchQuery.trim()) || statusFilter !== 'all';
        return (
          <div className="space-y-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
              {showListFilters && (
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-4 h-4 text-[#6B7280] pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="নাম, মোবাইল বা অর্ডার নম্বর খুঁজুন"
                    aria-label="নাম, মোবাইল বা অর্ডার নম্বর খুঁজুন"
                    className={`${fieldClasses} w-full pl-9 pr-9`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="খোঁজ মুছুন"
                      className="w-7 h-7 flex items-center justify-center rounded-[6px] text-[#6B7280] hover:text-[#1F2937] dark:hover:text-white absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {/* Filters row (2-up on mobile, inline on desktop) */}
              <div
                className={`grid grid-cols-2 lg:flex lg:items-center gap-2.5 shrink-0 ${
                  showListFilters ? '' : 'w-full lg:w-auto'
                }`}
              >
                {showListFilters && (
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as StatusFilterValue)}
                    aria-label="অবস্থা"
                    className={`${fieldClasses} px-3 lg:w-[150px] cursor-pointer`}
                  >
                    <option value="all">সব অবস্থা</option>
                    <option value="pending">অপেক্ষমাণ</option>
                    <option value="confirmed">নিশ্চিত</option>
                    <option value="shipped">পাঠানো হয়েছে</option>
                    <option value="delivered">ডেলিভারি হয়েছে</option>
                    <option value="cancelled">বাতিল</option>
                    {hasOtherStatus && <option value="other">অন্যান্য</option>}
                  </select>
                )}

            <select
              value={activeDatePreset}
              onChange={(e) => handlePresetChange(e.target.value as DatePreset)}
              aria-label="তারিখের সময়সীমা"
              className={`${fieldClasses} px-3 lg:w-[148px] cursor-pointer`}
            >
              <option value="all">সব সময়</option>
              <option value="today">আজ</option>
              <option value="7d">গত ৭ দিন</option>
              <option value="30d">গত ৩০ দিন</option>
              <option value="month">এই মাস</option>
              <option value="custom">নির্দিষ্ট তারিখ</option>
            </select>

            <button
              type="button"
              onClick={() => setShowTestOrders((p) => !p)}
              aria-pressed={showTestOrders}
              className={`h-[44px] lg:h-[40px] px-3 rounded-[8px] border text-[13px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                hasActiveFilters ? '' : 'col-span-2 lg:col-span-1'
              } ${
                showTestOrders
                  ? 'border-[#0F766E] bg-[#CCFBF1] text-[#0F766E] dark:bg-teal-900/40 dark:text-teal-300'
                  : 'border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[#1F2937] dark:text-slate-200 hover:bg-[#F9FAFB] dark:hover:bg-slate-800'
              }`}
            >
              {showTestOrders ? 'টেস্ট অর্ডার দেখানো হচ্ছে' : 'টেস্ট অর্ডার দেখুন'}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="h-[44px] lg:h-[40px] px-3 rounded-[8px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[13px] font-medium text-[#0F766E] dark:text-teal-400 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer transition-colors"
              >
                মুছুন
              </button>
            )}
          </div>
        </div>

        {/* Custom date inputs (only when নির্দিষ্ট তারিখ selected) */}
        {customDateMode && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => onChangeDateRange(e.target.value, dateTo)}
              aria-label="শুরুর তারিখ"
              className={`${fieldClasses} px-3 flex-1 sm:flex-none sm:w-[165px]`}
            />
            <span className="text-[13px] text-[#6B7280] dark:text-slate-400">থেকে</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => onChangeDateRange(dateFrom, e.target.value)}
              aria-label="শেষ তারিখ"
              className={`${fieldClasses} px-3 flex-1 sm:flex-none sm:w-[165px]`}
            />
          </div>
        )}
      </div>
        );
      })()}

      {/* Block D — Orders list */}
      <div className="space-y-2">
        <div className="text-[13px] text-[#6B7280] dark:text-slate-400 leading-[1.4]">
          {showInitialLoading ? 'লোড হচ্ছে…' : `মোট ${toBnDigits(filteredOrders.length)}টি অর্ডার`}
        </div>

        {showInitialLoading ? (
          <div className="rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] h-[112px] flex items-center justify-center gap-2 text-[13px] text-[#6B7280] dark:text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#0F766E]" />
            <span>লোড হচ্ছে…</span>
          </div>
        ) : showHardError ? (
          <div
            className="rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-[#FEF2F2] dark:bg-red-950/30 px-4 py-6 text-center space-y-2.5"
            role="alert"
          >
            <div className="text-[14px] font-semibold text-[#B91C1C] dark:text-red-300">
              অর্ডার লোড করা যায়নি
            </div>
            <div className="text-[13px] text-[#B91C1C]/90 dark:text-red-300/90">
              সংযোগে সমস্যা হয়েছে, আবার চেষ্টা করুন।
            </div>
            <button
              type="button"
              onClick={() => void loadWorkerOrders()}
              className="h-[36px] px-4 rounded-[8px] border border-[#B91C1C]/30 bg-white dark:bg-[#111827] text-[13px] font-medium text-[#B91C1C] dark:text-red-300 hover:bg-[#FEF2F2] cursor-pointer"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-9 text-center space-y-1.5">
            {modeBotOrders.length === 0 ? (
              <div className="text-[14px] font-medium text-[#6B7280] dark:text-slate-400">
                এই সময়ে বট কোনো অর্ডার করেনি
              </div>
            ) : (
              <>
                <div className="text-[14px] font-semibold text-[#1F2937] dark:text-slate-100">
                  কোনো অর্ডার পাওয়া যায়নি
                </div>
                <div className="text-[13px] text-[#6B7280] dark:text-slate-400">
                  খোঁজ বা ফিল্টার বদলে আবার দেখুন।
                </div>
                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="text-[13px] font-medium text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    মুছুন
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            {/* Desktop table (≥1024px) */}
            <div className="hidden lg:block rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="h-[40px] bg-[#F9FAFB] dark:bg-slate-800/60 border-b border-[#E5E7EB] dark:border-slate-800 text-[12px] font-semibold text-[#6B7280] dark:text-slate-400">
                      <th className="px-4 font-semibold whitespace-nowrap">অর্ডার</th>
                      <th className="px-4 font-semibold">ক্রেতা</th>
                      <th className="px-4 font-semibold">পণ্য</th>
                      <th className="px-4 font-semibold text-right whitespace-nowrap">টাকা</th>
                      <th className="px-4 font-semibold whitespace-nowrap">অবস্থা</th>
                      <th className="px-4 font-semibold whitespace-nowrap">সময়</th>
                      <th className="px-4 font-semibold text-right w-[1%]" aria-label="কাজ" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E7EB] dark:divide-slate-800 text-[13px]">
                    {filteredOrders.map((ord) => {
                      const status = mapOrderStatus(ord.orderStatus);
                      const phone = getOrderPhone(ord);
                      const convId = ord.botConversationId;
                      const chatDeleted = Boolean(convId && deletedSet.has(convId));
                      const isTest = isTestOrderRecord(ord);
                      return (
                        <tr
                          key={ord.id}
                          className="h-[54px] hover:bg-[#F9FAFB] dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-4 py-2 whitespace-nowrap leading-[1.4]">
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(ord)}
                              className="font-mono text-[13px] font-semibold text-[#1F2937] dark:text-slate-100 hover:text-[#0F766E] dark:hover:text-teal-400 cursor-pointer"
                            >
                              {ord.id}
                            </button>
                            {isTest && (
                              <span className="ml-1.5 text-[11px] text-[#6B7280] dark:text-slate-400">
                                (টেস্ট)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2 max-w-[190px] leading-[1.4]">
                            <div className="font-medium text-[#1F2937] dark:text-slate-100 truncate">
                              {ord.customerName || 'ক্রেতা'}
                            </div>
                            {phone && (
                              <div className="text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums truncate">
                                {phone}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2 max-w-[200px] text-[#1F2937] dark:text-slate-200 truncate leading-[1.4]">
                            {getProductSummary(ord)}
                          </td>
                          <td className="px-4 py-2 text-right font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums whitespace-nowrap leading-[1.4]">
                            {formatMoneyBn(ord.totalAmount)}
                          </td>
                          <td className="px-4 py-2 whitespace-nowrap leading-[1.4]">
                            <span
                              className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-medium"
                              style={status.badgeStyle}
                            >
                              {status.label}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-[12px] text-[#6B7280] dark:text-slate-400 whitespace-nowrap leading-[1.4]">
                            {formatBnShortDateTime(ord.createdAt)}
                          </td>
                          <td className="px-4 py-2 text-right whitespace-nowrap leading-[1.4]">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedOrder(ord)}
                                className="h-[32px] px-2.5 rounded-[8px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[12px] font-medium text-[#1F2937] dark:text-slate-200 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 cursor-pointer"
                              >
                                বিস্তারিত
                              </button>
                              {convId &&
                                (chatDeleted ? (
                                  <span className="text-[12px] text-[#6B7280] dark:text-slate-500">
                                    চ্যাট মুছে ফেলা হয়েছে
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onOpenConversation(convId)}
                                    className="h-[32px] px-2.5 inline-flex items-center gap-1 rounded-[8px] text-[12px] font-medium text-[#0F766E] dark:text-teal-400 hover:bg-[#CCFBF1]/40 dark:hover:bg-teal-900/30 cursor-pointer"
                                  >
                                    <MessageSquare className="w-3.5 h-3.5" />
                                    <span>চ্যাট দেখুন</span>
                                  </button>
                                ))}
                              {onPrintInvoice && (
                                <button
                                  type="button"
                                  onClick={() => onPrintInvoice(ord)}
                                  aria-label="ইনভয়েস প্রিন্ট"
                                  title="ইনভয়েস প্রিন্ট"
                                  className="w-8 h-8 inline-flex items-center justify-center rounded-[8px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[#6B7280] hover:text-[#1F2937] hover:bg-[#F9FAFB] dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <Printer className="w-3.5 h-3.5" />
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
            </div>

            {/* Mobile compact hairline list (<1024px) */}
            <div className="lg:hidden rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] divide-y divide-[#E5E7EB] dark:divide-slate-800 overflow-hidden">
              {filteredOrders.map((ord) => {
                const status = mapOrderStatus(ord.orderStatus);
                const isTest = isTestOrderRecord(ord);
                return (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => setSelectedOrder(ord)}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-[#F9FAFB] dark:hover:bg-slate-800/40 active:bg-[#F9FAFB] transition-colors cursor-pointer space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[14px] font-medium text-[#1F2937] dark:text-slate-100 truncate leading-[1.4]">
                        {ord.customerName || 'ক্রেতা'}
                      </span>
                      <span
                        className="shrink-0 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium leading-[1.3]"
                        style={status.badgeStyle}
                      >
                        {status.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[12px] text-[#6B7280] dark:text-slate-400 min-w-0 leading-[1.4]">
                      <span className="font-mono shrink-0 text-[#1F2937]/80 dark:text-slate-300">
                        {ord.id}
                      </span>
                      {isTest && <span className="shrink-0">(টেস্ট)</span>}
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{getProductSummary(ord)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 leading-[1.4]">
                      <span className="text-[14px] font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums">
                        {formatMoneyBn(ord.totalAmount)}
                      </span>
                      <span className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate">
                        {formatBnShortDateTime(ord.createdAt)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Block E — ONE collapsed secondary section at bottom (closed by default) */}
      <div className="rounded-[10px] border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <button
          type="button"
          onClick={() => setBreakdownOpen((v) => !v)}
          aria-expanded={breakdownOpen}
          className="w-full h-[44px] px-4 flex items-center justify-between text-left hover:bg-[#F9FAFB] dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
        >
          <span className="text-[14px] font-semibold text-[#1F2937] dark:text-slate-100">
            বিস্তারিত হিসাব
          </span>
          <ChevronDown
            className={`w-4 h-4 text-[#6B7280] transition-transform ${
              breakdownOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {breakdownOpen && (
          <div className="border-t border-[#E5E7EB] dark:border-slate-800 p-4 space-y-5">
            {/* Conversion summary (only show conversion rate when conversations > 0) */}
            {hasConversionBasis && (
              <div className="space-y-2 pb-4 border-b border-[#E5E7EB] dark:border-slate-800">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                      বট কথোপকথন
                    </div>
                    <div className="text-[15px] font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums">
                      {toBnDigits(analytics.totals.conversations)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                      বট অর্ডার
                    </div>
                    <div className="text-[15px] font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums">
                      {toBnDigits(analytics.totals.orders)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                      রূপান্তর হার
                    </div>
                    <div className="text-[15px] font-semibold text-[#0F766E] dark:text-teal-400 tabular-nums">
                      {conversionRateDisplay}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                      উত্তর হয়নি
                    </div>
                    <div className="text-[15px] font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums">
                      {typeof unansweredCount === 'number' ? toBnDigits(unansweredCount) : '—'}
                    </div>
                  </div>
                </div>
                <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                  রূপান্তর হার = বট অর্ডার ÷ বট কথোপকথন × ১০০
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Per-bot breakdown */}
              <div className="space-y-2.5">
                <div className="text-[13px] font-semibold text-[#1F2937] dark:text-slate-100">
                  বট অনুযায়ী হিসাব
                </div>
                {analytics.byBot.length === 0 ? (
                  <div className="text-[13px] text-[#6B7280] dark:text-slate-400 py-2">
                    কোনো তথ্য নেই
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {analytics.byBot.map((b) => {
                      const hasConv = b.conversations > 0;
                      const rate = hasConv
                        ? Math.min(100, Math.round((b.orders / b.conversations) * 1000) / 10)
                        : null;
                      return (
                        <div key={b.botId} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span className="font-medium text-[#1F2937] dark:text-slate-200 truncate">
                              {b.botName}
                            </span>
                            <span className="text-[#6B7280] dark:text-slate-400 tabular-nums shrink-0">
                              {toBnDigits(b.conversations)} চ্যাট · {toBnDigits(b.orders)} অর্ডার
                              {rate !== null ? ` · ${toBnDigits(rate)}%` : ''}
                            </span>
                          </div>
                          <div className="h-[6px] w-full rounded-full bg-[#F3F4F6] dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#0F766E]"
                              style={{
                                width: `${rate !== null ? Math.max(rate > 0 ? 4 : 0, rate) : 0}%`,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Daily breakdown */}
              <div className="space-y-2.5">
                <div className="text-[13px] font-semibold text-[#1F2937] dark:text-slate-100">
                  দৈনিক হিসাব
                </div>
                {analytics.daily.length === 0 ? (
                  <div className="text-[13px] text-[#6B7280] dark:text-slate-400 py-2">
                    কোনো তথ্য নেই
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[220px] overflow-y-auto pr-1">
                    {analytics.daily.slice(-14).map((d, idx) => {
                      const pct =
                        d.conversations > 0
                          ? Math.round(((d.conversations || 0) / maxDailyConv) * 100)
                          : 0;
                      const rate =
                        d.conversations > 0
                          ? Math.min(100, Math.round((d.orders / d.conversations) * 1000) / 10)
                          : null;
                      return (
                        <div key={`${d.date}-${d.botId}-${idx}`} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[12px]">
                            <span className="text-[#1F2937] dark:text-slate-200 truncate">
                              {formatBnShortDateKey(d.date)} · {d.botName}
                            </span>
                            <span className="text-[#6B7280] dark:text-slate-400 tabular-nums shrink-0">
                              {toBnDigits(d.conversations)} চ্যাট · {toBnDigits(d.orders)} অর্ডার
                              {rate !== null ? ` · ${toBnDigits(rate)}%` : ''}
                            </span>
                          </div>
                          <div className="h-[6px] w-full rounded-full bg-[#F3F4F6] dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#F2A007]"
                              style={{ width: `${pct > 0 ? Math.max(4, pct) : 0}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Order Details Modal */}
      {selectedOrder && (() => {
        const status = mapOrderStatus(selectedOrder.orderStatus);
        const phone = getOrderPhone(selectedOrder);
        const address = getOrderAddress(selectedOrder);
        const items = Array.isArray(selectedOrder.items) ? selectedOrder.items : [];
        const convId = selectedOrder.botConversationId;
        const chatDeleted = Boolean(convId && deletedSet.has(convId));
        const paymentStatusBn = getPaymentStatusBn(selectedOrder);
        const subtotalVal =
          typeof selectedOrder.subtotal === 'number' && selectedOrder.subtotal > 0
            ? selectedOrder.subtotal
            : items.reduce((acc, it) => acc + Number(it.total ?? (it.price || 0) * (it.quantity || 1)), 0);
        const deliveryVal = Number(selectedOrder.deliveryCharge || 0);
        const discountVal = Number(selectedOrder.discount ?? selectedOrder.discountAmount ?? 0);
        const trackingVal = String(
          selectedOrder.trackingNumber || selectedOrder.courierConsignmentId || ''
        ).trim();
        const txIdVal = String(selectedOrder.transactionId || '').trim();

        return (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
            onClick={() => setSelectedOrder(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="kx-bot-order-detail-title"
          >
            <div
              className="w-full sm:max-w-[560px] max-h-[90vh] flex flex-col rounded-t-[10px] sm:rounded-[10px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal header */}
              <div className="px-4 py-3 border-b border-[#E5E7EB] dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="min-w-0 flex items-center gap-2 flex-wrap">
                  <h2
                    id="kx-bot-order-detail-title"
                    className="text-[16px] font-semibold text-[#1F2937] dark:text-slate-100"
                  >
                    অর্ডারের বিবরণ
                  </h2>
                  <span className="font-mono text-[13px] font-semibold text-[#6B7280] dark:text-slate-400">
                    #{selectedOrder.id}
                  </span>
                  <span
                    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                    style={status.badgeStyle}
                  >
                    {status.label}
                  </span>
                </div>
                <button
                  ref={closeModalBtnRef}
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  aria-label="বন্ধ করুন"
                  className="w-8 h-8 inline-flex items-center justify-center rounded-[8px] text-[#6B7280] hover:bg-[#F9FAFB] dark:hover:bg-slate-800 hover:text-[#1F2937] cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal body */}
              <div className="px-4 py-4 overflow-y-auto space-y-4 text-[13px]">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5">
                  <div>
                    <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">সময়</dt>
                    <dd className="text-[#1F2937] dark:text-slate-100 font-medium">
                      {formatBnFullDateTime(selectedOrder.createdAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">উৎস</dt>
                    <dd className="text-[#1F2937] dark:text-slate-100 font-medium">
                      {getSourceBotLabel(selectedOrder)}
                      {isTestOrderRecord(selectedOrder) ? ' (টেস্ট)' : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">ক্রেতা</dt>
                    <dd className="text-[#1F2937] dark:text-slate-100 font-medium">
                      {selectedOrder.customerName || 'ক্রেতা'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">মোবাইল</dt>
                    <dd className="text-[#1F2937] dark:text-slate-100 font-medium tabular-nums">
                      {phone || '—'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">ঠিকানা</dt>
                    <dd className="text-[#1F2937] dark:text-slate-100">
                      {address || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">পেমেন্ট</dt>
                    <dd className="text-[#1F2937] dark:text-slate-100 font-medium">
                      {getPaymentMethodBn(selectedOrder)}
                      {paymentStatusBn ? ` · ${paymentStatusBn}` : ''}
                    </dd>
                  </div>
                  {txIdVal && (
                    <div>
                      <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">
                        লেনদেন নম্বর
                      </dt>
                      <dd className="font-mono text-[#1F2937] dark:text-slate-100">{txIdVal}</dd>
                    </div>
                  )}
                  {trackingVal && (
                    <div>
                      <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">
                        ট্র্যাকিং নম্বর
                      </dt>
                      <dd className="font-mono text-[#1F2937] dark:text-slate-100">{trackingVal}</dd>
                    </div>
                  )}
                  {selectedOrder.notes && (
                    <div className="sm:col-span-2">
                      <dt className="text-[12px] text-[#6B7280] dark:text-slate-400">নোট</dt>
                      <dd className="text-[#1F2937] dark:text-slate-100">{selectedOrder.notes}</dd>
                    </div>
                  )}
                </dl>

                {/* Items */}
                <div className="border-t border-[#E5E7EB] dark:border-slate-800 pt-3 space-y-2">
                  <div className="text-[12px] font-semibold text-[#6B7280] dark:text-slate-400">
                    পণ্যসমূহ
                  </div>
                  {items.length === 0 ? (
                    <div className="text-[#6B7280] dark:text-slate-400">কোনো পণ্য যুক্ত নেই</div>
                  ) : (
                    <div className="divide-y divide-[#E5E7EB] dark:divide-slate-800 border border-[#E5E7EB] dark:border-slate-800 rounded-[8px]">
                      {items.map((it, idx) => {
                        const variantText = [
                          it.variant,
                          it.selectedVariation,
                          it.selectedColor,
                          it.selectedSize,
                        ]
                          .map((v) => String(v || '').trim())
                          .filter(Boolean)
                          .join(' · ');
                        const qty = Number(it.quantity || 1);
                        const lineTotal = Number(it.total ?? Number(it.price || 0) * qty);
                        return (
                          <div
                            key={`${it.productId || it.id || idx}-${idx}`}
                            className="px-3 py-2 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-[#1F2937] dark:text-slate-100 truncate">
                                {it.productName || it.name || 'পণ্য'}
                              </div>
                              <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                                {variantText ? `${variantText} · ` : ''}পরিমাণ: {toBnDigits(qty)}
                              </div>
                            </div>
                            <div className="font-semibold text-[#1F2937] dark:text-slate-100 tabular-nums shrink-0">
                              {formatMoneyBn(lineTotal)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Totals */}
                <div className="border-t border-[#E5E7EB] dark:border-slate-800 pt-3 space-y-1.5">
                  {subtotalVal > 0 && (
                    <div className="flex items-center justify-between text-[#6B7280] dark:text-slate-400">
                      <span>উপমোট</span>
                      <span className="tabular-nums">{formatMoneyBn(subtotalVal)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between text-[#6B7280] dark:text-slate-400">
                    <span>ডেলিভারি চার্জ</span>
                    <span className="tabular-nums">{formatMoneyBn(deliveryVal)}</span>
                  </div>
                  {discountVal > 0 && (
                    <div className="flex items-center justify-between text-[#6B7280] dark:text-slate-400">
                      <span>ছাড়</span>
                      <span className="tabular-nums">-{formatMoneyBn(discountVal)}</span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-1.5 border-t border-[#E5E7EB] dark:border-slate-800 text-[15px] font-semibold">
                    <span className="text-[#1F2937] dark:text-slate-100">সর্বমোট</span>
                    <span className="text-[#0F766E] dark:text-teal-400 tabular-nums">
                      {formatMoneyBn(selectedOrder.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Modal footer */}
              <div className="px-4 py-3 border-t border-[#E5E7EB] dark:border-slate-800 flex flex-wrap items-center justify-end gap-2">
                {convId &&
                  (chatDeleted ? (
                    <span className="text-[12px] text-[#6B7280] dark:text-slate-400 mr-auto">
                      চ্যাট মুছে ফেলা হয়েছে
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOrder(null);
                        onOpenConversation(convId);
                      }}
                      className="h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-[8px] bg-[#0F766E] text-white text-[13px] font-medium hover:bg-[#0D625B] cursor-pointer mr-auto"
                    >
                      <MessageSquare className="w-4 h-4" />
                      <span>চ্যাট দেখুন</span>
                    </button>
                  ))}
                {onPrintInvoice && (
                  <button
                    type="button"
                    onClick={() => onPrintInvoice(selectedOrder)}
                    className="h-[38px] px-3.5 inline-flex items-center gap-1.5 rounded-[8px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[13px] font-medium text-[#1F2937] dark:text-slate-200 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>ইনভয়েস প্রিন্ট</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedOrder(null)}
                  className="h-[38px] px-3.5 rounded-[8px] border border-[#E5E7EB] dark:border-slate-700 bg-white dark:bg-[#111827] text-[13px] font-medium text-[#1F2937] dark:text-slate-200 hover:bg-[#F9FAFB] dark:hover:bg-slate-800 cursor-pointer"
                >
                  বন্ধ করুন
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
