import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  BadgeCheck,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  History,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  Printer,
  RotateCcw,
  Search,
  TrendingUp,
  Truck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { ActivityLog, Order, OrderStatus, StaffUser, UserRole } from '../../types';
import { ClickableOrderId } from '../common/ClickableOrderId';
import { useLanguage } from '../../context/LanguageContext';
import { deduplicateOrdersById, getCanonicalOrderBucket } from '../../utils/salesAnalytics';
import {
  formatMyNumber,
  formatMyTaka,
  MY_DASH_PALETTE,
  MyDailyTrendPoint,
  MyOutcomeDonutChart,
  MyOutcomeSlice,
  MyPersonalTrendChart,
  MyStageBarDatum,
  MyStageValueBarChart,
  toBnDigits,
} from './AdminMyDashboardCharts';
import { MyAttendanceAndLeaveCard } from './MyAttendanceAndLeaveCard';

interface AdminMyDashboardProps {
  orders: Order[];
  staffList: StaffUser[];
  currentStaff: StaffUser | null;
  currentRole: UserRole;
  activityLogs: ActivityLog[];
  onUpdateOrderStatus: (
    orderId: string,
    newStatus: OrderStatus,
    courierName?: string,
    trackingNumber?: string,
    staff?: { id?: string; name?: string; role?: string },
    notes?: string
  ) => void;
  onPrintInvoice?: (order: Order) => void;
  onSelectTab?: (tab: any) => void;
  onOpenMyPerformanceProfile?: (staffKey: string) => void;
}

type TimeRangeFilter = 'all' | 'today' | 'yesterday' | '7days' | '30days';
type HandledTab = 'delivered' | 'returned' | 'cancelled';

interface MoneyBreakdown {
  gross: number;
  delivery: number;
  discount: number;
  net: number;
}

interface PersonalActivityEntry {
  id: string;
  action: string;
  details: string;
  orderId?: string;
  timestampMs: number;
  rawTimestamp: string;
  kind: 'confirm' | 'deliver' | 'process' | 'cancel' | 'return' | 'payment' | 'other';
}

const DHAKA_TZ = 'Asia/Dhaka';

const TEST_ORDER_PATTERN =
  /\b(test|testing|demo|verify|verification|audit|qa|sample|dummy|fake|check)\b|টেস্ট|পরীক্ষা|ভেরিফিকেশন|ডেমো/i;

const DUMMY_PHONES = new Set([
  '01700000000',
  '01800000000',
  '01900000000',
  '01600000000',
  '01500000000',
  '01300000000',
  '01400000000',
  '01111111111',
  '01234567890',
  '01000000000',
  '00000000000',
]);

const NON_STAFF_ACTORS = new Set([
  'customer',
  'system',
  'storefront',
  'website',
  'checkout',
  'guest',
  'bot',
  'ai',
  'aibot',
  'chatbot',
  'webhook',
  'courier',
  'auto',
  'automated',
]);

function isTestOrVerificationOrder(order: Order): boolean {
  if (!order) return false;
  const anyOrder = order as unknown as Record<string, unknown>;
  if (anyOrder.isTestOrder === true || anyOrder.isTest === true || anyOrder.isVerificationOrder === true) {
    return true;
  }

  const normalizedPhone = String(order.deliveryMobile || order.customerMobile || '').replace(/\D/g, '');
  if (normalizedPhone && DUMMY_PHONES.has(normalizedPhone)) {
    return true;
  }

  const haystack = [
    order.id,
    order.customerName,
    order.deliveryName,
    order.customerEmail,
    order.deliveryAddress,
    order.fullAddress,
    order.notes,
    order.adminNotes,
    anyOrder.orderNote,
    anyOrder.adminNote,
  ]
    .filter(Boolean)
    .join(' ');

  return TEST_ORDER_PATTERN.test(haystack);
}

function parseTimestampMs(raw: unknown): number | null {
  if (!raw) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { toDate?: () => Date; seconds?: number };
    if (typeof obj.toDate === 'function') {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.seconds === 'number') {
      return obj.seconds * 1000;
    }
  }
  const ms = new Date(String(raw)).getTime();
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

function getDhakaDateKey(ms: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DHAKA_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(ms));
  } catch {
    const d = new Date(ms + 6 * 60 * 60 * 1000);
    return d.toISOString().slice(0, 10);
  }
}

function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function formatDhakaDateTime(raw: string | number | undefined, isBn: boolean): string {
  const ms = parseTimestampMs(raw);
  if (!ms) return '—';
  const dateObj = new Date(ms);
  try {
    const datePart = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(dateObj);
    const timePart = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dateObj);
    return `${datePart} · ${timePart}`;
  } catch {
    const fallback = dateObj.toLocaleString(isBn ? 'bn-BD' : 'en-GB');
    return isBn ? toBnDigits(fallback) : fallback;
  }
}

function formatDhakaShortDay(dateKey: string, isBn: boolean): { short: string; full: string } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 6, 0, 0));
  try {
    const short = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
    }).format(dt);
    const full = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: DHAKA_TZ,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(dt);
    return { short, full };
  } catch {
    return { short: dateKey.slice(5), full: dateKey };
  }
}

function maskPhoneNumber(raw?: string, isBn = false): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '—';
  const digits = cleaned.replace(/[^\d+]/g, '');
  if (digits.length < 7) return isBn ? toBnDigits(digits) : digits;
  const prefix = digits.slice(0, 5);
  const suffix = digits.slice(-3);
  const masked = `${prefix}•••${suffix}`;
  return isBn ? toBnDigits(masked) : masked;
}

function computeMoneyBreakdown(list: Order[]): MoneyBreakdown {
  let gross = 0;
  let delivery = 0;
  let discount = 0;
  let net = 0;

  for (const o of list) {
    const orderTotal = Number(o.totalAmount) || 0;
    const orderDelivery = Number(o.deliveryCharge) || 0;
    const orderDiscount = Number(o.discountAmount ?? o.discount ?? 0) || 0;
    gross += orderTotal;
    delivery += orderDelivery;
    discount += orderDiscount;
    net += Math.max(0, orderTotal - orderDelivery);
  }

  return { gross, delivery, discount, net };
}

function isSystemOrPermissionLog(log: ActivityLog): boolean {
  const source = String(log.source || '').toLowerCase();
  if (source === 'muse_integration' || source === 'system') return true;
  const mod = String(log.module || '').toLowerCase();
  const act = String(log.action || '').toLowerCase();
  const det = String(log.details || '').toLowerCase();

  if (
    mod === 'settings' ||
    mod === 'integration' ||
    mod === 'auth' ||
    mod === 'staff'
  ) {
    return true;
  }
  if (
    act.includes('muse') ||
    act.includes('permission') ||
    act.includes('role') ||
    act.includes('alert rule') ||
    act.includes('alert setting') ||
    act.includes('setting') ||
    act.includes('login') ||
    act.includes('logout') ||
    det.includes('muse custom permission')
  ) {
    return true;
  }
  return false;
}

function isOrderWorkLog(log: ActivityLog): boolean {
  if (isSystemOrPermissionLog(log)) return false;
  const mod = String(log.module || '').toLowerCase();
  const act = String(log.action || '').toLowerCase();
  return (
    mod === 'orders' ||
    mod === 'delivery' ||
    mod === 'payments' ||
    Boolean(log.orderId) ||
    act.includes('order') ||
    act.includes('deliver') ||
    act.includes('confirm') ||
    act.includes('payment') ||
    act.includes('cod') ||
    act.includes('parcel') ||
    act.includes('return') ||
    act.includes('cancel')
  );
}

function classifyActivityKind(text: string): PersonalActivityEntry['kind'] {
  const lower = text.toLowerCase();
  if (lower.includes('deliver')) return 'deliver';
  if (lower.includes('confirm')) return 'confirm';
  if (lower.includes('cancel') || lower.includes('reject')) return 'cancel';
  if (lower.includes('return')) return 'return';
  if (lower.includes('payment') || lower.includes('paid') || lower.includes('collect')) return 'payment';
  if (lower.includes('process') || lower.includes('ship') || lower.includes('pack') || lower.includes('transit')) {
    return 'process';
  }
  return 'other';
}

function translateOrderActivityAction(action: string, isBn: boolean): string {
  if (!isBn) return action;
  const lower = String(action || '').trim().toLowerCase();
  if (lower.includes('deliver')) return 'অর্ডার ডেলিভারি সম্পন্ন';
  if (lower.includes('confirm')) return 'অর্ডার নিশ্চিত';
  if (lower.includes('cancel') || lower.includes('reject')) return 'অর্ডার বাতিল';
  if (lower.includes('return')) return 'অর্ডার ফেরত';
  if (lower.includes('payment') || lower.includes('paid') || lower.includes('collect')) return 'পেমেন্ট সংগ্রহ';
  if (lower.includes('ship') || lower.includes('transit')) return 'কুরিয়ারে প্রেরণ';
  if (lower.includes('pack') || lower.includes('process')) return 'অর্ডার প্রক্রিয়াধীন';
  if (lower.includes('assign')) return 'অর্ডার গ্রহণ';
  if (lower.includes('status')) return 'অর্ডার স্ট্যাটাস আপডেট';
  if (lower.includes('create')) return 'নতুন অর্ডার তৈরি';
  return action;
}

const MoneyBreakdownLine: React.FC<{ breakdown: MoneyBreakdown; isBn: boolean }> = ({ breakdown, isBn }) => {
  if (breakdown.gross <= 0) {
    return (
      <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 tabular-nums">
        {isBn ? `নিট ${formatMyTaka(0, true)}` : `Net ${formatMyTaka(0, false)}`}
      </span>
    );
  }

  const parts: string[] = [];
  if (breakdown.delivery > 0) {
    parts.push(`${isBn ? 'ডেলিভারি' : 'Delivery'} ${formatMyTaka(breakdown.delivery, isBn)}`);
  }
  if (breakdown.discount > 0) {
    parts.push(`${isBn ? 'ছাড়' : 'Discount'} ${formatMyTaka(breakdown.discount, isBn)}`);
  }

  if (parts.length === 0) {
    return (
      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
        {isBn ? `নিট ${formatMyTaka(breakdown.net, true)}` : `Net ${formatMyTaka(breakdown.net, false)}`}
      </span>
    );
  }

  return (
    <div className="text-[11px] leading-snug text-slate-500 dark:text-slate-400 tabular-nums break-words">
      <span>{isBn ? 'মোট' : 'Gross'} {formatMyTaka(breakdown.gross, isBn)}</span>
      <span> − {parts.join(' · ')}</span>
      <span> → </span>
      <strong className="font-extrabold text-[#0F766E] dark:text-teal-400">
        {isBn ? 'নিট' : 'Net'} {formatMyTaka(breakdown.net, isBn)}
      </strong>
    </div>
  );
};

export const AdminMyDashboard: React.FC<AdminMyDashboardProps> = ({
  orders,
  staffList,
  currentStaff,
  currentRole,
  activityLogs,
  onUpdateOrderStatus,
  onPrintInvoice,
  onSelectTab,
  onOpenMyPerformanceProfile,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('all');
  const [excludeTestOrders, setExcludeTestOrders] = useState<boolean>(false);
  const [handledTab, setHandledTab] = useState<HandledTab>('delivered');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAllMyQueue, setShowAllMyQueue] = useState<boolean>(false);
  const [showUnassignedQueue, setShowUnassignedQueue] = useState<boolean>(false);
  const [showAllUnassigned, setShowAllUnassigned] = useState<boolean>(false);
  const [showAllRecent, setShowAllRecent] = useState<boolean>(false);
  const [visibleActivityCount, setVisibleActivityCount] = useState<number>(8);

  // Quick Action / Confirm Modal State (preserves exact existing workflow)
  const [selectedOrderForAction, setSelectedOrderForAction] = useState<Order | null>(null);
  const [actionTargetStatus, setActionTargetStatus] = useState<OrderStatus>('Confirmed');
  const [actionCourier, setActionCourier] = useState('Steadfast Courier');
  const [actionTracking, setActionTracking] = useState('');
  const [actionNote, setActionNote] = useState('');
  const [isActionModalOpen, setIsActionModalOpen] = useState(false);
  const [actionSuccessMsg, setActionSuccessMsg] = useState<string | null>(null);

  // 1. Signed-in staff identity (mirrors Team Performance email/id/name attribution — zero data mutation)
  const myIdentity = useMemo(() => {
    const baseStaff = currentStaff
      ? {
          id: currentStaff.id,
          name: currentStaff.name,
          role: currentStaff.role || currentRole,
          email: currentStaff.email || '',
        }
      : {
          id: 'admin-root',
          name: 'Super Admin',
          role: currentRole || 'super_admin',
          email: '',
        };

    const staffIds = new Set<string>();
    const lowerNames = new Set<string>();
    const normEmail = String(baseStaff.email || '').trim().toLowerCase();

    if (baseStaff.id) staffIds.add(baseStaff.id);
    if (baseStaff.name?.trim()) lowerNames.add(baseStaff.name.trim().toLowerCase());

    // Include any duplicate staff records sharing the exact same normalized email (display attribution only)
    if (normEmail && Array.isArray(staffList)) {
      for (const s of staffList) {
        if (!s) continue;
        if (String(s.email || '').trim().toLowerCase() === normEmail) {
          if (s.id) staffIds.add(s.id);
          if (s.name?.trim()) lowerNames.add(s.name.trim().toLowerCase());
        }
      }
    }

    return {
      ...baseStaff,
      normEmail,
      staffIds,
      lowerNames,
    };
  }, [currentStaff, currentRole, staffList]);

  const getRoleLabel = (role: string) => {
    const normalized = String(role || '').toLowerCase();
    if (!isBn) {
      switch (normalized) {
        case 'super_admin':
          return 'Super Admin';
        case 'admin':
          return 'Admin';
        case 'manager':
          return 'Manager';
        case 'moderator':
          return 'Moderator';
        case 'staff':
          return 'Staff';
        case 'accounts':
          return 'Accounts';
        default:
          return normalized.replace(/_/g, ' ');
      }
    }
    switch (normalized) {
      case 'super_admin':
        return 'সুপার অ্যাডমিন';
      case 'admin':
        return 'অ্যাডমিন';
      case 'manager':
        return 'ম্যানেজার';
      case 'moderator':
        return 'মডারেটর';
      case 'staff':
        return 'স্টাফ';
      case 'accounts':
        return 'অ্যাকাউন্টস';
      default:
        return normalized.replace(/_/g, ' ');
    }
  };

  // Consistent terminology across ALL headings, pills, counters & tables:
  // ডেলিভারি (delivered), প্রক্রিয়াধীন (processing), অপেক্ষমাণ (pending), নিশ্চিত (confirmed), ফেরত (returned), বাতিল (cancelled)
  const getCanonicalStatusLabel = (order: Order): string => {
    const bucket = getCanonicalOrderBucket(order);
    if (isBn) {
      switch (bucket) {
        case 'delivered':
          return 'ডেলিভারি';
        case 'processing':
        case 'ready_to_ship':
        case 'in_transit':
          return 'প্রক্রিয়াধীন';
        case 'confirmed':
          return 'নিশ্চিত';
        case 'returned':
        case 'failed_delivery':
          return 'ফেরত';
        case 'cancelled':
          return 'বাতিল';
        case 'pending':
        case 'follow_up':
        case 'hold':
        default:
          return 'অপেক্ষমাণ';
      }
    }
    switch (bucket) {
      case 'delivered':
        return 'Delivered';
      case 'processing':
      case 'ready_to_ship':
      case 'in_transit':
        return 'Processing';
      case 'confirmed':
        return 'Confirmed';
      case 'returned':
      case 'failed_delivery':
        return 'Returned';
      case 'cancelled':
        return 'Cancelled';
      default:
        return 'Pending';
    }
  };

  const getOrderStatusOptionLabel = (status: OrderStatus): string => {
    if (isBn) {
      switch (status) {
        case 'Confirmed':
          return 'নিশ্চিত';
        case 'Processing':
          return 'প্রক্রিয়াধীন';
        case 'Delivered':
          return 'ডেলিভারি';
        case 'Cancelled':
          return 'বাতিল';
        case 'Returned':
          return 'ফেরত';
        default:
          return 'অপেক্ষমাণ';
      }
    }
    return status;
  };

  const todayDhakaKey = useMemo(() => getDhakaDateKey(Date.now()), []);
  const yesterdayDhakaKey = useMemo(() => addDaysToDateKey(todayDhakaKey, -1), [todayDhakaKey]);
  const sevenDaysStartKey = useMemo(() => addDaysToDateKey(todayDhakaKey, -6), [todayDhakaKey]);
  const thirtyDaysStartKey = useMemo(() => addDaysToDateKey(todayDhakaKey, -29), [todayDhakaKey]);

  const activeRangeLabel = useMemo(() => {
    switch (timeRange) {
      case 'today':
        return isBn ? 'আজ' : 'Today';
      case 'yesterday':
        return isBn ? 'গতকাল' : 'Yesterday';
      case '7days':
        return isBn ? 'বিগত ৭ দিন' : 'Last 7 Days';
      case '30days':
        return isBn ? 'বিগত ৩০ দিন' : 'Last 30 Days';
      default:
        return isBn ? 'সর্বমোট' : 'All Time';
    }
  }, [timeRange, isBn]);

  const isTimestampInSelectedRange = (raw?: string | number): boolean => {
    if (timeRange === 'all') return true;
    const ms = parseTimestampMs(raw);
    if (!ms) return false;
    const dayKey = getDhakaDateKey(ms);
    if (timeRange === 'today') return dayKey === todayDhakaKey;
    if (timeRange === 'yesterday') return dayKey === yesterdayDhakaKey;
    if (timeRange === '7days') return dayKey >= sevenDaysStartKey && dayKey <= todayDhakaKey;
    if (timeRange === '30days') return dayKey >= thirtyDaysStartKey && dayKey <= todayDhakaKey;
    return true;
  };

  // Strict per-staff order attribution (same model as Team Performance — NEVER fakes assignment)
  const isOrderMine = (order: Order): boolean => {
    if (
      (order.confirmedByStaffId && myIdentity.staffIds.has(order.confirmedByStaffId)) ||
      (order.handledByStaffId && myIdentity.staffIds.has(order.handledByStaffId)) ||
      (order.createdByStaffId && myIdentity.staffIds.has(order.createdByStaffId))
    ) {
      return true;
    }

    const nameCandidates = [
      order.confirmedByStaffName,
      order.handledByStaffName,
      order.createdByStaffName,
    ]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter((v) => v && !NON_STAFF_ACTORS.has(v));

    for (const candidate of nameCandidates) {
      if (
        myIdentity.lowerNames.has(candidate) ||
        (myIdentity.normEmail && candidate === myIdentity.normEmail)
      ) {
        return true;
      }
    }

    if (Array.isArray(order.timeline) && order.timeline.length > 0) {
      for (const ev of order.timeline) {
        const actor = String(ev?.updatedBy || '').trim().toLowerCase();
        if (!actor || NON_STAFF_ACTORS.has(actor)) continue;
        if (myIdentity.normEmail && actor.includes(myIdentity.normEmail)) return true;
        for (const n of myIdentity.lowerNames) {
          if (n.length >= 2 && (actor === n || actor.includes(n))) {
            return true;
          }
        }
      }
    }

    return false;
  };

  const hasAnyStaffHandler = (order: Order): boolean => {
    if (
      (order.confirmedByStaffId && String(order.confirmedByStaffId).trim()) ||
      (order.handledByStaffId && String(order.handledByStaffId).trim()) ||
      (order.createdByStaffId && String(order.createdByStaffId).trim())
    ) {
      return true;
    }

    const names = [
      order.confirmedByStaffName,
      order.handledByStaffName,
      order.createdByStaffName,
    ]
      .map((v) => String(v || '').trim().toLowerCase())
      .filter((v) => v && !NON_STAFF_ACTORS.has(v));

    if (names.length > 0) return true;

    if (Array.isArray(order.timeline) && order.timeline.length > 0) {
      const hasStaffTimeline = order.timeline.some((ev) => {
        const actor = String(ev?.updatedBy || '').trim().toLowerCase();
        return Boolean(actor && !NON_STAFF_ACTORS.has(actor));
      });
      if (hasStaffTimeline) return true;
    }

    return false;
  };

  // Deduplicate all orders once
  const allUniqueOrders = useMemo(() => deduplicateOrdersById(orders), [orders]);

  // Count test orders across MY orders + unassigned pending queue for the toggle badge
  const detectedTestOrderCount = useMemo(() => {
    return allUniqueOrders.filter((o) => {
      const bucket = getCanonicalOrderBucket(o);
      if (bucket === 'spam') return false;
      const isPending = bucket === 'pending' || bucket === 'follow_up' || bucket === 'hold';
      const relevant = isOrderMine(o) || (isPending && !hasAnyStaffHandler(o));
      return relevant && isTestOrVerificationOrder(o);
    }).length;
  }, [allUniqueOrders, myIdentity]);

  // Base orders after optional test-order filter
  const eligibleOrders = useMemo(() => {
    return allUniqueOrders.filter((o) => {
      if (getCanonicalOrderBucket(o) === 'spam') return false;
      if (excludeTestOrders && isTestOrVerificationOrder(o)) return false;
      return true;
    });
  }, [allUniqueOrders, excludeTestOrders]);

  // All MY orders (before date filter — used for Today's Work overdue calculation)
  const myAllOrders = useMemo(
    () => eligibleOrders.filter((o) => isOrderMine(o)),
    [eligibleOrders, myIdentity]
  );

  // MY Pending Queue (all-time vs selected range)
  const myAllPendingOrders = useMemo(() => {
    return myAllOrders
      .filter((o) => {
        const b = getCanonicalOrderBucket(o);
        return b === 'pending' || b === 'follow_up' || b === 'hold';
      })
      .sort((a, b) => (parseTimestampMs(b.createdAt) ?? 0) - (parseTimestampMs(a.createdAt) ?? 0));
  }, [myAllOrders]);

  const myPendingQueue = useMemo(() => {
    return myAllPendingOrders.filter((o) => isTimestampInSelectedRange(o.createdAt || o.updatedAt));
  }, [myAllPendingOrders, timeRange, todayDhakaKey]);

  // Unassigned Store Queue (secondary, visually distinct — NEVER counted in my KPIs/charts/totals)
  const unassignedStoreQueue = useMemo(() => {
    return eligibleOrders
      .filter((o) => {
        const b = getCanonicalOrderBucket(o);
        const isPending = b === 'pending' || b === 'follow_up' || b === 'hold';
        return isPending && !hasAnyStaffHandler(o);
      })
      .filter((o) => isTimestampInSelectedRange(o.createdAt || o.updatedAt))
      .sort((a, b) => (parseTimestampMs(b.createdAt) ?? 0) - (parseTimestampMs(a.createdAt) ?? 0));
  }, [eligibleOrders, timeRange, todayDhakaKey]);

  // MY Confirmed / Handled Orders (strictly mine, strictly within selected date range)
  const myConfirmedOrders = useMemo(() => {
    return myAllOrders
      .filter((o) => {
        const b = getCanonicalOrderBucket(o);
        return b !== 'pending' && b !== 'follow_up' && b !== 'hold' && b !== 'spam';
      })
      .filter((o) => isTimestampInSelectedRange(o.confirmedAt || o.updatedAt || o.createdAt))
      .sort(
        (a, b) =>
          (parseTimestampMs(b.confirmedAt || b.updatedAt || b.createdAt) ?? 0) -
          (parseTimestampMs(a.confirmedAt || a.updatedAt || a.createdAt) ?? 0)
      );
  }, [myAllOrders, timeRange, todayDhakaKey]);

  const myDeliveredOrders = useMemo(
    () => myConfirmedOrders.filter((o) => getCanonicalOrderBucket(o) === 'delivered'),
    [myConfirmedOrders]
  );

  const myProcessingOrders = useMemo(
    () =>
      myConfirmedOrders.filter((o) => {
        const b = getCanonicalOrderBucket(o);
        return b === 'processing' || b === 'ready_to_ship' || b === 'in_transit';
      }),
    [myConfirmedOrders]
  );

  const myAwaitingDispatchOrders = useMemo(
    () => myConfirmedOrders.filter((o) => getCanonicalOrderBucket(o) === 'confirmed'),
    [myConfirmedOrders]
  );

  const myCancelledOrders = useMemo(
    () => myConfirmedOrders.filter((o) => getCanonicalOrderBucket(o) === 'cancelled'),
    [myConfirmedOrders]
  );

  const myReturnedOrders = useMemo(
    () =>
      myConfirmedOrders.filter((o) => {
        const b = getCanonicalOrderBucket(o);
        return b === 'returned' || b === 'failed_delivery';
      }),
    [myConfirmedOrders]
  );

  // Today's Work Focus (real existing data only — no invented targets)
  const todaysWork = useMemo(() => {
    const myPendingToday = myAllPendingOrders.filter((o) => {
      const ms = parseTimestampMs(o.createdAt || o.updatedAt);
      return ms !== null && getDhakaDateKey(ms) === todayDhakaKey;
    }).length;

    const myOverduePending = myAllPendingOrders.filter((o) => {
      const ms = parseTimestampMs(o.createdAt);
      return ms !== null && getDhakaDateKey(ms) < todayDhakaKey;
    }).length;

    const myCompletedToday = myAllOrders.filter((o) => {
      if (getCanonicalOrderBucket(o) !== 'delivered') return false;
      const ms = parseTimestampMs(o.updatedAt || o.confirmedAt || o.createdAt);
      return ms !== null && getDhakaDateKey(ms) === todayDhakaKey;
    }).length;

    return {
      myPendingToday,
      myCompletedToday,
      myOverduePending,
    };
  }, [myAllPendingOrders, myAllOrders, todayDhakaKey]);

  // Financial Breakdowns (MY orders ONLY — Gross -> Deductions -> Net)
  const deliveredMoney = useMemo(() => computeMoneyBreakdown(myDeliveredOrders), [myDeliveredOrders]);
  const confirmedMoney = useMemo(() => computeMoneyBreakdown(myConfirmedOrders), [myConfirmedOrders]);
  const processingMoney = useMemo(() => computeMoneyBreakdown(myProcessingOrders), [myProcessingOrders]);
  const myQueueMoney = useMemo(() => computeMoneyBreakdown(myPendingQueue), [myPendingQueue]);
  const returnedMoney = useMemo(() => computeMoneyBreakdown(myReturnedOrders), [myReturnedOrders]);
  const cancelledMoney = useMemo(() => computeMoneyBreakdown(myCancelledOrders), [myCancelledOrders]);
  const unassignedQueueMoney = useMemo(() => computeMoneyBreakdown(unassignedStoreQueue), [unassignedStoreQueue]);

  // Combined MY orders in range (MY confirmed + MY assigned pending) for C3 totals
  const myCombinedOrdersInRange = useMemo(
    () => [...myConfirmedOrders, ...myPendingQueue],
    [myConfirmedOrders, myPendingQueue]
  );
  const myCombinedMoney = useMemo(
    () => computeMoneyBreakdown(myCombinedOrdersInRange),
    [myCombinedOrdersInRange]
  );

  // Outcome rates (MY handled orders ONLY)
  const totalHandledCount = myConfirmedOrders.length;
  const deliverySuccessRate = totalHandledCount > 0 ? (myDeliveredOrders.length / totalHandledCount) * 100 : null;
  const processingRate = totalHandledCount > 0 ? (myProcessingOrders.length / totalHandledCount) * 100 : null;
  const returnRate = totalHandledCount > 0 ? (myReturnedOrders.length / totalHandledCount) * 100 : null;
  const cancelRate = totalHandledCount > 0 ? (myCancelledOrders.length / totalHandledCount) * 100 : null;

  // Chart C2 data (MY outcomes only)
  const outcomeDonutSlices = useMemo<MyOutcomeSlice[]>(() => {
    const slices: MyOutcomeSlice[] = [
      {
        id: 'delivered',
        label: isBn ? 'ডেলিভারি' : 'Delivered',
        value: myDeliveredOrders.length,
        color: MY_DASH_PALETTE.delivered,
      },
      {
        id: 'processing',
        label: isBn ? 'প্রক্রিয়াধীন' : 'Processing',
        value: myProcessingOrders.length,
        color: MY_DASH_PALETTE.processing,
      },
      {
        id: 'returned',
        label: isBn ? 'ফেরত' : 'Returned',
        value: myReturnedOrders.length,
        color: MY_DASH_PALETTE.returned,
      },
      {
        id: 'cancelled',
        label: isBn ? 'বাতিল' : 'Cancelled',
        value: myCancelledOrders.length,
        color: MY_DASH_PALETTE.cancelled,
      },
    ];
    if (myAwaitingDispatchOrders.length > 0) {
      slices.splice(1, 0, {
        id: 'confirmed',
        label: isBn ? 'নিশ্চিত' : 'Confirmed',
        value: myAwaitingDispatchOrders.length,
        color: MY_DASH_PALETTE.tealSoft,
      });
    }
    return slices;
  }, [
    myDeliveredOrders.length,
    myProcessingOrders.length,
    myAwaitingDispatchOrders.length,
    myReturnedOrders.length,
    myCancelledOrders.length,
    isBn,
  ]);

  // Chart C3 data (MY stage values only — Marigold accent ONLY on অপেক্ষমাণ)
  const stageBarData = useMemo<MyStageBarDatum[]>(
    () => [
      {
        key: 'delivered',
        label: isBn ? 'ডেলিভারি' : 'Delivered',
        value: deliveredMoney.gross,
        count: myDeliveredOrders.length,
        color: MY_DASH_PALETTE.delivered,
      },
      {
        key: 'processing',
        label: isBn ? 'প্রক্রিয়াধীন' : 'Processing',
        value: processingMoney.gross,
        count: myProcessingOrders.length,
        color: MY_DASH_PALETTE.processing,
      },
      {
        key: 'pending',
        label: isBn ? 'অপেক্ষমাণ' : 'Pending',
        value: myQueueMoney.gross,
        count: myPendingQueue.length,
        color: MY_DASH_PALETTE.marigold,
      },
      {
        key: 'returned',
        label: isBn ? 'ফেরত' : 'Returned',
        value: returnedMoney.gross,
        count: myReturnedOrders.length,
        color: MY_DASH_PALETTE.returned,
      },
      {
        key: 'cancelled',
        label: isBn ? 'বাতিল' : 'Cancelled',
        value: cancelledMoney.gross,
        count: myCancelledOrders.length,
        color: MY_DASH_PALETTE.cancelled,
      },
    ],
    [
      deliveredMoney.gross,
      myDeliveredOrders.length,
      processingMoney.gross,
      myProcessingOrders.length,
      myQueueMoney.gross,
      myPendingQueue.length,
      returnedMoney.gross,
      myReturnedOrders.length,
      cancelledMoney.gross,
      myCancelledOrders.length,
      isBn,
    ]
  );

  // Chart C4 data (MY daily confirmed/delivered orders & delivery revenue)
  const personalTrendData = useMemo<MyDailyTrendPoint[]>(() => {
    const dayMap = new Map<string, { confirmed: number; delivered: number; revenue: number }>();

    for (const o of myConfirmedOrders) {
      const ms = parseTimestampMs(o.confirmedAt || o.updatedAt || o.createdAt);
      if (!ms) continue;
      const key = getDhakaDateKey(ms);
      const cur = dayMap.get(key) || { confirmed: 0, delivered: 0, revenue: 0 };
      cur.confirmed += 1;
      if (getCanonicalOrderBucket(o) === 'delivered') {
        cur.delivered += 1;
        cur.revenue += Number(o.totalAmount) || 0;
      }
      dayMap.set(key, cur);
    }

    const keys: string[] = [];
    if (timeRange === 'today') {
      keys.push(todayDhakaKey);
    } else if (timeRange === 'yesterday') {
      keys.push(yesterdayDhakaKey);
    } else if (timeRange === '7days') {
      for (let i = 6; i >= 0; i--) keys.push(addDaysToDateKey(todayDhakaKey, -i));
    } else if (timeRange === '30days') {
      for (let i = 13; i >= 0; i--) keys.push(addDaysToDateKey(todayDhakaKey, -i));
    } else if (dayMap.size > 0) {
      const sorted = Array.from(dayMap.keys()).sort();
      keys.push(...sorted.slice(-14));
    } else {
      for (let i = 6; i >= 0; i--) keys.push(addDaysToDateKey(todayDhakaKey, -i));
    }

    return keys.map((dateKey) => {
      const val = dayMap.get(dateKey) || { confirmed: 0, delivered: 0, revenue: 0 };
      const fmt = formatDhakaShortDay(dateKey, isBn);
      return {
        dateKey,
        label: fmt.short,
        fullLabel: fmt.full,
        confirmedCount: val.confirmed,
        deliveredCount: val.delivered,
        deliveryRevenue: val.revenue,
      };
    });
  }, [myConfirmedOrders, timeRange, todayDhakaKey, yesterdayDhakaKey, isBn]);

  // MY Personal Order Activity Trail (Fix 3 & Fix 10: dated in Asia/Dhaka, includes MY order work, excludes system/Muse permissions)
  const myOrderActivityEntries = useMemo<PersonalActivityEntry[]>(() => {
    const entries: PersonalActivityEntry[] = [];
    const seenKeys = new Set<string>();

    // 1. Matching order/work entries from activityLogs (strictly my identity, zero Muse/system/permission logs)
    for (const log of activityLogs || []) {
      if (!log || !isOrderWorkLog(log)) continue;

      const logEmail = String(log.staffEmail || '').trim().toLowerCase();
      const logName = String(log.staffName || '').trim().toLowerCase();
      const isMine =
        (myIdentity.normEmail && logEmail === myIdentity.normEmail) ||
        (log.staffId && myIdentity.staffIds.has(log.staffId)) ||
        (logName && myIdentity.lowerNames.has(logName));

      if (!isMine) continue;
      const ms = parseTimestampMs(log.timestamp);
      if (!ms || !isTimestampInSelectedRange(ms)) continue;

      const dedupKey = log.id || `${log.orderId || log.targetId}-${log.action}-${Math.floor(ms / 60000)}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      entries.push({
        id: log.id || dedupKey,
        action: translateOrderActivityAction(log.action, isBn),
        details: String(log.details || '').trim(),
        orderId: log.orderId || (String(log.module || '').toLowerCase() === 'orders' ? log.targetId : undefined),
        timestampMs: ms,
        rawTimestamp: log.timestamp,
        kind: classifyActivityKind(`${log.action} ${log.toStatus || ''}`),
      });
    }

    // 2. Real order timeline events from MY orders (confirmations, processing, deliveries, collections)
    for (const order of myAllOrders) {
      if (Array.isArray(order.timeline) && order.timeline.length > 0) {
        for (let idx = 0; idx < order.timeline.length; idx++) {
          const ev = order.timeline[idx];
          const actor = String(ev?.updatedBy || '').trim().toLowerCase();
          if (actor && NON_STAFF_ACTORS.has(actor)) continue;
          const actorMatchesMe =
            (myIdentity.normEmail && actor.includes(myIdentity.normEmail)) ||
            Array.from(myIdentity.lowerNames).some((n) => n.length >= 2 && (actor === n || actor.includes(n)));

          // Include if timeline explicitly names me, or if the order was confirmed/handled by me and event is a lifecycle update
          if (!actorMatchesMe && !order.confirmedByStaffId && !order.handledByStaffId) continue;

          const ms = parseTimestampMs(ev.timestamp);
          if (!ms || !isTimestampInSelectedRange(ms)) continue;

          const minuteBucket = Math.floor(ms / 60000);
          const dedupKey = `tl-${order.id}-${String(ev.status || '').toLowerCase()}-${minuteBucket}`;
          if (seenKeys.has(dedupKey)) continue;
          seenKeys.add(dedupKey);

          const customerLabel = order.deliveryName || order.customerName || (isBn ? 'গ্রাহক' : 'Customer');
          const statusTitle = translateOrderActivityAction(String(ev.status || 'Order Updated'), isBn);
          const detailParts = [
            `#${order.id}`,
            customerLabel,
            formatMyTaka(order.totalAmount || 0, isBn),
            ev.note ? String(ev.note).trim() : '',
          ].filter(Boolean);

          entries.push({
            id: `${dedupKey}-${idx}`,
            action: statusTitle,
            details: detailParts.join(' · '),
            orderId: order.id,
            timestampMs: ms,
            rawTimestamp: ev.timestamp,
            kind: classifyActivityKind(String(ev.status || '')),
          });
        }
      } else if (order.confirmedAt) {
        const ms = parseTimestampMs(order.confirmedAt);
        if (ms && isTimestampInSelectedRange(ms)) {
          const dedupKey = `conf-${order.id}-${Math.floor(ms / 60000)}`;
          if (!seenKeys.has(dedupKey)) {
            seenKeys.add(dedupKey);
            const customerLabel = order.deliveryName || order.customerName || (isBn ? 'গ্রাহক' : 'Customer');
            entries.push({
              id: dedupKey,
              action: isBn ? 'অর্ডার নিশ্চিত' : 'Order Confirmed',
              details: `#${order.id} · ${customerLabel} · ${formatMyTaka(order.totalAmount || 0, isBn)}`,
              orderId: order.id,
              timestampMs: ms,
              rawTimestamp: order.confirmedAt,
              kind: 'confirm',
            });
          }
        }
      }
    }

    entries.sort((a, b) => b.timestampMs - a.timestampMs);
    return entries;
  }, [activityLogs, myAllOrders, myIdentity, timeRange, todayDhakaKey, isBn]);

  // Filtered Completed Orders Explorer (MY handled orders ONLY)
  const currentDisplayedOrders = useMemo(() => {
    let list: Order[] = [];
    if (handledTab === 'delivered') list = myDeliveredOrders;
    else if (handledTab === 'returned') list = myReturnedOrders;
    else if (handledTab === 'cancelled') list = myCancelledOrders;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (o) =>
        o.id.toLowerCase().includes(q) ||
        (o.customerName && o.customerName.toLowerCase().includes(q)) ||
        (o.deliveryName && o.deliveryName.toLowerCase().includes(q)) ||
        (o.customerMobile && o.customerMobile.includes(q)) ||
        (o.deliveryMobile && o.deliveryMobile.includes(q)) ||
        (o.district && o.district.toLowerCase().includes(q)) ||
        (o.courierName && o.courierName.toLowerCase().includes(q)) ||
        (o.trackingNumber && o.trackingNumber.toLowerCase().includes(q))
    );
  }, [handledTab, myDeliveredOrders, myReturnedOrders, myCancelledOrders, searchQuery]);

  // Quick Action handlers (preserves exact existing Confirm & Claim attribution flow)
  const handleOpenActionModal = (order: Order, defaultTarget: OrderStatus = 'Confirmed') => {
    setSelectedOrderForAction(order);
    setActionTargetStatus(defaultTarget);
    setActionCourier(order.courierName || 'Steadfast Courier');
    setActionTracking(order.trackingNumber || '');
    setActionNote('');
    setIsActionModalOpen(true);
  };

  const handleSaveOrderStatus = () => {
    if (!selectedOrderForAction) return;
    onUpdateOrderStatus(
      selectedOrderForAction.id,
      actionTargetStatus,
      actionCourier,
      actionTracking,
      {
        id: myIdentity.id,
        name: myIdentity.name,
        role: myIdentity.role,
      },
      actionNote
    );

    setIsActionModalOpen(false);
    setActionSuccessMsg(
      isBn
        ? `অর্ডার #${selectedOrderForAction.id} সফলভাবে "${getOrderStatusOptionLabel(actionTargetStatus)}" করা হয়েছে।`
        : `Order #${selectedOrderForAction.id} updated to ${actionTargetStatus}.`
    );
    setTimeout(() => setActionSuccessMsg(null), 3000);
  };

  const generateWhatsAppLink = (mobile?: string, customerName?: string, orderId?: string) => {
    if (!mobile) return '#';
    const cleanNumber = mobile.replace(/[^0-9]/g, '');
    const formattedPhone = cleanNumber.startsWith('880')
      ? cleanNumber
      : cleanNumber.startsWith('0')
      ? '88' + cleanNumber
      : '880' + cleanNumber;
    const msg = encodeURIComponent(
      `Hello ${customerName || 'Customer'}, this is from KENAX regarding your Order #${orderId}.`
    );
    return `https://wa.me/${formattedPhone}?text=${msg}`;
  };

  const scrollToUnassignedQueue = () => {
    setShowUnassignedQueue(true);
    setTimeout(() => {
      document.getElementById('unassigned-store-queue')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleNavigateToLogs = () => {
    if (onSelectTab) {
      onSelectTab('logs');
      return;
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'admin');
      url.searchParams.set('tab', 'logs');
      window.location.href = url.toString();
    } catch {
      // ignore fallback error
    }
  };

  const renderStatusClass = (order: Order): string => {
    const b = getCanonicalOrderBucket(order);
    if (b === 'delivered') {
      return 'bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border border-[#047857]/25';
    }
    if (b === 'returned' || b === 'failed_delivery') {
      return 'bg-[#B45309]/10 text-[#B45309] dark:bg-amber-950/60 dark:text-amber-300 border border-[#B45309]/25';
    }
    if (b === 'cancelled') {
      return 'bg-[#BE123C]/10 text-[#BE123C] dark:bg-rose-950/60 dark:text-rose-300 border border-[#BE123C]/25';
    }
    if (b === 'processing' || b === 'ready_to_ship' || b === 'in_transit' || b === 'confirmed') {
      return 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300 border border-[#0F766E]/25';
    }
    return 'bg-[#F2A007]/15 text-[#9A5B00] dark:bg-amber-950/60 dark:text-[#F2A007] border border-[#F2A007]/35';
  };

  const timeRangeButtons: Array<{ id: TimeRangeFilter; labelEn: string; labelBn: string }> = [
    { id: 'all', labelEn: 'All Time', labelBn: 'সর্বমোট' },
    { id: 'today', labelEn: 'Today', labelBn: 'আজ' },
    { id: 'yesterday', labelEn: 'Yesterday', labelBn: 'গতকাল' },
    { id: '7days', labelEn: '7 Days', labelBn: '৭ দিন' },
    { id: '30days', labelEn: '30 Days', labelBn: '৩০ দিন' },
  ];

  // Outcome rate pills (C1: pills ONLY, greyed when zero/no-data)
  const outcomeRatePills = [
    {
      key: 'delivered',
      label: isBn ? 'ডেলিভারি' : 'Delivered',
      rate: deliverySuccessRate,
      count: myDeliveredOrders.length,
      activeClass: 'bg-[#047857]/10 text-[#047857] dark:bg-emerald-950/60 dark:text-emerald-300 border-[#047857]/25',
      dotColor: MY_DASH_PALETTE.delivered,
    },
    {
      key: 'processing',
      label: isBn ? 'প্রক্রিয়াধীন' : 'Processing',
      rate: processingRate,
      count: myProcessingOrders.length,
      activeClass: 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300 border-[#0F766E]/25',
      dotColor: MY_DASH_PALETTE.processing,
    },
    {
      key: 'returned',
      label: isBn ? 'ফেরত' : 'Returned',
      rate: returnRate,
      count: myReturnedOrders.length,
      activeClass: 'bg-[#B45309]/10 text-[#B45309] dark:bg-amber-950/60 dark:text-amber-300 border-[#B45309]/25',
      dotColor: MY_DASH_PALETTE.returned,
    },
    {
      key: 'cancelled',
      label: isBn ? 'বাতিল' : 'Cancelled',
      rate: cancelRate,
      count: myCancelledOrders.length,
      activeClass: 'bg-[#BE123C]/10 text-[#BE123C] dark:bg-rose-950/60 dark:text-rose-300 border-[#BE123C]/25',
      dotColor: MY_DASH_PALETTE.cancelled,
    },
  ];

  const recentOrdersToDisplay = showAllRecent ? myConfirmedOrders : myConfirmedOrders.slice(0, 6);
  const myQueueToDisplay = showAllMyQueue ? myPendingQueue : myPendingQueue.slice(0, 6);
  const unassignedToDisplay = showAllUnassigned ? unassignedStoreQueue : unassignedStoreQueue.slice(0, 6);
  const activitiesToDisplay = myOrderActivityEntries.slice(0, visibleActivityCount);

  return (
    <div className="space-y-5 min-w-0 max-w-full overflow-x-clip">
      {/* Toast Notification */}
      {actionSuccessMsg && (
        <div className="fixed top-4 right-4 z-50 px-4 py-3 rounded-xl bg-[#0F766E] text-white shadow-lg flex items-center gap-2 text-xs font-bold">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {/* 1. Profile Header & Controls (Zero subtitles, plain role badge only, date pills + test filter) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF9EC] dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-4 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-[#0F766E] text-white flex items-center justify-center font-black text-lg shrink-0">
              {myIdentity.name.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[#0F766E]/10 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/20">
                  {getRoleLabel(myIdentity.role)}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-medium break-all">
                  {myIdentity.email}
                </span>
              </div>
              <h1 className="text-lg sm:text-xl font-black mt-1 text-slate-900 dark:text-white tracking-tight break-words">
                <span>{myIdentity.name}</span>
                <span className="text-slate-400 font-normal mx-2">|</span>
                <span className="text-[#0F766E] dark:text-teal-400">
                  {isBn ? 'আমার ড্যাশবোর্ড' : 'My Dashboard'}
                </span>
              </h1>
            </div>
          </div>

          {/* Right Controls: Date Range Pills + Exclude Test Toggle */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1 bg-white dark:bg-slate-800 border border-[#EAE0C8] dark:border-slate-700 rounded-xl p-1">
              {timeRangeButtons.map((tr) => {
                const isActive = timeRange === tr.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => setTimeRange(tr.id)}
                    className={`px-2.5 sm:px-3 py-1.5 rounded-lg font-bold text-[11px] transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#0F766E] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0F766E] dark:hover:text-teal-300'
                    }`}
                  >
                    {isBn ? tr.labelBn : tr.labelEn}
                  </button>
                );
              })}
            </div>

            {/* Test / Verification Orders Filter Toggle (Fix 6) */}
            <button
              type="button"
              onClick={() => setExcludeTestOrders((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                excludeTestOrders
                  ? 'bg-[#0F766E] text-white border-[#0F766E]'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]/50'
              }`}
            >
              <Filter className="w-3.5 h-3.5 shrink-0" />
              <span>{isBn ? 'টেস্ট অর্ডার বাদ দিন' : 'Exclude Test Orders'}</span>
              {detectedTestOrderCount > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-extrabold tabular-nums ${
                    excludeTestOrders
                      ? 'bg-white/20 text-white'
                      : 'bg-[#FFF9EC] dark:bg-slate-700 text-[#B45309] dark:text-amber-300'
                  }`}
                >
                  {formatMyNumber(detectedTestOrderCount, isBn)}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Today's Work Focus Strip (visible when 'আজ' / Today is selected — real existing data only) */}
        {timeRange === 'today' && (
          <div className="pt-3 border-t border-[#EAE0C8] dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                {isBn ? 'আজ আমার অপেক্ষমাণ' : 'My Pending Today'}
              </span>
              <span className="text-base font-black tabular-nums text-[#9A5B00] dark:text-[#F2A007]">
                {formatMyNumber(todaysWork.myPendingToday, isBn)}
              </span>
            </div>

            <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                {isBn ? 'আজ সম্পন্ন (ডেলিভারি)' : 'Completed Today'}
              </span>
              <span className="text-base font-black tabular-nums text-[#047857] dark:text-emerald-400">
                {formatMyNumber(todaysWork.myCompletedToday, isBn)}
              </span>
            </div>

            <div className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-800/80 border border-[#EAE0C8] dark:border-slate-700 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                {todaysWork.myOverduePending > 0 && (
                  <AlertCircle className="w-3.5 h-3.5 text-[#BE123C] shrink-0" />
                )}
                <span>{isBn ? 'বকেয়া অপেক্ষমাণ' : 'Overdue Assigned'}</span>
              </span>
              <span
                className={`text-base font-black tabular-nums ${
                  todaysWork.myOverduePending > 0
                    ? 'text-[#BE123C] dark:text-rose-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {formatMyNumber(todaysWork.myOverduePending, isBn)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* 1.5. My Attendance, Leave Request & Performance Profile Link (§6, §8.1 খ, §9.2, §9.7) */}
      <MyAttendanceAndLeaveCard
        currentStaff={currentStaff}
        currentRole={currentRole}
        staffList={staffList}
        orders={orders}
        activityLogs={activityLogs}
        isBn={isBn}
        onOpenMyPerformanceProfile={
          onOpenMyPerformanceProfile ||
          (() => {
            if (onSelectTab) onSelectTab('performance');
          })
        }
      />

      {/* 2. 4 KPI Cards (MY figures ONLY, zero subtitles, Gross -> Deductions -> Net breakdown, zero filler footers) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 min-w-0">
        {/* KPI 1: My Delivered Revenue */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              {isBn ? 'ডেলিভারি রাজস্ব' : 'Delivered Revenue'}
            </span>
            <CheckCircle2 className="w-4 h-4 text-[#047857] dark:text-emerald-400 shrink-0" />
          </div>
          <div className="space-y-1.5">
            <div
              className={`text-2xl font-black tracking-tight tabular-nums ${
                deliveredMoney.net > 0
                  ? 'text-[#047857] dark:text-emerald-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {formatMyTaka(deliveredMoney.net, isBn)}
            </div>
            <MoneyBreakdownLine breakdown={deliveredMoney} isBn={isBn} />
            <div className="pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              {formatMyNumber(myDeliveredOrders.length, isBn)}{' '}
              {isBn ? 'টি ডেলিভারি অর্ডার' : myDeliveredOrders.length === 1 ? 'delivered order' : 'delivered orders'}
            </div>
          </div>
        </div>

        {/* KPI 2: My Confirmed Orders Total (NO "নির্ধারিত হিসাব" filler footer!) */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              {isBn ? 'মোট নিশ্চিত' : 'Total Confirmed'}
            </span>
            <BadgeCheck className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          </div>
          <div className="space-y-1.5">
            <div className="text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
              {formatMyTaka(confirmedMoney.gross, isBn)}
            </div>
            <MoneyBreakdownLine breakdown={confirmedMoney} isBn={isBn} />
            <div className="pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
              {formatMyNumber(myConfirmedOrders.length, isBn)}{' '}
              {isBn ? 'টি নিশ্চিত অর্ডার' : myConfirmedOrders.length === 1 ? 'confirmed order' : 'confirmed orders'}
            </div>
          </div>
        </div>

        {/* KPI 3: My Processing & Shipping */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              {isBn ? 'প্রক্রিয়াধীন ও শিপিং' : 'Processing & Shipping'}
            </span>
            <Truck className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
          </div>
          <div className="space-y-1.5">
            <div className="text-2xl font-black text-[#0F766E] dark:text-teal-400 tracking-tight tabular-nums">
              {formatMyNumber(myProcessingOrders.length, isBn)}{' '}
              <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                {isBn ? 'টি অর্ডার' : myProcessingOrders.length === 1 ? 'order' : 'orders'}
              </span>
            </div>
            <MoneyBreakdownLine breakdown={processingMoney} isBn={isBn} />
            <div className="pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {activeRangeLabel}
            </div>
          </div>
        </div>

        {/* KPI 4: MY Assigned Pending Queue (Marigold subtle highlight — MY queue ONLY!) */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#F2A007]/50 dark:border-[#F2A007]/40 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
              {isBn ? 'আমার অপেক্ষমাণ কিউ' : 'My Pending Queue'}
            </span>
            <Clock className="w-4 h-4 text-[#F2A007] shrink-0" />
          </div>
          <div className="space-y-1.5">
            <div className="text-2xl font-black text-slate-900 dark:text-white tracking-tight tabular-nums">
              {formatMyNumber(myPendingQueue.length, isBn)}{' '}
              <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                {isBn ? 'টি অপেক্ষমাণ' : 'pending'}
              </span>
            </div>
            <MoneyBreakdownLine breakdown={myQueueMoney} isBn={isBn} />
            <div className="pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
              <a
                href="#my-pending-queue"
                className="font-bold text-[#0F766E] dark:text-teal-400 hover:underline"
              >
                {isBn ? 'আমার কিউ দেখুন ↓' : 'View my queue ↓'}
              </a>
              {unassignedStoreQueue.length > 0 && (
                <button
                  type="button"
                  onClick={scrollToUnassignedQueue}
                  className="font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0F766E] cursor-pointer tabular-nums"
                >
                  {isBn
                    ? `অনির্ধারিত: ${formatMyNumber(unassignedStoreQueue.length, true)}`
                    : `Unassigned: ${unassignedStoreQueue.length}`}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Outcome Percentages Strip (C1: Stacked progress bar DELETED — clean pills ONLY, greyed at zero) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 min-w-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <TrendingUp className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {isBn ? 'অর্ডার পরিচালনা ও গ্রাহকের ডেলিভারি' : 'Order Handling & Customer Delivery'}
            </h2>
            <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500">
              · {activeRangeLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {outcomeRatePills.map((pill) => {
              const hasVal = pill.rate !== null && pill.count > 0;
              const formattedRate =
                pill.rate !== null
                  ? `${isBn ? toBnDigits(pill.rate.toFixed(1)) : pill.rate.toFixed(1)}%`
                  : '—';

              return (
                <div
                  key={pill.key}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs tabular-nums ${
                    hasVal
                      ? pill.activeClass
                      : 'bg-slate-50 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: hasVal ? pill.dotColor : '#94A3B8' }}
                  />
                  <span className="font-bold">{pill.label}:</span>
                  <span className="font-black">{formattedRate}</span>
                  <span className="text-[11px] opacity-75">({formatMyNumber(pill.count, isBn)})</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 4. Personal Charts (C2 Donut + C3 Stage Value Bar Chart + C4 Personal Daily Trend — NO C5 second donut) */}
      <div className="space-y-4 min-w-0">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          <MyOutcomeDonutChart
            title={isBn ? 'ব্যক্তিগত অর্ডার ফলাফল বিভাজন' : 'My Order Outcome Distribution'}
            rangeLabel={activeRangeLabel}
            centerLabel={isBn ? 'পরিচালিত' : 'Handled'}
            slices={outcomeDonutSlices}
            totalHandled={totalHandledCount}
            isBn={isBn}
            emptyHeadline={isBn ? 'এখনো কোনো পরিচালিত অর্ডার নেই' : 'No handled orders yet'}
            emptyNextStep={
              isBn
                ? 'অনির্ধারিত কিউ থেকে একটি অর্ডার গ্রহণ করুন।'
                : 'Claim an order from the unassigned queue below.'
            }
            onSelectSlice={(id) => {
              if (id === 'delivered' || id === 'returned' || id === 'cancelled') {
                setHandledTab(id);
              }
            }}
            onJumpToUnassigned={scrollToUnassignedQueue}
            hasUnassignedOrders={unassignedStoreQueue.length > 0}
          />

          <MyStageValueBarChart
            title={isBn ? 'অবস্থা অনুযায়ী অর্ডার মূল্য (৳)' : 'Order Value by Stage (৳)'}
            rangeLabel={activeRangeLabel}
            data={stageBarData}
            grossTotal={myCombinedMoney.gross}
            netTotal={myCombinedMoney.net}
            isBn={isBn}
            emptyNextStep={
              isBn
                ? 'এই সময়কালে আপনার কোনো অর্ডার নেই — অনির্ধারিত কিউ থেকে অর্ডার গ্রহণ করলে এখানে মূল্য দেখা যাবে।'
                : 'No personal orders in this period yet — claim an order to see stage values.'
            }
          />
        </div>

        <MyPersonalTrendChart
          title={isBn ? 'আমার দৈনিক অর্ডার ও ডেলিভারি আয়' : 'My Daily Orders & Delivery Revenue'}
          rangeLabel={activeRangeLabel}
          data={personalTrendData}
          isBn={isBn}
          emptyHeadline={isBn ? 'এই সময়কালে কোনো অর্ডার ট্রেন্ড নেই' : 'No trend data in this period'}
          emptyNextStep={
            isBn
              ? 'অর্ডার নিশ্চিত ও ডেলিভারি করলে দৈনিক অগ্রগতি এখানে দেখা যাবে।'
              : 'Confirm and deliver orders to populate your daily trend.'
          }
        />
      </div>

      {/* 5. My Recent Orders List (B — MY most recently handled orders, newest first) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 overflow-hidden min-w-0">
        <div className="px-4 sm:px-5 py-4 border-b border-[#EAE0C8]/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <History className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {isBn ? 'আমার সাম্প্রতিক অর্ডার' : 'My Recent Orders'}
            </h3>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
              ({formatMyNumber(myConfirmedOrders.length, isBn)}) · {activeRangeLabel}
            </span>
          </div>

          {myConfirmedOrders.length > 6 && (
            <button
              type="button"
              onClick={() => setShowAllRecent((prev) => !prev)}
              className="text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
            >
              {showAllRecent
                ? isBn
                  ? 'কম দেখুন'
                  : 'Show less'
                : isBn
                ? `সব ${formatMyNumber(myConfirmedOrders.length, true)}টি দেখুন`
                : `Show all (${myConfirmedOrders.length})`}
            </button>
          )}
        </div>

        {recentOrdersToDisplay.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {isBn
                ? 'এই সময়কালে আপনার কোনো সাম্প্রতিক পরিচালিত অর্ডার নেই।'
                : 'No recently handled orders in this date range.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isBn
                ? 'অনির্ধারিত কিউ থেকে একটি অর্ডার নিশ্চিত ও গ্রহণ করলে তা এখানে দেখা যাবে।'
                : 'Confirm and claim an order from the unassigned queue to see it here.'}
            </p>
            {unassignedStoreQueue.length > 0 && (
              <button
                type="button"
                onClick={scrollToUnassignedQueue}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
              >
                <span>{isBn ? 'অনির্ধারিত কিউ দেখুন ↓' : 'Go to unassigned queue ↓'}</span>
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
            {recentOrdersToDisplay.map((order) => {
              const isTest = isTestOrVerificationOrder(order);
              const rawPhone = order.deliveryMobile || order.customerMobile;
              const orderNet = Math.max(0, (Number(order.totalAmount) || 0) - (Number(order.deliveryCharge) || 0));
              const hasDelivery = (Number(order.deliveryCharge) || 0) > 0;
              const bucket = getCanonicalOrderBucket(order);

              return (
                <div
                  key={order.id}
                  className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ClickableOrderId
                        orderId={order.id}
                        className="font-mono font-bold text-xs text-slate-900 dark:text-white hover:text-[#0F766E] dark:hover:text-teal-400 cursor-pointer"
                      />
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${renderStatusClass(order)}`}>
                        {getCanonicalStatusLabel(order)}
                      </span>
                      {isTest && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] border border-[#F2A007]/40">
                          {isBn ? 'টেস্ট' : 'TEST'}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                      <span className="font-bold text-slate-800 dark:text-slate-100 break-words">
                        {order.deliveryName || order.customerName || (isBn ? 'গ্রাহক' : 'Customer')}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {maskPhoneNumber(rawPhone, isBn)}
                      </span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                        {formatDhakaDateTime(order.confirmedAt || order.updatedAt || order.createdAt, isBn)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3 shrink-0">
                    <div className="text-left sm:text-right tabular-nums">
                      <div className="text-sm font-black text-slate-900 dark:text-white">
                        {formatMyTaka(order.totalAmount || 0, isBn)}
                      </div>
                      {hasDelivery && (
                        <div className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                          {isBn ? `নিট ${formatMyTaka(orderNet, true)}` : `Net ${formatMyTaka(orderNet, false)}`}
                        </div>
                      )}
                    </div>

                    {bucket === 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => handleOpenActionModal(order, 'Processing')}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-[11px] font-bold cursor-pointer"
                      >
                        {isBn ? 'প্রক্রিয়াধীন করুন' : 'To Processing'}
                      </button>
                    )}
                    {(bucket === 'processing' || bucket === 'ready_to_ship' || bucket === 'in_transit') && (
                      <button
                        type="button"
                        onClick={() => handleOpenActionModal(order, 'Delivered')}
                        className="px-2.5 py-1.5 rounded-lg bg-[#047857] hover:bg-[#065F46] text-white text-[11px] font-bold cursor-pointer"
                      >
                        {isBn ? 'ডেলিভারি করুন' : 'Mark Delivered'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. Completed Orders Explorer (MY delivered / returned / cancelled orders ONLY — zero subtitles, consistent terms) */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 overflow-hidden min-w-0">
        <div className="p-4 sm:p-5 border-b border-[#EAE0C8]/80 dark:border-slate-800 bg-[#FFF9EC]/60 dark:bg-slate-800/60 space-y-3.5">
          <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'সম্পাদিত অর্ডারসমূহ' : 'Completed Orders'}
              </h3>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                · {activeRangeLabel}
              </span>
            </div>

            <div className="relative w-full md:w-72 shrink-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isBn ? 'অর্ডার আইডি, গ্রাহক বা জেলা খুঁজুন...' : 'Search order ID, customer, district...'}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>
          </div>

          {/* 3 Outcome Tabs (consistent terms: ডেলিভারি / ফেরত / বাতিল — count only, no repeated %) */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 text-xs">
            <button
              type="button"
              onClick={() => setHandledTab('delivered')}
              className={`px-3.5 py-2 rounded-xl font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                handledTab === 'delivered'
                  ? 'bg-[#0F766E] text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]/50'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{isBn ? 'ডেলিভারি' : 'Delivered'}</span>
              <span className="tabular-nums opacity-85">({formatMyNumber(myDeliveredOrders.length, isBn)})</span>
            </button>

            <button
              type="button"
              onClick={() => setHandledTab('returned')}
              className={`px-3.5 py-2 rounded-xl font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                handledTab === 'returned'
                  ? 'bg-[#B45309] text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#B45309]/50'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isBn ? 'ফেরত' : 'Returned'}</span>
              <span className="tabular-nums opacity-85">({formatMyNumber(myReturnedOrders.length, isBn)})</span>
            </button>

            <button
              type="button"
              onClick={() => setHandledTab('cancelled')}
              className={`px-3.5 py-2 rounded-xl font-bold transition-colors cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                handledTab === 'cancelled'
                  ? 'bg-[#BE123C] text-white'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#BE123C]/50'
              }`}
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>{isBn ? 'বাতিল' : 'Cancelled'}</span>
              <span className="tabular-nums opacity-85">({formatMyNumber(myCancelledOrders.length, isBn)})</span>
            </button>
          </div>
        </div>

        {currentDisplayedOrders.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Package className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {isBn
                ? `এই সময়কালে কোনো ${handledTab === 'delivered' ? 'ডেলিভারি' : handledTab === 'returned' ? 'ফেরত' : 'বাতিল'} অর্ডার নেই।`
                : `No ${handledTab} orders in this period.`}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {handledTab === 'delivered'
                ? isBn
                  ? 'অনির্ধারিত কিউ থেকে অর্ডার গ্রহণ ও ডেলিভারি সম্পন্ন করলে এখানে তালিকাভুক্ত হবে।'
                  : 'Claim and complete deliveries from the queue to see them here.'
                : isBn
                ? 'অন্য সময়কাল নির্বাচন করে বা সার্চ মুছে পুনরায় দেখুন।'
                : 'Try switching the date range or clearing your search filter.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[780px] border-collapse">
                <thead className="bg-[#FFF9EC] dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold border-b border-[#EAE0C8] dark:border-slate-700 text-[11px]">
                  <tr>
                    <th className="py-2.5 px-4">{isBn ? 'অর্ডার আইডি ও তারিখ' : 'Order ID & Date'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'গ্রাহক' : 'Customer'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'পণ্য ও গন্তব্য' : 'Items & Destination'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'মূল্য' : 'Amount'}</th>
                    <th className="py-2.5 px-4">{isBn ? 'স্ট্যাটাস ও কুরিয়ার' : 'Status & Courier'}</th>
                    <th className="py-2.5 px-4 text-right">{isBn ? 'পদক্ষেপ' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EAE0C8]/70 dark:divide-slate-800 font-medium text-slate-800 dark:text-slate-200">
                  {currentDisplayedOrders.map((order) => {
                    const isTest = isTestOrVerificationOrder(order);
                    const rawPhone = order.deliveryMobile || order.customerMobile;
                    const orderNet = Math.max(0, (Number(order.totalAmount) || 0) - (Number(order.deliveryCharge) || 0));
                    const hasDelivery = (Number(order.deliveryCharge) || 0) > 0;

                    return (
                      <tr key={order.id} className="hover:bg-[#FFF9EC]/50 dark:hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4 align-top">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ClickableOrderId
                              orderId={order.id}
                              className="font-mono font-bold text-slate-900 dark:text-white hover:text-[#0F766E] dark:hover:text-teal-400 text-xs cursor-pointer"
                            />
                            {isTest && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] border border-[#F2A007]/40">
                                {isBn ? 'টেস্ট' : 'TEST'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums flex items-center gap-1">
                            <Calendar className="w-3 h-3 shrink-0" />
                            <span>{formatDhakaDateTime(order.confirmedAt || order.updatedAt || order.createdAt, isBn)}</span>
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top">
                          <div className="font-bold text-slate-900 dark:text-white break-words">
                            {order.deliveryName || order.customerName || (isBn ? 'গ্রাহক' : 'Customer')}
                          </div>
                          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 mt-1 font-mono text-[11px]">
                            <span>{maskPhoneNumber(rawPhone, isBn)}</span>
                            {rawPhone && (
                              <>
                                <a
                                  href={`tel:${rawPhone}`}
                                  className="text-slate-400 hover:text-[#0F766E] p-0.5"
                                  title={isBn ? 'কল করুন' : 'Call'}
                                >
                                  <Phone className="w-3 h-3" />
                                </a>
                                <a
                                  href={generateWhatsAppLink(rawPhone, order.deliveryName || order.customerName, order.id)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-slate-400 hover:text-[#047857] p-0.5"
                                  title={isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}
                                >
                                  <MessageSquare className="w-3 h-3" />
                                </a>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top">
                          <div className="text-slate-900 dark:text-white font-bold tabular-nums">
                            {formatMyNumber(order.items?.length || 1, isBn)} {isBn ? 'টি পণ্য' : 'item(s)'}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 break-words max-w-[210px]">
                            {order.items?.map((it) => it.productName || it.name).join(', ')}
                          </div>
                          <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                            <MapPin className="w-3 h-3 shrink-0" />
                            <span>{order.district || order.division || (isBn ? 'বাংলাদেশ' : 'Bangladesh')}</span>
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top tabular-nums">
                          <div className="font-black text-slate-900 dark:text-white text-sm">
                            {formatMyTaka(order.totalAmount || 0, isBn)}
                          </div>
                          {hasDelivery && (
                            <div className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                              {isBn ? `নিট ${formatMyTaka(orderNet, true)}` : `Net ${formatMyTaka(orderNet, false)}`}
                            </div>
                          )}
                          <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                            {order.paymentMethod || (isBn ? 'ক্যাশ অন ডেলিভারি' : 'COD')}
                          </div>
                        </td>

                        <td className="py-3 px-4 align-top">
                          <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${renderStatusClass(order)}`}>
                            {getCanonicalStatusLabel(order)}
                          </span>
                          {order.courierName && (
                            <div className="text-[10px] text-slate-600 dark:text-slate-300 font-semibold mt-1">
                              {order.courierName}
                            </div>
                          )}
                          {order.trackingNumber && (
                            <div className="text-[10px] text-[#0F766E] dark:text-teal-400 font-mono font-bold mt-0.5">
                              {order.trackingNumber}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 align-top text-right">
                          {onPrintInvoice && (
                            <button
                              type="button"
                              onClick={() => onPrintInvoice(order)}
                              className="p-1.5 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 cursor-pointer"
                              title={isBn ? 'চালান প্রিন্ট' : 'Print Invoice'}
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#EAE0C8]/70 dark:divide-slate-800">
              {currentDisplayedOrders.map((order) => {
                const isTest = isTestOrVerificationOrder(order);
                const rawPhone = order.deliveryMobile || order.customerMobile;
                const orderNet = Math.max(0, (Number(order.totalAmount) || 0) - (Number(order.deliveryCharge) || 0));
                const hasDelivery = (Number(order.deliveryCharge) || 0) > 0;

                return (
                  <div key={order.id} className="p-4 space-y-2.5 bg-white dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ClickableOrderId
                          orderId={order.id}
                          className="font-mono font-bold text-slate-900 dark:text-white text-xs cursor-pointer"
                        />
                        {isTest && (
                          <span className="px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] border border-[#F2A007]/40">
                            {isBn ? 'টেস্ট' : 'TEST'}
                          </span>
                        )}
                      </div>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${renderStatusClass(order)}`}>
                        {getCanonicalStatusLabel(order)}
                      </span>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatDhakaDateTime(order.confirmedAt || order.updatedAt || order.createdAt, isBn)}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white break-words">
                          {order.deliveryName || order.customerName || (isBn ? 'গ্রাহক' : 'Customer')}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {maskPhoneNumber(rawPhone, isBn)} · {order.district || order.division || (isBn ? 'বাংলাদেশ' : 'Bangladesh')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {rawPhone && (
                          <>
                            <a
                              href={`tel:${rawPhone}`}
                              className="p-2 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-400"
                              title={isBn ? 'কল করুন' : 'Call'}
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                            <a
                              href={generateWhatsAppLink(rawPhone, order.deliveryName || order.customerName, order.id)}
                              target="_blank"
                              rel="noreferrer"
                              className="p-2 rounded-lg bg-[#FFF9EC] dark:bg-slate-800 text-[#047857] dark:text-emerald-400"
                              title={isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </a>
                          </>
                        )}
                        {onPrintInvoice && (
                          <button
                            type="button"
                            onClick={() => onPrintInvoice(order)}
                            className="p-2 rounded-lg border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            title={isBn ? 'চালান' : 'Invoice'}
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-2 border-t border-[#EAE0C8]/70 dark:border-slate-800 tabular-nums">
                      <div>
                        <span className="font-black text-slate-900 dark:text-white">
                          {formatMyTaka(order.totalAmount || 0, isBn)}
                        </span>
                        {hasDelivery && (
                          <span className="ml-2 text-[11px] font-semibold text-[#0F766E] dark:text-teal-400">
                            ({isBn ? `নিট ${formatMyTaka(orderNet, true)}` : `Net ${formatMyTaka(orderNet, false)}`})
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatMyNumber(order.items?.length || 1, isBn)} {isBn ? 'টি পণ্য' : 'item(s)'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* 7. Split Pending Queue: Group 1 "আমার কিউ" (FIRST & Prominent) + Group 2 "অনির্ধারিত — স্টোর কিউ" (Secondary & Collapsible) */}
      <div id="my-pending-queue" className="space-y-4 min-w-0">
        {/* Group 1: MY Queue (orders assigned to / handled by signed-in user) */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#F2A007]/50 dark:border-[#F2A007]/40 space-y-4 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#EAE0C8]/80 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 text-[#F2A007] shrink-0" />
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {isBn ? 'আমার কিউ' : 'My Queue'}
              </h3>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] tabular-nums">
                {formatMyNumber(myPendingQueue.length, isBn)} {isBn ? 'টি অপেক্ষমাণ' : 'pending'}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                · {activeRangeLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {myPendingQueue.length > 0 && <MoneyBreakdownLine breakdown={myQueueMoney} isBn={isBn} />}
              {myPendingQueue.length > 6 && (
                <button
                  type="button"
                  onClick={() => setShowAllMyQueue((prev) => !prev)}
                  className="text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                >
                  {showAllMyQueue
                    ? isBn
                      ? 'প্রথম ৬টি দেখুন'
                      : 'Show top 6'
                    : isBn
                    ? `সব ${formatMyNumber(myPendingQueue.length, true)}টি দেখুন`
                    : `Show all (${myPendingQueue.length})`}
                </button>
              )}
            </div>
          </div>

          {myQueueToDisplay.length === 0 ? (
            <div className="py-6 px-4 text-center rounded-xl bg-[#FFF9EC]/75 dark:bg-slate-800/50 border border-dashed border-[#EAE0C8] dark:border-slate-700 space-y-1.5">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {isBn
                  ? 'আপনার কিউতে কোনো অপেক্ষমাণ অর্ডার নেই।'
                  : 'No pending orders assigned to you right now.'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {unassignedStoreQueue.length > 0
                  ? isBn
                    ? `নিচের "অনির্ধারিত — স্টোর কিউ" থেকে ${formatMyNumber(unassignedStoreQueue.length, true)}টি অর্ডারের যেকোনোটি গ্রহণ করতে পারেন।`
                    : `You can claim from ${unassignedStoreQueue.length} unassigned store order(s) below.`
                  : isBn
                  ? 'নতুন অর্ডার এলে তা এখানে বা অনির্ধারিত কিউতে দেখা যাবে।'
                  : 'New orders will appear here or in the unassigned queue.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {myQueueToDisplay.map((ord) => {
                const custPhone = ord.deliveryMobile || ord.customerMobile;
                const isTest = isTestOrVerificationOrder(ord);
                const orderNet = Math.max(0, (Number(ord.totalAmount) || 0) - (Number(ord.deliveryCharge) || 0));
                const hasDelivery = (Number(ord.deliveryCharge) || 0) > 0;

                return (
                  <div
                    key={ord.id}
                    className="p-4 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-[#FFF9EC]/50 dark:bg-slate-800/60 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <ClickableOrderId
                            orderId={ord.id}
                            className="font-mono font-bold text-slate-900 dark:text-white hover:text-[#0F766E] text-xs cursor-pointer"
                          />
                          {isTest && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] border border-[#F2A007]/40">
                              {isBn ? 'টেস্ট' : 'TEST'}
                            </span>
                          )}
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${renderStatusClass(ord)}`}>
                          {getCanonicalStatusLabel(ord)}
                        </span>
                      </div>

                      <div>
                        <div className="font-bold text-slate-900 dark:text-white text-xs break-words">
                          {ord.deliveryName || ord.customerName || (isBn ? 'গ্রাহক' : 'Customer')}
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono mt-0.5 flex items-center gap-2">
                          <span>{maskPhoneNumber(custPhone, isBn)}</span>
                          {custPhone && (
                            <div className="flex items-center gap-1">
                              <a
                                href={`tel:${custPhone}`}
                                className="text-slate-400 hover:text-[#0F766E] p-0.5"
                                title={isBn ? 'কল করুন' : 'Call'}
                              >
                                <Phone className="w-3 h-3" />
                              </a>
                              <a
                                href={generateWhatsAppLink(custPhone, ord.customerName || ord.deliveryName, ord.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-slate-400 hover:text-[#047857] p-0.5"
                                title={isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}
                              >
                                <MessageSquare className="w-3 h-3" />
                              </a>
                            </div>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          {ord.district || ord.division || (isBn ? 'বাংলাদেশ' : 'Bangladesh')} ·{' '}
                          {formatMyNumber(ord.items?.length || 1, isBn)} {isBn ? 'টি পণ্য' : 'item(s)'} ·{' '}
                          {formatDhakaDateTime(ord.createdAt, isBn)}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2.5 border-t border-[#EAE0C8]/80 dark:border-slate-700 flex items-center justify-between gap-2">
                      <div className="tabular-nums">
                        <span className="font-black text-slate-900 dark:text-white text-xs block">
                          {formatMyTaka(ord.totalAmount || 0, isBn)}
                        </span>
                        {hasDelivery && (
                          <span className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                            {isBn ? `নিট ${formatMyTaka(orderNet, true)}` : `Net ${formatMyTaka(orderNet, false)}`}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenActionModal(ord, 'Confirmed')}
                        className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <BadgeCheck className="w-3.5 h-3.5" />
                        <span>{isBn ? 'নিশ্চিত ও গ্রহণ' : 'Confirm & Claim'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Group 2: Unassigned — Store Queue (Visually secondary & collapsible; NEVER counted in MY KPIs/totals) */}
        <div
          id="unassigned-store-queue"
          className="rounded-2xl bg-[#FFF9EC]/65 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-800 overflow-hidden min-w-0"
        >
          <button
            type="button"
            onClick={() => setShowUnassignedQueue((prev) => !prev)}
            className="w-full px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-[#FFF9EC] dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="text-sm font-extrabold text-slate-700 dark:text-slate-200">
                {isBn ? 'অনির্ধারিত — স্টোর কিউ' : 'Unassigned — Store Queue'}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-[#EAE0C8] dark:border-slate-700 tabular-nums">
                {formatMyNumber(unassignedStoreQueue.length, isBn)} {isBn ? 'টি অপেক্ষমাণ' : 'unassigned'}
              </span>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                · {activeRangeLabel}
              </span>
            </div>

            <div className="flex items-center gap-2 text-xs font-bold text-[#0F766E] dark:text-teal-400 shrink-0">
              <span>
                {showUnassignedQueue
                  ? isBn
                    ? 'লুকান'
                    : 'Hide'
                  : isBn
                  ? 'গ্রহণ করতে দেখুন'
                  : 'Expand to claim'}
              </span>
              {showUnassignedQueue ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </div>
          </button>

          {showUnassignedQueue && (
            <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-[#EAE0C8]/80 dark:border-slate-800 space-y-3.5">
              {unassignedStoreQueue.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <MoneyBreakdownLine breakdown={unassignedQueueMoney} isBn={isBn} />
                  {unassignedStoreQueue.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllUnassigned((prev) => !prev)}
                      className="font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      {showAllUnassigned
                        ? isBn
                          ? 'প্রথম ৬টি দেখুন'
                          : 'Show top 6'
                        : isBn
                        ? `সব ${formatMyNumber(unassignedStoreQueue.length, true)}টি দেখুন`
                        : `Show all (${unassignedStoreQueue.length})`}
                    </button>
                  )}
                </div>
              )}

              {unassignedToDisplay.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {isBn
                    ? 'এই সময়কালে কোনো অনির্ধারিত অপেক্ষমাণ অর্ডার নেই।'
                    : 'No unassigned pending orders in this period.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {unassignedToDisplay.map((ord) => {
                    const custPhone = ord.deliveryMobile || ord.customerMobile;
                    const isTest = isTestOrVerificationOrder(ord);
                    const orderNet = Math.max(0, (Number(ord.totalAmount) || 0) - (Number(ord.deliveryCharge) || 0));
                    const hasDelivery = (Number(ord.deliveryCharge) || 0) > 0;

                    return (
                      <div
                        key={ord.id}
                        className="p-4 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <ClickableOrderId
                                orderId={ord.id}
                                className="font-mono font-bold text-slate-900 dark:text-white hover:text-[#0F766E] text-xs cursor-pointer"
                              />
                              {isTest && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-extrabold bg-[#F2A007]/15 text-[#9A5B00] dark:text-[#F2A007] border border-[#F2A007]/40">
                                  {isBn ? 'টেস্ট' : 'TEST'}
                                </span>
                              )}
                            </div>
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {isBn ? 'অনির্ধারিত' : 'Unassigned'}
                            </span>
                          </div>

                          <div>
                            <div className="font-bold text-slate-900 dark:text-white text-xs break-words">
                              {ord.deliveryName || ord.customerName || (isBn ? 'গ্রাহক' : 'Customer')}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono mt-0.5 flex items-center gap-2">
                              <span>{maskPhoneNumber(custPhone, isBn)}</span>
                              {custPhone && (
                                <div className="flex items-center gap-1">
                                  <a
                                    href={`tel:${custPhone}`}
                                    className="text-slate-400 hover:text-[#0F766E] p-0.5"
                                    title={isBn ? 'কল করুন' : 'Call'}
                                  >
                                    <Phone className="w-3 h-3" />
                                  </a>
                                  <a
                                    href={generateWhatsAppLink(custPhone, ord.customerName || ord.deliveryName, ord.id)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-slate-400 hover:text-[#047857] p-0.5"
                                    title={isBn ? 'হোয়াটসঅ্যাপ' : 'WhatsApp'}
                                  >
                                    <MessageSquare className="w-3 h-3" />
                                  </a>
                                </div>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                              {ord.district || ord.division || (isBn ? 'বাংলাদেশ' : 'Bangladesh')} ·{' '}
                              {formatMyNumber(ord.items?.length || 1, isBn)} {isBn ? 'টি পণ্য' : 'item(s)'} ·{' '}
                              {formatDhakaDateTime(ord.createdAt, isBn)}
                            </div>
                          </div>
                        </div>

                        <div className="pt-2.5 border-t border-[#EAE0C8]/80 dark:border-slate-800 flex items-center justify-between gap-2">
                          <div className="tabular-nums">
                            <span className="font-black text-slate-900 dark:text-white text-xs block">
                              {formatMyTaka(ord.totalAmount || 0, isBn)}
                            </span>
                            {hasDelivery && (
                              <span className="text-[10px] font-semibold text-[#0F766E] dark:text-teal-400">
                                {isBn ? `নিট ${formatMyTaka(orderNet, true)}` : `Net ${formatMyTaka(orderNet, false)}`}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenActionModal(ord, 'Confirmed')}
                            className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#115E59] text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <BadgeCheck className="w-3.5 h-3.5" />
                            <span>{isBn ? 'নিশ্চিত ও গ্রহণ' : 'Confirm & Claim'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 8. My Order Activity Trail (Fix 3 & Fix 10: full Asia/Dhaka date+time, MY order work ONLY, zero Muse/system logs, count + "সব কার্যকলাপ দেখুন" link) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-[#EAE0C8] dark:border-slate-800 space-y-3.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#EAE0C8]/80 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <Activity className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              {isBn ? 'আমার অর্ডার কার্যকলাপ' : 'My Order Activity'}
            </h3>
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
              {myOrderActivityEntries.length > 0
                ? isBn
                  ? `(${formatMyNumber(myOrderActivityEntries.length, true)}টির মধ্যে ${formatMyNumber(activitiesToDisplay.length, true)}টি)`
                  : `(${activitiesToDisplay.length} of ${myOrderActivityEntries.length})`
                : isBn
                ? '(০)'
                : '(0)'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleNavigateToLogs}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer shrink-0"
          >
            <span>{isBn ? 'সব কার্যকলাপ দেখুন' : 'View all activity'}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {activitiesToDisplay.length === 0 ? (
          <div className="py-6 px-4 text-center rounded-xl bg-[#FFF9EC]/70 dark:bg-slate-800/50 border border-dashed border-[#EAE0C8] dark:border-slate-700 space-y-1">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {isBn
                ? 'এই সময়কালে আপনার কোনো অর্ডার কার্যকলাপ নেই।'
                : 'No order activity recorded for you in this period.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isBn
                ? 'অর্ডার নিশ্চিত, প্রক্রিয়াধীন বা ডেলিভারি করলে আপনার কার্যকলাপ এখানে যুক্ত হবে।'
                : 'Confirming, processing, or delivering orders will appear here automatically.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {activitiesToDisplay.map((entry) => (
              <div
                key={entry.id}
                className="p-3 rounded-xl bg-[#FFF9EC]/60 dark:bg-slate-800/60 border border-[#EAE0C8]/80 dark:border-slate-700/70 flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-extrabold text-slate-900 dark:text-white break-words">
                      {entry.action}
                    </span>
                    {entry.orderId && (
                      <ClickableOrderId
                        orderId={entry.orderId}
                        className="font-mono text-[11px] font-bold text-[#0F766E] dark:text-teal-400 hover:underline cursor-pointer"
                      />
                    )}
                  </div>
                  {entry.details && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words whitespace-normal">
                      {entry.details}
                    </p>
                  )}
                </div>
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums shrink-0 sm:pl-3">
                  {formatDhakaDateTime(entry.timestampMs, isBn)}
                </span>
              </div>
            ))}

            {myOrderActivityEntries.length > visibleActivityCount && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setVisibleActivityCount((prev) => prev + 10)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-[#FFF9EC] dark:bg-slate-800 text-[#0F766E] dark:text-teal-300 border border-[#EAE0C8] dark:border-slate-700 hover:bg-[#0F766E] hover:text-white transition-colors cursor-pointer"
                >
                  {isBn
                    ? `আরও দেখুন (${formatMyNumber(myOrderActivityEntries.length - visibleActivityCount, true)}টি বাকি)`
                    : `Show more (${myOrderActivityEntries.length - visibleActivityCount} remaining)`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 9. Quick Status Update & Courier Modal (behaviour unchanged — claims order for signed-in user) */}
      {isActionModalOpen && selectedOrderForAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-6 shadow-2xl border border-[#EAE0C8] dark:border-slate-700 space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#EAE0C8]/80 dark:border-slate-800">
              <div className="min-w-0">
                <h4 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <BadgeCheck className="w-5 h-5 text-[#0F766E] shrink-0" />
                  <span>
                    {isBn ? 'অর্ডার স্ট্যাটাস ও কুরিয়ার পরিবর্তন' : 'Update Order Status & Courier'}
                  </span>
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  #{selectedOrderForAction.id} ·{' '}
                  {selectedOrderForAction.customerName ||
                    selectedOrderForAction.deliveryName ||
                    (isBn ? 'গ্রাহক' : 'Customer')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsActionModalOpen(false)}
                className="p-1 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            {/* Target Status Selection */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                {isBn ? 'নতুন স্ট্যাটাস নির্বাচন করুন:' : 'Select New Status:'}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                {(['Confirmed', 'Processing', 'Delivered', 'Cancelled'] as OrderStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setActionTargetStatus(st)}
                    className={`py-2 px-2.5 rounded-xl font-bold transition-colors cursor-pointer text-center text-xs ${
                      actionTargetStatus === st
                        ? st === 'Delivered'
                          ? 'bg-[#047857] text-white'
                          : st === 'Cancelled'
                          ? 'bg-[#BE123C] text-white'
                          : 'bg-[#0F766E] text-white'
                        : 'bg-[#FFF9EC] dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#EAE0C8] dark:border-slate-700 hover:border-[#0F766E]/40'
                    }`}
                  >
                    {getOrderStatusOptionLabel(st)}
                  </button>
                ))}
              </div>
            </div>

            {/* Courier Selection */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                {isBn ? 'কুরিয়ার সার্ভিস:' : 'Courier Service:'}
              </label>
              <select
                value={actionCourier}
                onChange={(e) => setActionCourier(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white bg-white dark:bg-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E] cursor-pointer"
              >
                <option value="Steadfast Courier">Steadfast Courier</option>
                <option value="Pathao Courier">Pathao Courier</option>
                <option value="RedX Logistics">RedX Logistics</option>
                <option value="Paperfly">Paperfly</option>
                <option value="Sundarban Courier">Sundarban Courier</option>
                <option value="SA Paribahan">SA Paribahan</option>
              </select>
            </div>

            {/* Tracking Code */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                {isBn ? 'কুরিয়ার ট্র্যাকিং আইডি (ঐচ্ছিক):' : 'Courier Tracking ID (Optional):'}
              </label>
              <input
                type="text"
                value={actionTracking}
                onChange={(e) => setActionTracking(e.target.value)}
                placeholder="e.g. STF-8492038"
                className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs text-slate-900 dark:text-white bg-white dark:bg-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>

            {/* Note */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5">
                {isBn ? 'স্টাফ নোট (ঐচ্ছিক):' : 'Staff Note (Optional):'}
              </label>
              <textarea
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                rows={2}
                placeholder={
                  isBn
                    ? 'যেমন: ফোনে গ্রাহকের সাথে নিশ্চিত করা হয়েছে...'
                    : 'e.g. Phone confirmed with customer...'
                }
                className="w-full px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-xs text-slate-900 dark:text-white bg-white dark:bg-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
              />
            </div>

            {/* Modal Actions */}
            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsActionModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold text-xs hover:bg-[#FFF9EC] dark:hover:bg-slate-800 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleSaveOrderStatus}
                className="px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#115E59] text-white font-bold text-xs cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{isBn ? 'স্ট্যাটাস সংরক্ষণ' : 'Save Status'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
