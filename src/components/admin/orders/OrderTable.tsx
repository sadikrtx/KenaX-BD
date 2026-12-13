import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  ArrowUpDown,
  Copy,
  Check,
  ChevronDown,
  MoreHorizontal,
  Eye,
  Edit3,
  UserPlus,
  RefreshCw,
  Truck,
  ShieldAlert,
  Printer,
  Download,
  MessageSquare,
  StickyNote,
  Clock,
  XCircle,
  Ban,
  RotateCcw,
  CheckCircle2,
  Store,
  Bot,
  Rocket,
  PenLine,
  Package,
  MapPin,
  CreditCard,
  AlertTriangle,
  CheckSquare,
  Star,
  Phone,
} from 'lucide-react';
import type {
  Order,
  OrderStatus,
  SiteSettings,
  StaffUser,
  CourierFraudReport,
  BlockedIpEntry,
} from '../../../types/index.ts';
import {
  computeOrderFinancials,
  computeOrderListAgeDisplay,
  formatMoney,
  toBanglaDigits,
} from '../../../utils/orderStatusMachine';
import { getOptimizedImageUrl, handleImageError } from '../../../utils/imageOptimizer';
import { getOrderSourceInfo } from '../../../utils/orderSourceTimeUtils';
import { generateWhatsAppDirectLink, formatWhatsAppMessage, DEFAULT_WHATSAPP_TEMPLATES } from '../../../lib/whatsappService';
import { normalizePhoneForCourier } from '../../../lib/courierFraudService';
import { CourierCheckDonut } from './CourierCheckDonut';
import {
  type OrderColumnId,
  type OrderDuplicateMaps,
  SELECTABLE_ORDER_STATUSES,
  getOrderStatusPillStyle,
  resolveFulfillmentStatus,
  getStaffInitials,
  formatExactDateTime,
  exportOrdersToCsv,
  getOrderRiskInfo,
} from './orderHelpers';
import { isUnifiedTestOrder } from '../../../utils/salesAnalytics';
import { detectTestLookingOrderHint } from '../../../utils/orderIntegrityAudit';
import {
  buildOrderLockedErrorMessage,
  getOrderActiveLock,
} from '../../../lib/orderPresenceService';
import type { LiveTeamMemberStatus } from '../../../lib/staffPresenceService';

interface OrderTableProps {
  orders: Order[];
  settings?: SiteSettings | null;
  blockedIps?: BlockedIpEntry[];
  allOrdersForCustomerCount?: Order[];
  duplicateMaps: OrderDuplicateMaps;
  visibleColumns: OrderColumnId[];
  selectedOrderIds: string[];
  onToggleSelectAll: () => void;
  onToggleSelectRow: (orderId: string) => void;
  sortBy: 'createdAt' | 'totalAmount' | 'id';
  sortDir: 'asc' | 'desc';
  onToggleSort: (field: 'createdAt' | 'totalAmount' | 'id') => void;
  isOrderSeen?: (order: Order) => boolean;
  staffList: StaffUser[];
  fraudReports: Record<string, CourierFraudReport>;
  fraudReportsByPhone?: Record<string, CourierFraudReport>;
  loadingCourierPhones?: Set<string>;
  courierApiConfigured?: boolean;
  checkingFraudFor: string | null;
  canEditOrder: boolean;
  canChangeStatus: boolean;
  canCancelOrder: boolean;
  canMarkSpam: boolean;
  canVerifyPayment: boolean;
  isSuperAdmin: boolean;
  isBn?: boolean;
  onOpenOrderDrawer: (order: Order, focusSection?: 'overview' | 'notes' | 'timeline') => void;
  onEditOrder: (order: Order) => void;
  onAssignStaff: (order: Order, staff: StaffUser | null) => void;
  onChangeStatus: (order: Order, nextStatus: OrderStatus) => void;
  onChangeFulfillment: (order: Order, nextFulfillment: string) => void;
  onVerifyPayment: (orderId: string) => void;
  onCheckCourier: (order: Order, e?: React.MouseEvent) => void;
  onOpenCourierDetails?: (order: Order, report: CourierFraudReport | null, e?: React.MouseEvent) => void;
  onOpenCourierBooking: (order: Order) => void;
  onPrintInvoice: (order: Order) => void;
  onUnfakeOrder: (order: Order) => void;
  onQuickCompleteOrder?: (order: Order) => void;
  onRequestReview?: (order: Order) => void;
  currentStaffId?: string | null;
  presenceNowTick?: number;
  suggestedModerator?: LiveTeamMemberStatus | null;
  claimingOrderId?: string | null;
  onClaimOrder?: (order: Order) => void;
}

const FULFILLMENT_OPTIONS = [
  'Unfulfilled',
  'Processing',
  'Packed',
  'Shipped',
  'Fulfilled',
  'Returned',
  'Failed',
];

type RowPopoverType = 'assignee' | 'status' | 'fulfillment' | 'actions';

interface ActivePopoverState {
  orderId: string;
  type: RowPopoverType;
  top: number;
  left: number;
  maxHeight: number;
}

export const OrderTable: React.FC<OrderTableProps> = ({
  orders,
  settings,
  blockedIps = [],
  duplicateMaps,
  visibleColumns,
  selectedOrderIds,
  onToggleSelectAll,
  onToggleSelectRow,
  sortBy,
  sortDir,
  onToggleSort,
  isOrderSeen,
  staffList,
  fraudReports,
  fraudReportsByPhone = {},
  loadingCourierPhones,
  courierApiConfigured = false,
  checkingFraudFor,
  canEditOrder,
  canChangeStatus,
  canCancelOrder,
  canMarkSpam,
  canVerifyPayment,
  isSuperAdmin,
  isBn = true,
  onOpenOrderDrawer,
  onEditOrder,
  onAssignStaff,
  onChangeStatus,
  onChangeFulfillment,
  onVerifyPayment,
  onCheckCourier,
  onOpenCourierDetails,
  onOpenCourierBooking,
  onPrintInvoice,
  onUnfakeOrder,
  onQuickCompleteOrder,
  onRequestReview,
  currentStaffId,
  presenceNowTick = Date.now(),
  suggestedModerator,
  claimingOrderId,
  onClaimOrder,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedPhoneId, setCopiedPhoneId] = useState<string | null>(null);
  const [openPopover, setOpenPopover] = useState<ActivePopoverState | null>(null);
  const [openRiskOrderId, setOpenRiskOrderId] = useState<string | null>(null);

  const blockedIpSet = React.useMemo(
    () =>
      new Set(
        (blockedIps || [])
          .filter((entry) => entry && entry.status !== 'unblocked' && entry.ip)
          .map((entry) => String(entry.ip).trim())
      ),
    [blockedIps]
  );

  const tableRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const activeTriggerRef = useRef<HTMLElement | null>(null);

  const computeFixedCoords = useCallback(
    (triggerEl: HTMLElement, type: RowPopoverType) => {
      const rect = triggerEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = type === 'actions' ? 224 : type === 'assignee' ? 200 : type === 'status' ? 184 : 168;
      const alignRight = type === 'actions';
      let left = alignRight ? rect.right - width : rect.left;
      left = Math.max(12, Math.min(left, vw - width - 12));

      const spaceBelow = vh - rect.bottom - 14;
      const spaceAbove = rect.top - 14;
      const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(180, Math.min(340, openUpward ? spaceAbove : spaceBelow));
      const estimatedH = type === 'actions' ? 320 : 250;
      const top = openUpward
        ? Math.max(12, rect.top - Math.min(estimatedH, maxHeight) - 6)
        : rect.bottom + 6;

      return { top, left, maxHeight };
    },
    []
  );

  const toggleRowPopover = (
    orderId: string,
    type: RowPopoverType,
    triggerEl: HTMLElement | null
  ) => {
    if (openPopover && openPopover.orderId === orderId && openPopover.type === type) {
      setOpenPopover(null);
      activeTriggerRef.current = null;
      return;
    }
    if (!triggerEl) return;
    activeTriggerRef.current = triggerEl;
    const coords = computeFixedCoords(triggerEl, type);
    setOpenPopover({ orderId, type, ...coords });
  };

  useEffect(() => {
    if (!openRiskOrderId) return;
    const handleRiskOutside = () => setOpenRiskOrderId(null);
    document.addEventListener('pointerdown', handleRiskOutside);
    return () => document.removeEventListener('pointerdown', handleRiskOutside);
  }, [openRiskOrderId]);

  useEffect(() => {
    if (!openPopover) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (popoverRef.current && popoverRef.current.contains(target)) return;
      if (activeTriggerRef.current && activeTriggerRef.current.contains(target)) return;
      setOpenPopover(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover(null);
    };

    const handleScrollOrResize = (e: Event) => {
      if (popoverRef.current && e.target instanceof Node && popoverRef.current.contains(e.target)) {
        return;
      }
      setOpenPopover(null);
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
  }, [openPopover]);

  const allSelectedOnPage =
    orders.length > 0 && orders.every((o) => selectedOrderIds.includes(o.id));
  const someSelectedOnPage =
    orders.some((o) => selectedOrderIds.includes(o.id)) && !allSelectedOnPage;

  const copyText = (value: string, trackerId: string, kind: 'id' | 'phone', e: React.MouseEvent) => {
    e.stopPropagation();
    if (!value) return;
    navigator.clipboard.writeText(value).catch(() => {});
    if (kind === 'id') {
      setCopiedId(trackerId);
      setTimeout(() => setCopiedId((prev) => (prev === trackerId ? null : prev)), 1500);
    } else {
      setCopiedPhoneId(trackerId);
      setTimeout(() => setCopiedPhoneId((prev) => (prev === trackerId ? null : prev)), 1500);
    }
  };

  const renderSourceBadge = (order: Order) => {
    const src = getOrderSourceInfo(order);
    if (src.sourceKey === 'chatbot') {
      return (
        <div
          title={src.badgeTitleEn}
          className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-2xs"
        >
          <Bot className="w-4 h-4" />
        </div>
      );
    }
    if (src.sourceKey === 'landing_page') {
      return (
        <div
          title={src.badgeTitleEn}
          className="w-8 h-8 rounded-lg bg-violet-600 text-white flex items-center justify-center shrink-0 shadow-2xs"
        >
          <Rocket className="w-4 h-4" />
        </div>
      );
    }
    if (src.sourceKey === 'manual') {
      return (
        <div
          title={src.badgeTitleEn}
          className="w-8 h-8 rounded-lg bg-slate-700 text-white flex items-center justify-center shrink-0 shadow-2xs"
        >
          <PenLine className="w-4 h-4" />
        </div>
      );
    }
    return (
      <div
        title={src.badgeTitleEn}
        className="w-8 h-8 rounded-lg bg-[#E91E8C] text-white flex items-center justify-center shrink-0 shadow-2xs"
      >
        <Store className="w-4 h-4" />
      </div>
    );
  };

  const renderHeaderCell = (colId: OrderColumnId) => {
    switch (colId) {
      case 'order_number':
        return (
          <th key={colId} className="py-2.5 px-2.5 whitespace-nowrap">
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleSort('createdAt')}
                className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer font-medium"
                title={isBn ? 'তারিখ অনুযায়ী সাজান' : 'Sort by Order Date'}
              >
                <span>Order ID &amp; Date</span>
                <ArrowUpDown
                  className={`w-3.5 h-3.5 ${
                    sortBy === 'createdAt' ? 'text-[#EA580C]' : 'text-slate-400'
                  }`}
                />
                {sortBy === 'createdAt' && (
                  <span className="text-[10px] text-[#EA580C] font-semibold">({sortDir})</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => onToggleSort('id')}
                className={`px-1 py-0.5 rounded text-[10px] font-semibold border cursor-pointer transition-colors ${
                  sortBy === 'id'
                    ? 'bg-orange-50 border-[#EA580C]/50 text-[#C2410C]'
                    : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800'
                }`}
                title={isBn ? 'অর্ডার আইডি অনুযায়ী সাজান' : 'Sort by Order ID'}
              >
                ID{sortBy === 'id' ? ` ${sortDir === 'asc' ? '↑' : '↓'}` : ''}
              </button>
            </div>
          </th>
        );
      case 'customer':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Customer</th>;
      case 'delivery_address':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Delivery Address</th>;
      case 'courier_check':
        return <th key={colId} className="py-2.5 px-2 w-[78px] text-center whitespace-nowrap">Courier Check</th>;
      case 'courier':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Courier</th>;
      case 'tracking_number':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Courier Tracking ID</th>;
      case 'products':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Product</th>;
      case 'payment_method':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Payment</th>;
      case 'total_amount':
        return (
          <th key={colId} className="py-2.5 px-2 whitespace-nowrap">
            <button
              type="button"
              onClick={() => onToggleSort('totalAmount')}
              className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer font-medium"
            >
              <span>Total</span>
              <ArrowUpDown
                className={`w-3.5 h-3.5 ${
                  sortBy === 'totalAmount' ? 'text-[#EA580C]' : 'text-slate-400'
                }`}
              />
              {sortBy === 'totalAmount' && (
                <span className="text-[10px] text-[#EA580C] font-semibold">({sortDir})</span>
              )}
            </button>
          </th>
        );
      case 'payment_status':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Pay Status</th>;
      case 'order_status':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Order Status</th>;
      case 'assignee':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Staff</th>;
      case 'fulfillment_status':
        return <th key={colId} className="py-2.5 px-2 whitespace-nowrap">Fulfillment</th>;
      case 'actions':
        return <th key={colId} className="py-2.5 pl-2 pr-3 text-right whitespace-nowrap">Action</th>;
      default:
        return null;
    }
  };

  const activeOrder = openPopover
    ? orders.find((o) => o.id === openPopover.orderId) || null
    : null;
  const activePhone = activeOrder
    ? activeOrder.deliveryMobile || activeOrder.customerMobile || activeOrder.phone || ''
    : '';
  const activeFulfillment = activeOrder ? resolveFulfillmentStatus(activeOrder) : null;
  const activeIsPendingPaymentVerify = activeOrder
    ? (activeOrder.paymentStatus || '').toLowerCase().includes('pending') &&
      !(activeOrder.paymentMethod || '').toLowerCase().includes('cash')
    : false;
  const activeOrderLock = activeOrder ? getOrderActiveLock(activeOrder, presenceNowTick) : null;
  const isActiveOrderLockedByOther = Boolean(
    activeOrderLock && activeOrderLock.staffId !== currentStaffId
  );

  return (
    <div ref={tableRef} className="w-full overflow-x-auto visible-x-scrollbar bg-white dark:bg-slate-900">
      {selectedOrderIds.length === 0 && (
        <div className="px-4 py-1.5 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <CheckSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>
            {isBn
              ? 'চেকবক্স দিয়ে অর্ডার নির্বাচন করলে বাল্ক অ্যাকশন পাওয়া যাবে (স্ট্যাটাস, স্টাফ, কুরিয়ার বুকিং, প্রিন্ট ও এক্সপোর্ট)।'
              : 'Select rows using checkboxes to unlock bulk actions (status, assign staff, courier booking, print & export).'}
          </span>
        </div>
      )}
      <table className="w-full min-w-max text-left border-collapse">
        <thead>
          <tr className="bg-slate-50/80 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11.5px] font-medium text-slate-600 dark:text-slate-400">
            <th className="w-9 py-2.5 pl-3.5 pr-1.5">
              <input
                type="checkbox"
                checked={allSelectedOnPage}
                ref={(el) => {
                  if (el) el.indeterminate = someSelectedOnPage;
                }}
                onChange={onToggleSelectAll}
                aria-label="Select all orders on page"
                className="w-4 h-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E] cursor-pointer accent-[#0F766E]"
              />
            </th>
            {visibleColumns.map((colId) => renderHeaderCell(colId))}
          </tr>
        </thead>

        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-[13px]">
          {orders.map((order) => {
            const isSelected = selectedOrderIds.includes(order.id);
            const items = order.items || [];
            const firstItem = items[0];
            const itemCount = items.length;
            const totalUnits = items.reduce((acc, i) => acc + (i.quantity || 1), 0) || 1;
            const phone = order.deliveryMobile || order.customerMobile || order.phone || '';
            const normalizedCourierPhone = normalizePhoneForCourier(phone);
            const customerName = order.deliveryName || order.customerName || 'Guest Customer';
            const dupMatch = duplicateMaps.orderDuplicates?.[order.id] || null;
            const fulfillment = resolveFulfillmentStatus(order);
            const matchedRealStaff = staffList.find(
              (st) =>
                !st.isRemoved &&
                ((order.handledByStaffId && st.id === order.handledByStaffId) ||
                  (order.handledByStaffName &&
                    st.name.trim().toLowerCase() === order.handledByStaffName.trim().toLowerCase()))
            );
            const staffName = matchedRealStaff ? matchedRealStaff.name : '';
            const staffInitials = getStaffInitials(staffName);

            const fraudRep =
              fraudReports[order.id] ||
              (normalizedCourierPhone ? fraudReportsByPhone[normalizedCourierPhone] : undefined) ||
              null;
            const storedRisk = order.courierCheckSummary;
            const effectiveTotal = fraudRep?.totalOrders ?? storedRisk?.totalOrders ?? 0;
            const effectiveDelivered = fraudRep?.deliveredOrders ?? storedRisk?.deliveredOrders ?? 0;
            const effectiveCancelled =
              fraudRep?.cancelledOrders ??
              fraudRep?.returnedOrders ??
              storedRisk?.cancelledOrders ??
              storedRisk?.returnedOrders ??
              0;
            const effectiveRate = fraudRep?.successRate ?? storedRisk?.successRate;
            const effectiveCancelledRate = fraudRep?.cancelledRate;
            const isCourierLoading =
              checkingFraudFor === order.id ||
              (Boolean(normalizedCourierPhone) && Boolean(loadingCourierPhones?.has(normalizedCourierPhone)));
            const isIncomplete = Boolean(order.isIncompleteOrder || (order.orderStatus || '').toLowerCase() === 'incomplete');

            const displayOrderNumber = order.siteOrderNumber
              ? `#${order.siteOrderNumber}`
              : `#${order.id}`;

            const firstItemImage =
              firstItem?.selectedColorImage ||
              firstItem?.productImage ||
              firstItem?.image ||
              'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=120';

            const variantText =
              firstItem?.variant ||
              [firstItem?.selectedColor, firstItem?.selectedSize].filter(Boolean).join(' / ') ||
              'Default';

            const allItemsTooltip = items
              .map((i) => `${i.productName || i.name || 'Item'} (×${i.quantity || 1})`)
              .join(', ');

            const extraItemNames = items
              .slice(1)
              .map((i) => `${i.productName || i.name || 'Item'} ×${i.quantity || 1}`)
              .join(', ');

            const deliveryAddr =
              order.fullAddress ||
              (typeof order.deliveryAddress === 'string' ? order.deliveryAddress : '') ||
              [order.district, order.division].filter(Boolean).join(', ') ||
              '—';

            const locationMeta = [order.area, order.upazila, order.district || order.division]
              .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
              .join(', ');

            const isSeen = isOrderSeen ? isOrderSeen(order) : true;
            const listAge = computeOrderListAgeDisplay(order, presenceNowTick);
            const activeLock = getOrderActiveLock(order, presenceNowTick);
            const isLockedByOther = Boolean(activeLock && activeLock.staffId !== currentStaffId);
            const isLockedByMe = Boolean(activeLock && currentStaffId && activeLock.staffId === currentStaffId);
            const isPendingStage = String(order.orderStatus || 'Pending').trim().toLowerCase() === 'pending';
            const isUnassignedNewOrder =
              isPendingStage && !order.handledByStaffId && !activeLock;
            const riskInfo = getOrderRiskInfo(
              order,
              duplicateMaps,
              fraudReports,
              fraudReportsByPhone,
              blockedIpSet
            );
            const riskReasons = isBn ? riskInfo.reasonsBn : riskInfo.reasonsEn;

            const renderBodyCell = (colId: OrderColumnId) => {
              switch (colId) {
                case 'order_number': {
                  const isBotConverted = Boolean(
                    order.isAiBotOrder ||
                      order.orderSource === 'chatbot' ||
                      order.orderSource === 'ai_bot' ||
                      getOrderSourceInfo(order).sourceKey === 'chatbot'
                  );
                  const isTestOrd = isUnifiedTestOrder(order);
                  const testHint = !isTestOrd ? detectTestLookingOrderHint(order) : null;
                  const isLandingOrder =
                    getOrderSourceInfo(order).sourceKey === 'landing_page';
                  const botSourceTooltip = order.botName
                    ? `বটের অর্ডার (${order.botName})`
                    : 'বটের অর্ডার';

                  return (
                    <td key={colId} className="py-2.5 px-2.5 align-middle">
                      <div className="flex items-start gap-2 min-w-[168px]">
                        {renderSourceBadge(order)}
                        <div className="min-w-0 flex-1">
                          {/* Line 1: Bold Order ID + copy + New/Test/Source/Risk badges */}
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="font-semibold text-slate-900 dark:text-white group-hover:text-[#0F766E] dark:group-hover:text-teal-300 transition-colors tracking-tight text-[13px] whitespace-nowrap">
                              {displayOrderNumber}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => copyText(order.siteOrderNumber || order.id, order.id, 'id', e)}
                              title="Copy order ID"
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                            >
                              {copiedId === order.id ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                            {!isSeen && (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-emerald-600 text-white text-[9.5px] font-bold tracking-tight shrink-0">
                                {isBn ? 'নতুন' : 'NEW'}
                              </span>
                            )}
                            {isBotConverted && (
                              <span
                                title={botSourceTooltip}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[#0F766E]/10 text-[#0F766E] dark:bg-teal-950/60 dark:text-teal-300 border border-[#0F766E]/25 text-[9.5px] font-bold"
                              >
                                <Bot className="w-2.5 h-2.5 shrink-0" />
                                <span>বটের অর্ডার</span>
                              </span>
                            )}
                            {isLandingOrder && (
                              <span
                                title={order.landingPageName || 'ল্যান্ডিং পেজ'}
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300 border border-violet-200 dark:border-violet-800 text-[9.5px] font-bold max-w-[110px] truncate"
                              >
                                <Rocket className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{order.landingPageName || 'ল্যান্ডিং'}</span>
                              </span>
                            )}
                            {isTestOrd && (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#F2A007]/20 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200 border border-[#F2A007]/40 text-[9.5px] font-bold shrink-0">
                                টেস্ট
                              </span>
                            )}
                            {testHint?.flagged && (
                              <span
                                data-testid="admin-order-test-hint-badge"
                                title={`সম্ভাব্য টেস্ট অর্ডার: ${testHint.reasonsBn.join(' · ')} (স্বয়ংক্রিয়ভাবে বাদ দেওয়া হয়নি)`}
                                className="inline-flex items-center px-1.5 py-0.2 rounded bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border border-dashed border-amber-400 text-[9.5px] font-bold shrink-0"
                              >
                                টেস্ট?
                              </span>
                            )}
                            {Boolean(
                              order.isPreOrder ||
                                (Array.isArray(order.items) && order.items.some((i) => i?.isPreOrder))
                            ) && (
                              <span
                                data-testid="admin-order-list-preorder-badge"
                                className="inline-flex items-center px-1.5 py-0.2 rounded border border-[#0F766E] text-[#0F766E] bg-white dark:bg-slate-900 text-[9.5px] font-bold shrink-0"
                              >
                                প্রি অর্ডার
                              </span>
                            )}
                            {riskInfo.isNotable && (
                              <div
                                className="relative inline-flex"
                                onClick={(e) => e.stopPropagation()}
                                onPointerDown={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setOpenRiskOrderId((prev) => (prev === order.id ? null : order.id));
                                  }}
                                  title={riskReasons.join(' · ')}
                                  aria-label={riskReasons.join(', ')}
                                  className={`group/risk inline-flex items-center justify-center w-5 h-5 rounded-full border cursor-pointer transition-colors ${
                                    riskInfo.isBlockedIp || riskInfo.isHighRiskFraud
                                      ? 'bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100'
                                      : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                                  }`}
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  <span
                                    role="tooltip"
                                    className={`${
                                      openRiskOrderId === order.id
                                        ? 'opacity-100 pointer-events-auto'
                                        : 'opacity-0 pointer-events-none group-hover/risk:opacity-100'
                                    } transition-opacity duration-150 absolute left-0 bottom-full mb-1.5 z-50 w-56 whitespace-normal rounded-lg bg-slate-900 text-white text-[10.5px] font-medium leading-snug px-2.5 py-2 shadow-lg text-left`}
                                  >
                                    {riskReasons.join(' • ')}
                                  </span>
                                </button>
                              </div>
                            )}
                            {isIncomplete && onQuickCompleteOrder && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onQuickCompleteOrder(order);
                                }}
                                className="px-1.5 py-0.2 rounded bg-orange-100 text-orange-700 text-[9.5px] font-semibold hover:bg-orange-200 cursor-pointer shrink-0"
                              >
                                Complete
                              </button>
                            )}
                          </div>

                          {/* Line 2: Exact Date & Time (small grey) */}
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 whitespace-nowrap">
                            {formatExactDateTime(order.createdAt)}
                          </div>

                          {/* Line 3: Relative Age with Pending >6h yellow / >24h red "দেরি হচ্ছে" badge + workload suggestion */}
                          <div className="mt-0.5 flex flex-wrap items-center gap-1">
                            {listAge.severity === 'red' ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 text-[10px] font-bold">
                                <Clock className="w-2.5 h-2.5 shrink-0" />
                                <span>{isPendingStage ? 'দেরি হচ্ছে' : listAge.textBn}</span>
                              </span>
                            ) : listAge.severity === 'amber' ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-[10px] font-semibold">
                                <Clock className="w-2.5 h-2.5 shrink-0" />
                                <span>{listAge.textBn}</span>
                              </span>
                            ) : (
                              <span className="text-[10.5px] text-slate-400 dark:text-slate-500">
                                {isBn ? listAge.textBn : listAge.textEn}
                              </span>
                            )}
                            {isUnassignedNewOrder && suggestedModerator && (
                              <span className="inline-flex items-center px-1.5 py-0.2 rounded bg-[#FFF9EC] dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border border-[#0F766E]/25 text-[10px] font-bold">
                                সাজেস্ট: {suggestedModerator.name}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                  );
                }

                case 'customer':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle">
                      <div className="min-w-[120px] max-w-[158px]">
                        <div className="flex items-center gap-1">
                          <span className="font-medium text-slate-900 dark:text-white truncate text-[12.5px]">
                            {customerName}
                          </span>
                          {dupMatch && (
                            <span
                              title={isBn ? dupMatch.reasonBn : dupMatch.reasonEn}
                              className="group/dup relative inline-flex items-center px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300/70 text-[9.5px] font-bold cursor-help shrink-0"
                            >
                              Dup
                              <span
                                role="tooltip"
                                className="pointer-events-none opacity-0 group-hover/dup:opacity-100 transition-opacity duration-150 absolute left-0 bottom-full mb-1.5 z-40 w-64 whitespace-normal rounded-lg bg-slate-900 text-white text-[11px] font-medium leading-snug px-2.5 py-2 shadow-lg"
                              >
                                {isBn ? dupMatch.reasonBn : dupMatch.reasonEn}
                              </span>
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          <span className="truncate">{phone || 'No phone'}</span>
                          {phone && (
                            <button
                              type="button"
                              onClick={(e) => copyText(phone, order.id, 'phone', e)}
                              title="Copy phone number"
                              className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                            >
                              {copiedPhoneId === order.id ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                  );

                case 'delivery_address':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle max-w-[185px]">
                      <div className="flex items-start gap-1">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <p
                            className="text-[12px] text-slate-700 dark:text-slate-200 line-clamp-2 whitespace-normal leading-snug"
                            title={deliveryAddr}
                          >
                            {deliveryAddr}
                          </p>
                          {locationMeta && locationMeta !== deliveryAddr && (
                            <p className="text-[10.5px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                              {locationMeta}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                  );

                case 'courier_check':
                  return (
                    <td
                      key={colId}
                      className="py-2.5 px-2 align-middle w-[78px] text-center whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          if (onOpenCourierDetails) {
                            onOpenCourierDetails(order, fraudRep, e);
                          } else {
                            onCheckCourier(order, e);
                          }
                        }}
                        aria-label={`Courier check details for ${customerName}`}
                        className="w-8 h-8 mx-auto rounded-full inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <CourierCheckDonut
                          totalOrders={effectiveTotal}
                          deliveredOrders={effectiveDelivered}
                          cancelledOrders={effectiveCancelled}
                          successRate={effectiveRate}
                          cancelledRate={effectiveCancelledRate}
                          isConfigured={courierApiConfigured || effectiveTotal > 0}
                          isLoading={isCourierLoading && effectiveTotal === 0}
                          size={28}
                          strokeWidth={4.5}
                        />
                      </button>
                    </td>
                  );

                case 'courier':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap text-xs text-slate-700 dark:text-slate-300">
                      {order.courierName || (order as any).courier || '—'}
                    </td>
                  );

                case 'tracking_number':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap text-xs font-mono text-slate-700 dark:text-slate-300">
                      {order.trackingNumber || order.courierTrackingCode || order.courierConsignmentId || order.courierOrderId || '—'}
                    </td>
                  );

                case 'products':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle" title={allItemsTooltip}>
                      <div className="flex items-start gap-2 min-w-[165px] max-w-[235px]">
                        <div className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center mt-0.5">
                          {firstItem ? (
                            <img
                              src={getOptimizedImageUrl(firstItemImage, 120)}
                              alt={firstItem.productName || firstItem.name || 'Product'}
                              referrerPolicy="no-referrer"
                              onError={(e) => handleImageError(e, firstItemImage)}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Package className="w-4 h-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-medium text-slate-900 dark:text-white line-clamp-2 whitespace-normal leading-snug text-[12.5px]">
                            {firstItem?.productName || firstItem?.name || (order as any).productName || 'Order Item'}
                          </p>
                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                              {`${variantText} · ×${firstItem?.quantity || totalUnits}`}
                            </span>
                            {itemCount > 1 && (
                              <span
                                title={extraItemNames}
                                className="shrink-0 px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-semibold"
                              >
                                {isBn
                                  ? `+আরও ${toBanglaDigits(itemCount - 1)}টি`
                                  : `+${itemCount - 1} more`}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                  );

                case 'payment_method':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap text-xs text-slate-700 dark:text-slate-300">
                      {order.paymentMethod || 'Cash on Delivery'}
                    </td>
                  );

                case 'total_amount':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap font-semibold text-slate-900 dark:text-white tabular-nums text-[12.5px]">
                      ৳{(order.totalAmount || 0).toLocaleString()}
                    </td>
                  );

                case 'payment_status': {
                  const fin = computeOrderFinancials(order, settings);
                  let badgeLabel = order.paymentStatus || 'Pending';
                  let badgeClass = 'bg-slate-50 text-slate-600 border-slate-200';
                  if (fin.codMoneyState === 'courier_held' && fin.courierHeldAmount > 0) {
                    badgeLabel = isBn
                      ? `কুরিয়ারে জমা ${formatMoney(fin.courierHeldAmount, true)}`
                      : `Courier Held ${formatMoney(fin.courierHeldAmount, false)}`;
                    badgeClass = 'bg-indigo-50 text-indigo-800 border-indigo-200 font-bold';
                  } else if (fin.codMoneyState === 'customer_due' && fin.customerDueAmount > 0) {
                    badgeLabel = isBn
                      ? `বকেয়া ${formatMoney(fin.customerDueAmount, true)}`
                      : `Due ${formatMoney(fin.customerDueAmount, false)}`;
                    badgeClass = 'bg-rose-50 text-rose-800 border-rose-300 font-bold';
                  } else if (
                    fin.codMoneyState === 'paid' ||
                    (order.paymentStatus || '').toLowerCase() === 'paid' ||
                    (order.paymentStatus || '').toLowerCase() === 'verified'
                  ) {
                    badgeLabel = isBn ? 'পরিশোধিত' : 'Paid';
                    badgeClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                  } else if ((order.paymentStatus || '').toLowerCase().includes('pending')) {
                    badgeLabel = isBn ? 'অপেক্ষমাণ' : 'Pending';
                    badgeClass = 'bg-amber-50 text-amber-700 border-amber-200';
                  }
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium border ${badgeClass}`}
                      >
                        {badgeLabel}
                      </span>
                    </td>
                  );
                }

                case 'order_status':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        disabled={!canChangeStatus || isLockedByOther}
                        title={
                          isLockedByOther && activeLock
                            ? buildOrderLockedErrorMessage(activeLock.staffName)
                            : undefined
                        }
                        onClick={(e) => toggleRowPopover(order.id, 'status', e.currentTarget)}
                        className={`h-6.5 px-2 rounded-full border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-all disabled:opacity-50 disabled:cursor-not-allowed ${getOrderStatusPillStyle(
                          order.orderStatus
                        )}`}
                      >
                        <span>{order.orderStatus || 'Pending'}</span>
                        {canChangeStatus && !isLockedByOther && <ChevronDown className="w-3 h-3 opacity-70" />}
                      </button>
                    </td>
                  );

                case 'assignee':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={(e) => toggleRowPopover(order.id, 'assignee', e.currentTarget)}
                        title={staffName ? `Assigned to ${staffName}` : 'Assign staff'}
                        className="inline-flex items-center gap-1 rounded-full p-0.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                      >
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-semibold ${
                            staffName
                              ? 'bg-orange-100 text-[#C2410C] dark:bg-orange-950/60 dark:text-orange-300'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          {staffInitials}
                        </span>
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      </button>
                    </td>
                  );

                case 'fulfillment_status':
                  return (
                    <td key={colId} className="py-2.5 px-2 align-middle whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        disabled={!canChangeStatus}
                        onClick={(e) => toggleRowPopover(order.id, 'fulfillment', e.currentTarget)}
                        className={`h-6.5 px-2 rounded-full border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${fulfillment.badgeClass}`}
                      >
                        <span>{fulfillment.label}</span>
                      </button>
                    </td>
                  );

                case 'actions': {
                  const isReviewEligible =
                    order.orderStatus === 'Delivered' || order.orderStatus === 'Completed';
                  const waLink = phone ? generateWhatsAppDirectLink(phone, '') : '';
                  const isClaimingThis = claimingOrderId === order.id;

                  return (
                    <td key={colId} className="py-2.5 pl-1.5 pr-3 align-middle text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {/* Locked by another staff: small Marigold pill on right */}
                        {isLockedByOther && activeLock ? (
                          <button
                            type="button"
                            onClick={() => onOpenOrderDrawer(order, 'overview')}
                            className="inline-flex items-center gap-1.5 pl-1 pr-2.5 py-1 rounded-full bg-[#FFF9EC] border border-[#F2A007] text-amber-950 text-[11px] font-bold shadow-2xs hover:bg-amber-50 transition-colors cursor-pointer"
                          >
                            {activeLock.staffAvatar ? (
                              <img
                                src={activeLock.staffAvatar}
                                alt={activeLock.staffName}
                                className="w-4 h-4 rounded-full object-cover shrink-0"
                              />
                            ) : (
                              <span className="w-4 h-4 rounded-full bg-[#F2A007] text-white text-[9px] font-extrabold flex items-center justify-center shrink-0">
                                {(activeLock.staffName || 'S').charAt(0).toUpperCase()}
                              </span>
                            )}
                            <span>🔒 {activeLock.staffName} কাজ করছেন</span>
                          </button>
                        ) : !isLockedByMe && onClaimOrder ? (
                          /* Free order: "আমি নিচ্ছি" claim button without opening page */
                          <button
                            type="button"
                            data-testid={`claim-order-btn-${order.id}`}
                            disabled={isClaimingThis}
                            onClick={() => onClaimOrder(order)}
                            className="h-7 px-2.5 rounded-full bg-[#0F766E] hover:bg-[#0D655E] active:scale-[0.98] text-white text-[11px] font-bold shadow-2xs transition cursor-pointer disabled:opacity-50"
                          >
                            আমি নিচ্ছি
                          </button>
                        ) : null}

                        {/* Quick Row Actions: Call (tel:) & WhatsApp */}
                        {phone && (
                          <a
                            href={`tel:${phone.replace(/[^\d+]/g, '')}`}
                            title={phone}
                            aria-label="কল করুন"
                            className="p-1.5 rounded-lg text-[#0F766E] hover:bg-[#0F766E]/10 transition-colors"
                          >
                            <Phone className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {waLink && (
                          <a
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="WhatsApp"
                            aria-label="WhatsApp"
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => onOpenOrderDrawer(order, 'overview')}
                          title="Open Order Details Page"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>

                        {onRequestReview && (
                          <button
                            type="button"
                            disabled={!isReviewEligible}
                            onClick={() => {
                              if (isReviewEligible) onRequestReview(order);
                            }}
                            title={
                              isReviewEligible
                                ? 'রিভিউ চান'
                                : 'শুধু ডেলিভার্ড অর্ডারের জন্য প্রযোজ্য'
                            }
                            aria-label="রিভিউ চান"
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                              isReviewEligible
                                ? 'text-[#0F766E] bg-teal-50 hover:bg-teal-100 border border-teal-200 cursor-pointer'
                                : 'text-slate-300 bg-slate-50 border border-slate-100 cursor-not-allowed'
                            }`}
                          >
                            <Star className="w-3 h-3" />
                            <span>রিভিউ চান</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => toggleRowPopover(order.id, 'actions', e.currentTarget)}
                          title="More order actions"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition-colors"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  );
                }

                default:
                  return null;
              }
            };

            return (
              <tr
                key={order.id}
                onClick={() => onOpenOrderDrawer(order, 'overview')}
                className={`group kx-order-row cursor-pointer ${
                  isSelected
                    ? 'kx-order-row--selected'
                    : !isSeen
                    ? 'kx-order-row--unseen'
                    : ''
                } ${isLockedByOther ? 'opacity-75 bg-[#FFF9EC]/40 dark:bg-amber-950/10' : ''}`}
              >
                {/* Selection checkbox */}
                <td className="py-2.5 pl-3.5 pr-1.5 align-middle" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelectRow(order.id)}
                    aria-label={`Select order ${order.id}`}
                    className="w-4 h-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E] cursor-pointer accent-[#0F766E]"
                  />
                </td>

                {visibleColumns.map((colId) => renderBodyCell(colId))}
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Fixed-Position Row Popovers (Never Clipped by Horizontal Scroll or 1-Row Tables) */}
      {openPopover && activeOrder && (
        <div
          ref={popoverRef}
          style={{
            top: openPopover.top,
            left: openPopover.left,
            maxHeight: openPopover.maxHeight,
          }}
          onClick={(e) => e.stopPropagation()}
          className={`fixed z-[95] bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xl py-1.5 overflow-y-auto ${
            openPopover.type === 'actions'
              ? 'w-56'
              : openPopover.type === 'assignee'
              ? 'w-52'
              : openPopover.type === 'status'
              ? 'w-48'
              : 'w-44'
          }`}
        >
          {openPopover.type === 'assignee' && (
            <>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Assign Staff
              </div>
              <button
                type="button"
                onClick={() => {
                  onAssignStaff(activeOrder, null);
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 text-left text-xs text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                Unassigned
              </button>
              {staffList
                .filter((s) => s.status !== 'suspended')
                .map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      onAssignStaff(activeOrder, st);
                      setOpenPopover(null);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                      activeOrder.handledByStaffId === st.id || activeOrder.handledByStaffName === st.name
                        ? 'bg-orange-50 dark:bg-orange-950/40 text-[#EA580C] font-semibold'
                        : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="truncate">{st.name}</span>
                    <span className="text-[10px] text-slate-400 uppercase">{st.role}</span>
                  </button>
                ))}
            </>
          )}

          {openPopover.type === 'status' && canChangeStatus && (
            <>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Order Status
              </div>
              {SELECTABLE_ORDER_STATUSES.map((st) => {
                const isCurrent = (activeOrder.orderStatus || '').toLowerCase() === st.toLowerCase();
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      onChangeStatus(activeOrder, st);
                      setOpenPopover(null);
                    }}
                    className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer ${
                      isCurrent ? 'font-semibold text-[#EA580C] bg-orange-50/60' : 'text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span>{st}</span>
                    {isCurrent && <Check className="w-3.5 h-3.5 text-[#EA580C]" />}
                  </button>
                );
              })}
            </>
          )}

          {openPopover.type === 'fulfillment' && canChangeStatus && activeFulfillment && (
            <>
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Fulfillment
              </div>
              {FULFILLMENT_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    onChangeFulfillment(activeOrder, opt);
                    setOpenPopover(null);
                  }}
                  className={`w-full px-3 py-1.5 text-left text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer ${
                    activeFulfillment.label === opt ? 'font-semibold text-[#EA580C]' : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span>{opt}</span>
                  {activeFulfillment.label === opt && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}
            </>
          )}

          {openPopover.type === 'actions' && (
            <div className="text-left text-xs">
              <button
                type="button"
                onClick={() => {
                  onOpenOrderDrawer(activeOrder, 'overview');
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-slate-500" />
                <span>Open Order Page</span>
              </button>

              {canEditOrder && (
                <button
                  type="button"
                  disabled={isActiveOrderLockedByOther}
                  onClick={() => {
                    onEditOrder(activeOrder);
                    setOpenPopover(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Edit3 className="w-3.5 h-3.5 text-slate-500" />
                  <span>Edit Order</span>
                </button>
              )}

              <button
                type="button"
                disabled={isActiveOrderLockedByOther}
                onClick={() =>
                  setOpenPopover((prev) => (prev ? { ...prev, type: 'assignee' } : null))
                }
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <UserPlus className="w-3.5 h-3.5 text-slate-500" />
                <span>Assign Staff</span>
              </button>

              {canChangeStatus && (
                <>
                  <button
                    type="button"
                    disabled={isActiveOrderLockedByOther}
                    onClick={() =>
                      setOpenPopover((prev) => (prev ? { ...prev, type: 'status' } : null))
                    }
                    className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                    <span>Change Order Status</span>
                  </button>

                  <button
                    type="button"
                    disabled={isActiveOrderLockedByOther}
                    onClick={() =>
                      setOpenPopover((prev) => (prev ? { ...prev, type: 'fulfillment' } : null))
                    }
                    className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Package className="w-3.5 h-3.5 text-slate-500" />
                    <span>Update Fulfillment</span>
                  </button>

                  {(activeOrder.orderStatus === 'Pending' || activeOrder.orderStatus === 'Follow Up') && (
                    <button
                      type="button"
                      disabled={isActiveOrderLockedByOther}
                      onClick={() => {
                        onChangeStatus(activeOrder, 'Confirmed');
                        setOpenPopover(null);
                      }}
                      className="w-full px-3 py-1.5 flex items-center gap-2 text-emerald-700 hover:bg-emerald-50 cursor-pointer font-medium disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Quick Confirm Order</span>
                    </button>
                  )}
                </>
              )}

              {canVerifyPayment && activeIsPendingPaymentVerify && (
                <button
                  type="button"
                  onClick={() => {
                    onVerifyPayment(activeOrder.id);
                    setOpenPopover(null);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 text-emerald-700 hover:bg-emerald-50 cursor-pointer font-medium"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Verify Payment</span>
                </button>
              )}

              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

              <button
                type="button"
                onClick={(e) => {
                  onCheckCourier(activeOrder, e);
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-slate-500" />
                <span>Check Courier Success Rate</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenCourierBooking(activeOrder);
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Truck className="w-3.5 h-3.5 text-slate-500" />
                <span>Courier Booking & Tracking</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onPrintInvoice(activeOrder);
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500" />
                <span>Print Invoice</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  exportOrdersToCsv([activeOrder], `invoice-${activeOrder.id}`);
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span>Download Invoice Data</span>
              </button>

              {activePhone && (
                <a
                  href={generateWhatsAppDirectLink(
                    activePhone,
                    formatWhatsAppMessage(DEFAULT_WHATSAPP_TEMPLATES.order_confirmed.message, { order: activeOrder })
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setOpenPopover(null)}
                  className="w-full px-3 py-1.5 flex items-center gap-2 text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>Contact Customer (WhatsApp)</span>
                </a>
              )}

              <button
                type="button"
                onClick={() => {
                  onOpenOrderDrawer(activeOrder, 'notes');
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <StickyNote className="w-3.5 h-3.5 text-slate-500" />
                <span>Add Internal Note</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onOpenOrderDrawer(activeOrder, 'timeline');
                  setOpenPopover(null);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                <span>View Order Timeline</span>
              </button>

              {onRequestReview && (
                <button
                  type="button"
                  disabled={activeOrder.orderStatus !== 'Delivered' && activeOrder.orderStatus !== 'Completed'}
                  title={
                    activeOrder.orderStatus === 'Delivered' || activeOrder.orderStatus === 'Completed'
                      ? 'রিভিউ চান'
                      : 'শুধু ডেলিভার্ড অর্ডারের জন্য প্রযোজ্য'
                  }
                  onClick={() => {
                    if (activeOrder.orderStatus === 'Delivered' || activeOrder.orderStatus === 'Completed') {
                      onRequestReview(activeOrder);
                      setOpenPopover(null);
                    }
                  }}
                  className={`w-full px-3 py-1.5 flex items-center gap-2 ${
                    activeOrder.orderStatus === 'Delivered' || activeOrder.orderStatus === 'Completed'
                      ? 'text-[#0F766E] hover:bg-teal-50 cursor-pointer font-medium'
                      : 'text-slate-300 cursor-not-allowed'
                  }`}
                >
                  <Star className="w-3.5 h-3.5" />
                  <span>রিভিউ চান</span>
                </button>
              )}

              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

              {canCancelOrder &&
                activeOrder.orderStatus !== 'Cancelled' &&
                activeOrder.orderStatus !== 'Delivered' &&
                activeOrder.orderStatus !== 'Completed' && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeStatus(activeOrder, 'Cancelled');
                      setOpenPopover(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Cancel Order</span>
                  </button>
                )}

              {activeOrder.orderStatus === 'Spam' ||
              activeOrder.orderStatus === 'Fake Order' ||
              activeOrder.isFakeOrder ? (
                isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      onUnfakeOrder(activeOrder);
                      setOpenPopover(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 text-emerald-700 hover:bg-emerald-50 cursor-pointer font-medium"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore Real Order</span>
                  </button>
                )
              ) : (
                canMarkSpam && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeStatus(activeOrder, 'Spam');
                      setOpenPopover(null);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Mark as Spam</span>
                  </button>
                )
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
