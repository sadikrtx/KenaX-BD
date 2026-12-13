import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Lock,
  Phone,
  RefreshCw,
  ShieldAlert,
  Unlock,
  UserCheck,
  X,
  ArrowRight,
  Edit3,
  ClipboardCheck,
  ChevronRight,
  Truck,
  FileText,
  Receipt,
  Download,
  PackageCheck,
  Tag,
  Printer,
  Loader2,
} from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp } from '../../../common/BrandSocialIcons';
import type {
  BlockedIpEntry,
  CourierFraudReport,
  DeliveryZone,
  Order,
  OrderCallLogEntry,
  OrderPaymentRecord,
  OrderPresenceRecord,
  OrderPrintDocumentType,
  OrderStatus,
  OrderTimelineEvent,
  Product,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../../../types/index.ts';
import type { ReturnStockDisposition } from '../../../../utils/inventoryLifecycle.ts';
import {
  buildOrderEditDiffSummary,
  computeOrderCompleteness,
  computeOrderFinancials,
  createTimelineEvent,
  formatMoney,
  getAllowedOrderTransitions,
  getNormalizedPaymentRecords,
  getStageLabel,
  isOrderEditLocked,
  normalizeCanonicalStage,
  resolveHoldResumeStage,
  toBanglaDigits,
  validateOrderStatusTransition,
} from '../../../../utils/orderStatusMachine.ts';
import {
  executeCourierBookingForOrder,
  getCourierRegistryEntry,
} from '../../../../utils/deliveryZoneHelper.ts';
import { useCourierIntegrationStatus } from '../../../../hooks/useCourierIntegrationStatus.ts';
import { buildStaffAuthHeaders } from '../../../../lib/firebase.ts';
import { SharedPrintModal } from '../../SharedPrintModal.tsx';
import {
  printPremiumOrderInvoice,
  printPremiumOrderReceipt,
} from '../../../../utils/premiumPdfTemplate.ts';
import {
  ORDER_IDLE_GRACE_MS,
  ORDER_IDLE_WARNING_MS,
  OrderLockedError,
  PRESENCE_HEARTBEAT_INTERVAL_MS,
  acquireOrderLock,
  checkOrderConcurrencyConflict,
  createPresenceSessionId,
  forceOrExpiredTakeoverOrderLock,
  getOrderActiveLock,
  releaseOrderLock,
  type PresenceActor,
} from '../../../../lib/orderPresenceService.ts';
import { normalizeBDPhoneNumber } from '../../../../utils/phoneUtils.ts';
import {
  applyReturnReasonsToOrderItems,
  summarizeReturnReasonsForOrder,
} from '../../../../utils/returnAnalytics.ts';
import { OrderDetailHeader, type StatusTransitionRequest } from './OrderDetailHeader.tsx';
import {
  OrderCustomerCard,
  type InlineCustomerInfoPayload,
  type QuickCallOutcome,
} from './OrderCustomerCard.tsx';
import { OrderFraudCard } from './OrderFraudCard.tsx';
import { OrderItemsCard } from './OrderItemsCard.tsx';
import {
  OrderPaymentCard,
  type RecordPaymentPayload,
  type RecordRefundPayload,
} from './OrderPaymentCard.tsx';
import { OrderDeliveryCard } from './OrderDeliveryCard.tsx';
import { OrderTimelineCard } from './OrderTimelineCard.tsx';
import { OrderProfitCard } from './OrderProfitCard.tsx';
import {
  OrderInlineAdjustDrawer,
  type InlineAdjustKind,
  type InlineAdjustResult,
} from './OrderInlineAdjustDrawer.tsx';
import {
  OrderEditCreateForm,
  type EditCreateSavePayload,
} from './OrderEditCreateForm.tsx';

export interface OrderStatusUpdateOptions {
  returnDisposition?: ReturnStockDisposition;
  codCollected?: boolean;
  preservePayment?: boolean;
  timelineEvent?: OrderTimelineEvent;
  extraUpdates?: Partial<Order>;
}

export type OrderWorkspaceMode = 'view' | 'edit' | 'create';

export interface OrderDetailWorkspaceProps {
  initialMode?: OrderWorkspaceMode;
  initialReadOnlyMode?: boolean;
  presenceRecord?: OrderPresenceRecord | null;
  presenceNowTick?: number;
  order: Order | null;
  prefillOrder?: Order | null;
  allOrders: Order[];
  orderedListIds?: string[];
  products: Product[];
  deliveryZones?: DeliveryZone[];
  settings?: SiteSettings;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  fraudReport?: CourierFraudReport | null;
  checkingFraud?: boolean;
  courierApiConfigured?: boolean;
  blockedIps?: BlockedIpEntry[];
  canEditOrder: boolean;
  canChangeStatus: boolean;
  canCancelOrder: boolean;
  canVerifyPayment: boolean;
  isSuperAdmin: boolean;
  isBn: boolean;
  onBack: () => void;
  onSelectOrder: (order: Order) => void;
  onUpdateOrder: (orderId: string, updates: Partial<Order>) => Promise<void> | void;
  onUpdateOrderStatus: (
    orderId: string,
    newStatus: OrderStatus,
    courierName?: string,
    trackingNumber?: string,
    handledByStaff?: { id?: string; name?: string; role?: string },
    adminNotes?: string,
    trackingUrl?: string,
    options?: OrderStatusUpdateOptions
  ) => Promise<void> | void;
  onUpdateSettings?: (settings: SiteSettings) => Promise<void> | void;
  onBlockIp?: (params: {
    ip: string;
    customerName?: string;
    reason?: string;
    sourceOrderId?: string;
  }) => Promise<void>;
  onAddOrder?: (newOrder: Order) => Promise<Order | void> | Order | void;
  onCheckCourier: (order: Order) => Promise<void> | void;
  onRunInlineFraudCheck?: (order: Order, forceFresh?: boolean) => Promise<void> | void;
  onOpenCourierBooking: (order: Order) => void;
  onNavigateToIntegration?: () => void;
  onOpenProductPerformance?: (productId: string) => void;
  onOpenCustomerPerformance?: (customerKey: string) => void;
  onRefreshOrder?: () => void;
}

/**
 * Rebuilt KenaX BD Admin Order Details Page (A to Z, Sections 1–14, Rules R1–R15, Additions A1–A10).
 * Supports View Mode, Edit Mode, and Manual Order Creation Mode on THIS SAME page.
 */
export const OrderDetailWorkspace: React.FC<OrderDetailWorkspaceProps> = ({
  initialMode = 'view',
  initialReadOnlyMode = false,
  presenceRecord = null,
  presenceNowTick,
  order,
  prefillOrder = null,
  allOrders,
  orderedListIds,
  products,
  deliveryZones = [],
  settings,
  currentRole,
  currentStaff,
  fraudReport,
  checkingFraud = false,
  courierApiConfigured = false,
  blockedIps = [],
  canEditOrder,
  canChangeStatus,
  canCancelOrder,
  canVerifyPayment,
  isSuperAdmin,
  isBn,
  onBack,
  onSelectOrder,
  onUpdateOrder,
  onUpdateOrderStatus,
  onUpdateSettings,
  onBlockIp,
  onAddOrder,
  onCheckCourier,
  onRunInlineFraudCheck,
  onOpenCourierBooking,
  onNavigateToIntegration,
  onOpenProductPerformance,
  onOpenCustomerPerformance,
  onRefreshOrder,
}) => {
  const [mode, setMode] = useState<OrderWorkspaceMode>(initialMode);
  const { hubStatusMap, hubCustomCouriers } = useCourierIntegrationStatus();
  const [reorderSource, setReorderSource] = useState<Order | null>(prefillOrder);
  const [isBusy, setIsBusy] = useState(false);
  const [isEditDirty, setIsEditDirty] = useState(false);

  // Right-side drawer for Delivery Charge / Discount / Final Total (Section 8)
  const [inlineAdjustKind, setInlineAdjustKind] = useState<InlineAdjustKind | null>(null);
  // Unified Print Preview Modal state
  const [printPreviewType, setPrintPreviewType] = useState<OrderPrintDocumentType | null>(null);
  const [downloadingDoc, setDownloadingDoc] = useState<'invoice' | 'receipt' | null>(null);

  // Toast feedback & R14 conflict banner
  const [bannerFeedback, setBannerFeedback] = useState<{
    tone: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);
  const [conflictDetected, setConflictDetected] = useState(false);

  // Order Lock, Heartbeat, Eviction & Idle Auto-Release State
  const sessionIdRef = useRef<string>(createPresenceSessionId());
  const wasHolderRef = useRef<boolean>(false);
  const isLockedByMeRef = useRef<boolean>(false);
  const lastActivityAtRef = useRef<number>(Date.now());
  const showIdleModalRef = useRef<boolean>(false);
  const [localTick, setLocalTick] = useState<number>(() => Date.now());
  const [manualReadOnly, setManualReadOnly] = useState<boolean>(Boolean(initialReadOnlyMode));
  const [evictedByName, setEvictedByName] = useState<string | null>(null);
  const [takeOverStep, setTakeOverStep] = useState<0 | 1 | 2>(0);
  const [isTakingOver, setIsTakingOver] = useState(false);
  const [isReleasingLock, setIsReleasingLock] = useState(false);
  const [showIdleModal, setShowIdleModal] = useState(false);
  const [idleCountdownSec, setIdleCountdownSec] = useState<number>(
    Math.round(ORDER_IDLE_GRACE_MS / 1000)
  );

  const actor: PresenceActor = useMemo(
    () => ({
      staffId: currentStaff?.id || currentStaff?.email || `role-${currentRole}`,
      staffName: currentStaff?.name || (isSuperAdmin ? 'Super Admin' : 'Admin Staff'),
      staffRole: String(currentStaff?.role || currentRole || 'moderator'),
      avatar: currentStaff?.avatar,
      sessionId: sessionIdRef.current,
    }),
    [
      currentStaff?.id,
      currentStaff?.email,
      currentStaff?.name,
      currentStaff?.role,
      currentStaff?.avatar,
      currentRole,
      isSuperAdmin,
    ]
  );

  const autoFraudCheckedRef = useRef<Set<string>>(new Set());

  // Fallback tick if parent doesn't supply presenceNowTick
  useEffect(() => {
    if (presenceNowTick) return;
    const id = window.setInterval(() => setLocalTick(Date.now()), 5_000);
    return () => window.clearInterval(id);
  }, [presenceNowTick]);

  const effectiveNowMs = presenceNowTick || localTick;

  // Sync mode when parent explicitly changes initialMode, initialReadOnlyMode, or switches orders
  useEffect(() => {
    setMode(initialReadOnlyMode ? 'view' : initialMode);
    setManualReadOnly(Boolean(initialReadOnlyMode));
    setReorderSource(prefillOrder);
    setIsEditDirty(false);
    setInlineAdjustKind(null);
    setConflictDetected(false);
    setEvictedByName(null);
    setTakeOverStep(0);
    setShowIdleModal(false);
    showIdleModalRef.current = false;
    lastActivityAtRef.current = Date.now();
  }, [initialMode, initialReadOnlyMode, order?.id, prefillOrder]);

  // A6: Auto-run inline Fraud Check on Order Details open (NO popup, NO timeline write)
  useEffect(() => {
    if (mode !== 'view' || !order || !courierApiConfigured || !onRunInlineFraudCheck) return;
    if (fraudReport || checkingFraud) return;
    const rawPhone = order.deliveryMobile || order.customerMobile || order.phone || '';
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 10) return;
    if (autoFraudCheckedRef.current.has(order.id)) return;
    autoFraudCheckedRef.current.add(order.id);
    Promise.resolve(onRunInlineFraudCheck(order, false)).catch(() => {});
  }, [mode, order, courierApiConfigured, fraudReport, checkingFraud, onRunInlineFraudCheck]);

  const showNotice = useCallback(
    (text: string, tone: 'success' | 'error' | 'warning' = 'success') => {
      setBannerFeedback({ text, tone });
      window.setTimeout(() => {
        setBannerFeedback((prev) => (prev?.text === text ? null : prev));
      }, 4200);
    },
    []
  );

  // --------------------------------------------------------------------------
  // Part 2: Atomic Order Lock, 30s Heartbeat, Instant Release & 5-Min Idle Auto-Release
  // --------------------------------------------------------------------------
  const activeOrderId = mode !== 'create' ? order?.id || '' : '';

  const activeLock = useMemo(
    () => (activeOrderId ? getOrderActiveLock(order, effectiveNowMs) : null),
    [activeOrderId, order, effectiveNowMs]
  );

  const isHeldByOther = Boolean(activeOrderId && activeLock && activeLock.staffId !== actor.staffId);
  const isLockedByMe = Boolean(activeOrderId && activeLock && activeLock.staffId === actor.staffId);
  const isReadOnly = Boolean(
    activeOrderId && (isHeldByOther || manualReadOnly || Boolean(evictedByName))
  );

  useEffect(() => {
    isLockedByMeRef.current = isLockedByMe;
    if (isLockedByMe) {
      wasHolderRef.current = true;
      setManualReadOnly(false);
      setEvictedByName(null);
    } else if (wasHolderRef.current && activeLock && activeLock.staffId !== actor.staffId) {
      // Lock was taken over by another staff member while we held it!
      wasHolderRef.current = false;
      setShowIdleModal(false);
      showIdleModalRef.current = false;
      setMode('view');
      setInlineAdjustKind(null);
      setIsEditDirty(false);
      setEvictedByName(activeLock.staffName || 'অন্য স্টাফ');
    }
  }, [isLockedByMe, activeLock, actor.staffId]);

  // Acquire lock on entry (unless explicitly opened in read-only mode) & release on leave/pagehide
  useEffect(() => {
    if (!activeOrderId) {
      wasHolderRef.current = false;
      return;
    }

    let unmounted = false;
    wasHolderRef.current = Boolean(isLockedByMeRef.current);

    if (!initialReadOnlyMode) {
      acquireOrderLock(activeOrderId, actor, {
        inEditMode: mode === 'edit',
        hasUnsavedChanges: isEditDirty,
        isHeartbeatRefresh: false,
      })
        .then((res) => {
          if (unmounted) return;
          if (res.acquired) {
            wasHolderRef.current = true;
            setManualReadOnly(false);
            lastActivityAtRef.current = Date.now();
          } else if (res.holder && res.holder.staffId !== actor.staffId) {
            wasHolderRef.current = false;
            setMode('view');
          }
        })
        .catch(() => {});
    }

    const handleLeaveRelease = () => {
      if (wasHolderRef.current || isLockedByMeRef.current) {
        wasHolderRef.current = false;
        isLockedByMeRef.current = false;
        releaseOrderLock(activeOrderId, actor, 'leave').catch(() => {});
      }
    };

    window.addEventListener('pagehide', handleLeaveRelease);
    window.addEventListener('beforeunload', handleLeaveRelease);

    return () => {
      unmounted = true;
      window.removeEventListener('pagehide', handleLeaveRelease);
      window.removeEventListener('beforeunload', handleLeaveRelease);
      handleLeaveRelease();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrderId, actor.staffId, initialReadOnlyMode]);

  // 30s heartbeat while holding lock (extends lockExpiresAt by +2 min)
  useEffect(() => {
    if (!activeOrderId || !isLockedByMe || showIdleModal) return;

    const refresh = () => {
      if (showIdleModalRef.current) return;
      acquireOrderLock(activeOrderId, actor, {
        inEditMode: mode === 'edit',
        hasUnsavedChanges: isEditDirty,
        isHeartbeatRefresh: true,
      }).catch(() => {});
    };

    const timer = window.setInterval(refresh, PRESENCE_HEARTBEAT_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeOrderId, isLockedByMe, showIdleModal, actor, mode, isEditDirty]);

  // 5-minute idle detector with 60-second confirmation popup -> auto-release lock
  useEffect(() => {
    if (!activeOrderId || !isLockedByMe) {
      setShowIdleModal(false);
      showIdleModalRef.current = false;
      return;
    }

    lastActivityAtRef.current = Date.now();

    const markActivity = () => {
      if (!showIdleModalRef.current) {
        lastActivityAtRef.current = Date.now();
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'mousemove',
      'keydown',
      'click',
      'touchstart',
      'input',
    ];
    events.forEach((evt) => window.addEventListener(evt, markActivity, { passive: true }));

    const intervalId = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityAtRef.current;
      if (elapsed >= ORDER_IDLE_WARNING_MS) {
        const remainingMs = ORDER_IDLE_WARNING_MS + ORDER_IDLE_GRACE_MS - elapsed;
        if (remainingMs <= 0) {
          showIdleModalRef.current = false;
          setShowIdleModal(false);
          wasHolderRef.current = false;
          isLockedByMeRef.current = false;
          setManualReadOnly(true);
          setMode('view');
          setInlineAdjustKind(null);
          setIsEditDirty(false);
          releaseOrderLock(activeOrderId, actor, 'idle_auto').catch(() => {});
        } else {
          showIdleModalRef.current = true;
          setShowIdleModal(true);
          setIdleCountdownSec(Math.max(1, Math.ceil(remainingMs / 1000)));
        }
      }
    }, 1_000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, markActivity));
      window.clearInterval(intervalId);
    };
  }, [activeOrderId, isLockedByMe, actor]);

  const handleStayWorking = async () => {
    lastActivityAtRef.current = Date.now();
    showIdleModalRef.current = false;
    setShowIdleModal(false);
    setIdleCountdownSec(Math.round(ORDER_IDLE_GRACE_MS / 1000));
    if (activeOrderId) {
      await acquireOrderLock(activeOrderId, actor, {
        inEditMode: mode === 'edit',
        hasUnsavedChanges: isEditDirty,
        isHeartbeatRefresh: true,
      }).catch(() => {});
    }
  };

  const handleReleaseMyLock = async () => {
    if (!activeOrderId || isReleasingLock) return;
    setIsReleasingLock(true);
    try {
      wasHolderRef.current = false;
      isLockedByMeRef.current = false;
      showIdleModalRef.current = false;
      setShowIdleModal(false);
      await releaseOrderLock(activeOrderId, actor, 'manual');
      onBack();
    } finally {
      setIsReleasingLock(false);
    }
  };

  const handleTakeOverExpiredOrForce = async (allowForce: boolean) => {
    if (!order) return;
    if (
      allowForce &&
      takeOverStep === 1 &&
      presenceRecord?.inEditMode &&
      presenceRecord?.hasUnsavedChanges
    ) {
      setTakeOverStep(2);
      return;
    }

    setIsTakingOver(true);
    try {
      const res = await forceOrExpiredTakeoverOrderLock(order.id, actor, {
        allowForceAsSuperAdmin: allowForce && isSuperAdmin,
      });
      if (!res.success) {
        showNotice(res.errorBn || 'টেকওভার করা যায়নি', 'error');
        return;
      }

      wasHolderRef.current = true;
      isLockedByMeRef.current = true;
      lastActivityAtRef.current = Date.now();
      setManualReadOnly(false);
      setEvictedByName(null);
      setTakeOverStep(0);

      if (res.previousHolder?.staffName) {
        const event = createTimelineEvent({
          status: order.orderStatus || 'Pending',
          eventType: 'takeover',
          note: `টেকওভার: ${res.previousHolder.staffName} → ${actor.staffName}`,
          staffName: actor.staffName,
          staffId: actor.staffId,
          staffRole: actor.staffRole,
        });
        await onUpdateOrder(order.id, {
          timeline: [...(order.timeline || []), event],
          orderVersion: (order.orderVersion || 0) + 1,
        });
      }

      showNotice('আপনি ম্যানেজ করছেন', 'success');
    } catch (err) {
      if (err instanceof OrderLockedError) {
        showNotice(err.message, 'error');
      } else {
        showNotice('টেকওভার করতে সমস্যা হয়েছে', 'error');
      }
    } finally {
      setIsTakingOver(false);
    }
  };

  // --------------------------------------------------------------------------
  // R14 Optimistic Concurrency Guard
  // --------------------------------------------------------------------------
  const assertNoConcurrencyConflict = useCallback(
    async (targetOrder: Order): Promise<boolean> => {
      const check = await checkOrderConcurrencyConflict(
        targetOrder.id,
        targetOrder.updatedAt,
        targetOrder.orderVersion
      );
      if (check.conflict) {
        setConflictDetected(true);
        showNotice(
          isBn
            ? 'এই অর্ডারটি ইতিমধ্যে আপডেট হয়েছে — পেজ রিফ্রেশ করুন'
            : 'This order was already updated — please refresh the page',
          'error'
        );
        return false;
      }
      setConflictDetected(false);
      return true;
    },
    [isBn, showNotice]
  );

  // --------------------------------------------------------------------------
  // Prev / Next Order Navigation (Section 12)
  // --------------------------------------------------------------------------
  const navIds = useMemo(() => {
    if (orderedListIds && orderedListIds.length > 0) return orderedListIds;
    return allOrders.map((o) => o.id);
  }, [orderedListIds, allOrders]);

  const currentIndex = order ? navIds.indexOf(order.id) : -1;
  const prevOrderObj =
    currentIndex > 0 ? allOrders.find((o) => o.id === navIds[currentIndex - 1]) || null : null;
  const nextOrderObj =
    currentIndex >= 0 && currentIndex < navIds.length - 1
      ? allOrders.find((o) => o.id === navIds[currentIndex + 1]) || null
      : null;

  // --------------------------------------------------------------------------
  // Intelligence Derivations (Section 11 & 12)
  // --------------------------------------------------------------------------
  const completenessIssues = useMemo(
    () => (order ? computeOrderCompleteness(order) : []),
    [order]
  );

  const editLocked = useMemo(
    () => (order ? isOrderEditLocked(order) : false),
    [order]
  );

  // --------------------------------------------------------------------------
  // Action Handlers
  // --------------------------------------------------------------------------

  // 1. State Machine Status Transition (R1–R15)
  const handleExecuteTransition = async (req: StatusTransitionRequest) => {
    if (!order || isReadOnly) return;

    const currentStage = normalizeCanonicalStage(order.orderStatus);
    const validation = validateOrderStatusTransition(order, req.targetStage as OrderStatus, {
      isSuperAdmin,
      isCorrectionOverride: req.isCorrection,
      note: req.note,
      canCancelOrder,
    });

    if (!validation.allowed) {
      showNotice(
        (isBn ? validation.reasonBn : validation.reason) || (isBn ? 'অনুমোদিত নয়।' : 'Not allowed.'),
        'error'
      );
      return;
    }

    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const fromLabel = getStageLabel(currentStage, isBn);
      const toLabel = getStageLabel(req.targetStage, isBn);
      const fin = computeOrderFinancials(order, settings);
      const effectiveCodMode =
        req.codMode ||
        (req.codCollected === true ? 'paid' : req.codCollected === false ? 'customer_due' : undefined);

      let noteSummary = req.note?.trim() || '';
      if (req.targetStage === 'Delivered' && effectiveCodMode) {
        const codNote =
          effectiveCodMode === 'paid'
            ? isBn
              ? 'সম্পূর্ণ টাকা হাতে পাওয়া গেছে (Paid)'
              : 'Full COD cash received in hand (Paid)'
            : effectiveCodMode === 'courier_held'
            ? isBn
              ? `টাকা ${order.courierName || 'কুরিয়ার'}-এর কাছে জমা আছে (${formatMoney(fin.dueAmount, true)})`
              : `COD money held by ${order.courierName || 'courier'} (${formatMoney(fin.dueAmount, false)})`
            : isBn
            ? `কাস্টমারের কাছে বকেয়া রাখা হয়েছে (${formatMoney(fin.dueAmount, true)})`
            : `Delivered with customer due open (${formatMoney(fin.dueAmount, false)})`;
        noteSummary = noteSummary ? `${noteSummary} · ${codNote}` : codNote;
      }
      if (req.targetStage === 'Returned' && req.returnDisposition) {
        const condNote =
          req.returnDisposition === 'restock'
            ? isBn
              ? 'ভালো অবস্থায় — স্টকে ফেরত'
              : 'Sellable — restocked'
            : isBn
            ? 'ক্ষতিগ্রস্ত — ড্যামেজ স্টকে'
            : 'Damaged — routed to damage log';
        noteSummary = noteSummary ? `${noteSummary} · ${condNote}` : condNote;
      }

      const event = createTimelineEvent({
        status: req.targetStage,
        eventType: req.isCorrection
          ? 'correction'
          : req.targetStage === 'Returned'
          ? 'return'
          : 'status',
        fromStatus: currentStage,
        toStatus: req.targetStage,
        note: noteSummary || `${fromLabel} → ${toLabel}`,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
        isCorrection: Boolean(req.isCorrection),
      });

      const extraUpdates: Partial<Order> = {
        orderVersion: (order.orderVersion || 0) + 1,
      };

      // R15: Track Hold previous stage & clear on resume
      if (req.targetStage === 'Hold') {
        extraUpdates.holdPreviousStatus = currentStage;
      } else if (currentStage === 'Hold') {
        extraUpdates.holdPreviousStatus = undefined;
      }

      if (req.targetStage === 'Returned') {
        const updatedItems = applyReturnReasonsToOrderItems(
          order,
          req.itemReturnReasons || {},
          req.returnReason || req.note
        );
        const resolvedSummary = summarizeReturnReasonsForOrder(
          updatedItems,
          req.returnReason || req.note
        );
        if (updatedItems.length > 0) {
          extraUpdates.items = updatedItems;
        }
        if (resolvedSummary) {
          extraUpdates.returnReason = resolvedSummary;
        }
      }

      // A10: Handle 3 COD collection outcomes cleanly on Delivered
      if (req.targetStage === 'Delivered' && effectiveCodMode) {
        const remainingAmount = Math.max(0, fin.totalAmount - fin.paidAmount);
        if (effectiveCodMode === 'paid') {
          extraUpdates.codCollectionState = 'paid';
          extraUpdates.courierHeldAmount = 0;
          extraUpdates.codSettled = true;
          extraUpdates.paymentStatus = 'Paid';
          extraUpdates.paidAmount = fin.totalAmount;
          extraUpdates.dueAmount = 0;
          if (remainingAmount > 0) {
            const existingRecords = getNormalizedPaymentRecords(order);
            const codRecord: OrderPaymentRecord = {
              id: `pay-${Date.now()}-cod`,
              type: 'payment',
              amount: remainingAmount,
              method: 'Cash on Delivery',
              note: isBn ? 'ডেলিভারিতে সম্পূর্ণ টাকা হাতে পাওয়া গেছে' : 'Full COD collected in hand on delivery',
              recordedBy: actor.staffName,
              recordedByRole: actor.staffRole,
              recordedAt: new Date().toISOString(),
            };
            extraUpdates.paymentRecords = [...existingRecords, codRecord];
          }
        } else if (effectiveCodMode === 'courier_held') {
          extraUpdates.codCollectionState = 'courier_held';
          extraUpdates.courierHeldAmount = remainingAmount;
          extraUpdates.codSettled = false;
          extraUpdates.paidAmount = fin.paidAmount;
          extraUpdates.dueAmount = 0;
          extraUpdates.paymentStatus = 'Pending';
        } else if (effectiveCodMode === 'customer_due') {
          extraUpdates.codCollectionState = 'customer_due';
          extraUpdates.courierHeldAmount = 0;
          extraUpdates.codSettled = false;
          extraUpdates.paidAmount = fin.paidAmount;
          extraUpdates.dueAmount = remainingAmount;
          extraUpdates.paymentStatus = fin.paidAmount > 0 ? 'Partially Paid' : 'Unpaid';
        }
      }

      await onUpdateOrderStatus(
        order.id,
        req.targetStage as OrderStatus,
        order.courierName,
        order.trackingNumber,
        { id: actor.staffId, name: actor.staffName, role: actor.staffRole },
        req.note || undefined,
        order.trackingUrl,
        {
          returnDisposition: req.returnDisposition,
          codCollected: effectiveCodMode ? effectiveCodMode === 'paid' : req.codCollected,
          preservePayment: req.targetStage === 'Returned' || req.targetStage === 'Cancelled',
          timelineEvent: event,
          extraUpdates,
        }
      );

      // A10: Sync "courier_held" into shared Courier Khata ledger so settling in Courier Khata auto-settles this order
      if (req.targetStage === 'Delivered' && effectiveCodMode === 'courier_held' && settings && onUpdateSettings) {
        const existingKhata = settings.courierKhataData || {
          profiles: {},
          orderLedgerMap: {},
          settlements: [],
          customCouriers: [],
        };
        const existingEntry = existingKhata.orderLedgerMap?.[order.id] || {};
        await onUpdateSettings({
          ...settings,
          courierKhataData: {
            ...existingKhata,
            orderLedgerMap: {
              ...(existingKhata.orderLedgerMap || {}),
              [order.id]: {
                ...existingEntry,
                codSettled: false,
                updatedAt: new Date().toISOString(),
              },
            },
          },
        });
      }

      showNotice(
        isBn
          ? `স্ট্যাটাস পরিবর্তন হয়েছে: ${toLabel}`
          : `Status updated to ${toLabel}`,
        'success'
      );
    } finally {
      setIsBusy(false);
    }
  };

  // 2. Inline Delivery Charge / Discount / Final Total Adjustment (Section 8)
  const handleInlineAdjustSave = async (res: InlineAdjustResult) => {
    if (!order || isReadOnly) return;
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const fin = computeOrderFinancials(order);
      let nextDelivery = fin.deliveryCharge;
      let nextDiscount = fin.discount;
      let nextTotal = fin.totalAmount;
      let diffLabel = '';

      if (res.kind === 'delivery') {
        nextDelivery = res.newValue;
        nextTotal = Math.max(0, fin.subtotal + nextDelivery - nextDiscount);
        diffLabel = isBn
          ? `ডেলিভারি চার্জ: ${formatMoney(fin.deliveryCharge, true)} → ${formatMoney(nextDelivery, true)}`
          : `Delivery charge: ৳${fin.deliveryCharge} → ৳${nextDelivery}`;
      } else if (res.kind === 'discount') {
        nextDiscount = Math.min(res.newValue, fin.subtotal + fin.deliveryCharge);
        nextTotal = Math.max(0, fin.subtotal + nextDelivery - nextDiscount);
        diffLabel = isBn
          ? `ডিসকাউন্ট: ${formatMoney(fin.discount, true)} → ${formatMoney(nextDiscount, true)}`
          : `Discount: ৳${fin.discount} → ৳${nextDiscount}`;
      } else {
        nextTotal = res.newValue;
        nextDiscount = Math.max(0, fin.subtotal + nextDelivery - nextTotal);
        diffLabel = isBn
          ? `সর্বমোট মূল্য: ${formatMoney(fin.totalAmount, true)} → ${formatMoney(nextTotal, true)}`
          : `Final total: ৳${fin.totalAmount} → ৳${nextTotal}`;
      }

      const nextDue = Math.max(0, nextTotal - fin.paidAmount);
      const nextPaymentStatus: Order['paymentStatus'] =
        fin.paidAmount >= nextTotal && nextTotal > 0
          ? 'Paid'
          : fin.paidAmount > 0
          ? 'Partially Paid'
          : 'Unpaid';

      const event = createTimelineEvent({
        status: order.orderStatus || 'Pending',
        eventType: res.kind === 'discount' ? 'discount' : 'adjustment',
        note: res.note,
        diffSummary: diffLabel,
        amount: res.newValue,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      const updates: Partial<Order> = {
        subtotal: fin.subtotal,
        deliveryCharge: nextDelivery,
        discount: nextDiscount,
        discountAmount: nextDiscount,
        totalAmount: nextTotal,
        dueAmount: nextDue,
        paymentStatus: nextPaymentStatus,
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      };

      if (res.kind === 'delivery') {
        updates.deliveryChargeSource = isBn ? 'ম্যানুয়াল পরিবর্তন' : 'Manual override';
      }
      if (res.kind === 'discount') {
        updates.discountReason = res.note;
        if (res.couponCode !== undefined) {
          updates.couponCode = res.couponCode;
        }
      }

      await onUpdateOrder(order.id, updates);
      setInlineAdjustKind(null);
      showNotice(isBn ? 'হিসাব সফলভাবে হালনাগাদ হয়েছে।' : 'Order financials updated.', 'success');
    } finally {
      setIsBusy(false);
    }
  };

  // 3. + Payment Flow (Section 5 & 12 & R12)
  const handleRecordPayment = async (payload: RecordPaymentPayload) => {
    if (!order || isReadOnly) return;
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const fin = computeOrderFinancials(order);
      const existingRecords = getNormalizedPaymentRecords(order);
      const nowISO = new Date().toISOString();

      const newRecord: OrderPaymentRecord = {
        id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'payment',
        amount: payload.amount,
        method: payload.method,
        senderNumber: payload.senderNumber,
        transactionId: payload.transactionId,
        note: payload.note,
        recordedBy: actor.staffName,
        recordedByRole: actor.staffRole,
        recordedAt: nowISO,
      };

      const nextPaid = fin.paidAmount + payload.amount;
      const nextDue = Math.max(0, fin.totalAmount - nextPaid);
      const nextPaymentStatus: Order['paymentStatus'] =
        nextPaid >= fin.totalAmount && fin.totalAmount > 0
          ? 'Paid'
          : nextPaid > 0
          ? 'Partially Paid'
          : 'Unpaid';

      const event = createTimelineEvent({
        status: order.orderStatus || 'Pending',
        eventType: 'payment',
        amount: payload.amount,
        note: [
          `${payload.method}`,
          payload.transactionId ? `TrxID: ${payload.transactionId}` : '',
          payload.senderNumber ? `(${payload.senderNumber})` : '',
          payload.note || '',
        ]
          .filter(Boolean)
          .join(' · '),
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      await onUpdateOrder(order.id, {
        paidAmount: nextPaid,
        dueAmount: nextDue,
        paymentStatus: nextPaymentStatus,
        paymentVerifiedAt: nowISO,
        paymentMethod: order.paymentMethod || payload.method,
        senderMobileNumber: payload.senderNumber || order.senderMobileNumber,
        transactionId: payload.transactionId || order.transactionId,
        paymentRecords: [...existingRecords, newRecord],
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });

      showNotice(
        isBn
          ? `${formatMoney(payload.amount, true)} পেমেন্ট সংরক্ষিত হয়েছে।`
          : `Payment of ৳${payload.amount} recorded.`,
        'success'
      );
    } finally {
      setIsBusy(false);
    }
  };

  // 4. R13 Refund Recording Flow (Section 5 & 13)
  const handleRecordRefund = async (payload: RecordRefundPayload) => {
    if (!order || isReadOnly) return;
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const fin = computeOrderFinancials(order);
      const existingRecords = getNormalizedPaymentRecords(order);
      const nowISO = new Date().toISOString();

      const newRecord: OrderPaymentRecord = {
        id: `ref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'refund',
        amount: payload.amount,
        method: payload.method,
        note: payload.note,
        recordedBy: actor.staffName,
        recordedByRole: actor.staffRole,
        recordedAt: nowISO,
      };

      const nextRefunded = fin.refundedAmount + payload.amount;
      const isFullyRefunded = nextRefunded >= fin.paidAmount && fin.paidAmount > 0;

      const event = createTimelineEvent({
        status: order.orderStatus || 'Returned',
        eventType: 'refund',
        amount: payload.amount,
        note: `${payload.method} · ${payload.note}`,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      await onUpdateOrder(order.id, {
        refundedAmount: nextRefunded,
        paymentStatus: isFullyRefunded ? 'Refunded' : order.paymentStatus,
        paymentRecords: [...existingRecords, newRecord],
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });

      showNotice(
        isBn
          ? `${formatMoney(payload.amount, true)} রিফান্ড নথিভুক্ত হয়েছে।`
          : `Refund of ৳${payload.amount} recorded.`,
        'success'
      );
    } finally {
      setIsBusy(false);
    }
  };

  // 5. Shared Call Log (Part 3.1)
  const handleQuickCallOutcome = async (outcome: QuickCallOutcome) => {
    if (!order || isReadOnly) return;
    const outcomeLabelBn: Record<QuickCallOutcome, string> = {
      called_confirmed: 'কনফার্ম হয়েছে',
      no_answer: 'ধরেনি',
      switched_off: 'ফোন বন্ধ',
      wrong_number: 'ভুল নম্বর',
    };
    const labelText = outcomeLabelBn[outcome];
    const nowISO = new Date().toISOString();
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const existingLogs: OrderCallLogEntry[] = Array.isArray(order.callLogs)
        ? [...order.callLogs]
        : [];
      const newEntry: OrderCallLogEntry = {
        id: `call-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        staffId: actor.staffId,
        staffName: actor.staffName,
        staffRole: actor.staffRole,
        outcome,
        outcomeLabelBn: labelText,
        timestamp: nowISO,
      };
      const nextLogs = [...existingLogs, newEntry].slice(-50);
      const nextNoAnswerCount = nextLogs.filter((c) => c.outcome === 'no_answer').length;

      const event = createTimelineEvent({
        status: order.orderStatus || 'Pending',
        eventType: 'call_log',
        note: `কল লগ: ${labelText}`,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      await onUpdateOrder(order.id, {
        callLogs: nextLogs,
        lastCallByStaffId: actor.staffId,
        lastCallByStaffName: actor.staffName,
        lastCallAt: nowISO,
        lastCallOutcome: outcome,
        noAnswerCount: nextNoAnswerCount,
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });
      showNotice(`কল লগ: ${labelText}`, 'success');
    } catch (err) {
      if (err instanceof OrderLockedError) {
        showNotice(err.message, 'error');
      }
    } finally {
      setIsBusy(false);
    }
  };

  // A1: Inline Customer Info Edit (updates ONLY this order + writes masked-phone diff to timeline)
  const handleSaveInlineCustomerInfo = async (payload: InlineCustomerInfoPayload) => {
    if (!order || isReadOnly) return;
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const proposedUpdates: Partial<Order> = {
        customerName: payload.customerName,
        deliveryName: payload.customerName,
        customerMobile: payload.customerMobile,
        deliveryMobile: payload.customerMobile,
        phone: payload.customerMobile,
        mobile: payload.customerMobile,
        customerEmail: payload.customerEmail,
        fullAddress: payload.fullAddress,
        deliveryAddress: payload.fullAddress,
        shippingAddress: payload.fullAddress,
        address: payload.fullAddress,
      };

      const diffLines = buildOrderEditDiffSummary(order, proposedUpdates);
      const diffSummary = diffLines.join(' · ');

      const event = createTimelineEvent({
        status: order.orderStatus || 'Pending',
        eventType: 'edit',
        note: isBn ? 'গ্রাহকের তথ্য হালনাগাদ করা হয়েছে' : 'Customer details updated',
        diffSummary,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      await onUpdateOrder(order.id, {
        ...proposedUpdates,
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });
      showNotice(isBn ? 'গ্রাহকের তথ্য সংরক্ষিত হয়েছে।' : 'Customer info saved.', 'success');
    } finally {
      setIsBusy(false);
    }
  };

  // A3: Save Delivery Note onto Order (printed on Packing Slip)
  const handleSaveDeliveryNote = async (note: string) => {
    if (!order || isReadOnly) return;
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const trimmed = note.trim();
      const event = createTimelineEvent({
        status: order.orderStatus || 'Pending',
        eventType: 'note',
        note: trimmed
          ? isBn
            ? `ডেলিভারি নোট আপডেট: ${trimmed}`
            : `Delivery note updated: ${trimmed}`
          : isBn
          ? 'ডেলিভারি নোট মুছে ফেলা হয়েছে'
          : 'Delivery note cleared',
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      await onUpdateOrder(order.id, {
        deliveryNote: trimmed,
        deliveryInstructions: trimmed,
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });
      showNotice(isBn ? 'ডেলিভারি নোট সংরক্ষিত হয়েছে।' : 'Delivery note saved.', 'success');
    } finally {
      setIsBusy(false);
    }
  };

  // A4: Send / Retry Consignment via unified executeCourierBookingForOrder helper
  const handleSendConsignmentToCourier = async (
    overrideCourierName?: string
  ): Promise<{
    success: boolean;
    trackingCode?: string;
    message?: string;
  }> => {
    if (!order || isReadOnly) {
      return { success: false, message: 'অর্ডারটি বর্তমানে সম্পাদনাযোগ্য নয়।' };
    }
    const targetCourier =
      overrideCourierName || order.courierName || order.courierBookingFailedCourier || '';
    const registryEntry = getCourierRegistryEntry(targetCourier, settings);
    const hubCustomMatch = !registryEntry
      ? hubCustomCouriers.find((c) => c.name.toLowerCase() === targetCourier.trim().toLowerCase())
      : null;
    const resolvedCourierId = registryEntry?.id || hubCustomMatch?.id || '';
    if (!resolvedCourierId) {
      return { success: false, message: 'প্রথমে কুরিয়ার নির্ধারণ করুন।' };
    }
    const ok = await assertNoConcurrencyConflict(order);
    if (!ok) {
      return { success: false, message: 'অর্ডারটি ইতিমধ্যে পরিবর্তিত হয়েছে — রিফ্রেশ করুন।' };
    }

    const authHeaders = await buildStaffAuthHeaders({});
    const res = await executeCourierBookingForOrder({
      order,
      courierIdOrName: resolvedCourierId,
      settings,
      hubStatusMap,
      authHeaders,
      actor,
    });

    if (Object.keys(res.orderUpdates).length > 0) {
      await onUpdateOrder(order.id, res.orderUpdates);
    }

    if (res.success) {
      showNotice(
        isBn
          ? `${res.courierName}-এ বুকিং সম্পন্ন (${res.trackingNumber})`
          : `Booked with ${res.courierName} (${res.trackingNumber})`,
        'success'
      );
      return {
        success: true,
        trackingCode: res.trackingNumber,
        message: `${res.courierName}-এ বুকিং সম্পন্ন · ট্র্যাকিং: ${res.trackingNumber}`,
      };
    }

    showNotice(res.errorReason || 'কুরিয়ারে বুকিং ব্যর্থ হয়েছে।', 'error');
    return {
      success: false,
      message: res.errorReason || 'কুরিয়ারে কনসাইনমেন্ট পাঠানো যায়নি।',
    };
  };

  // A10: Collect Customer Due on Delivered Order (clears বকেয়া + appends timeline entry)
  const handleCollectCustomerDue = async () => {
    if (!order || isReadOnly) return;
    const fin = computeOrderFinancials(order, settings);
    const dueToCollect = fin.customerDueAmount > 0 ? fin.customerDueAmount : fin.dueAmount;
    if (dueToCollect <= 0) return;

    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const nowISO = new Date().toISOString();
      const existingRecords = getNormalizedPaymentRecords(order);
      const paymentRecord: OrderPaymentRecord = {
        id: `pay-${Date.now()}-due`,
        type: 'payment',
        amount: dueToCollect,
        method: 'Cash on Delivery',
        note: isBn ? 'ডেলিভার্ড অর্ডারের বকেয়া সংগ্রহ করা হয়েছে' : 'Collected remaining customer due',
        recordedBy: actor.staffName,
        recordedByRole: actor.staffRole,
        recordedAt: nowISO,
      };

      const event = createTimelineEvent({
        status: order.orderStatus || 'Delivered',
        eventType: 'payment',
        amount: dueToCollect,
        note: isBn
          ? `বকেয়া সংগ্রহ করা হয়েছে: ${formatMoney(dueToCollect, true)}`
          : `Customer due collected: ${formatMoney(dueToCollect, false)}`,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      await onUpdateOrder(order.id, {
        paidAmount: fin.totalAmount,
        dueAmount: 0,
        paymentStatus: 'Paid',
        codCollectionState: 'paid',
        courierHeldAmount: 0,
        codSettled: true,
        paymentVerifiedAt: nowISO,
        paymentRecords: [...existingRecords, paymentRecord],
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });

      showNotice(
        isBn
          ? `বকেয়া ${formatMoney(dueToCollect, true)} সংগ্রহ সম্পন্ন হয়েছে।`
          : `Collected ${formatMoney(dueToCollect, false)} due.`,
        'success'
      );
    } finally {
      setIsBusy(false);
    }
  };

  // 6. Add Internal Note (Section 7 — immutable)
  const handleAddNote = async (noteText: string) => {
    if (!order || isReadOnly) return;
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const nowISO = new Date().toISOString();
      const event = createTimelineEvent({
        status: order.orderStatus || 'Pending',
        eventType: 'note',
        note: noteText,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      const noteEntry = {
        id: `note-${Date.now()}`,
        note: noteText,
        authorName: actor.staffName,
        authorRole: actor.staffRole,
        createdAt: nowISO,
      };

      await onUpdateOrder(order.id, {
        adminNotes: noteText,
        internalNotesList: [noteEntry, ...(order.internalNotesList || [])],
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });

      showNotice(isBn ? 'অভ্যন্তরীণ নোট সংরক্ষিত হয়েছে।' : 'Internal note saved.', 'success');
    } finally {
      setIsBusy(false);
    }
  };

  // A6: Inline Fraud Check (NEVER opens popup, NEVER writes to Order Timeline)
  const handleRunFraudCheck = async () => {
    if (!order) return;
    if (onRunInlineFraudCheck) {
      await onRunInlineFraudCheck(order, true);
    } else {
      await onCheckCourier(order);
    }
  };

  // 9. Edit Mode Save (Section 9)
  const handleEditSave = async (payload: EditCreateSavePayload) => {
    if (!order || isReadOnly) return;
    setIsBusy(true);
    try {
      const ok = await assertNoConcurrencyConflict(order);
      if (!ok) return;

      const fin = computeOrderFinancials(order);
      const nextDue = Math.max(0, payload.totalAmount - fin.paidAmount);
      const nextPaymentStatus: Order['paymentStatus'] =
        fin.paidAmount >= payload.totalAmount && payload.totalAmount > 0
          ? 'Paid'
          : fin.paidAmount > 0
          ? 'Partially Paid'
          : 'Unpaid';

      const proposedUpdates: Partial<Order> = {
        customerName: payload.customerName,
        deliveryName: payload.customerName,
        customerMobile: payload.customerMobile,
        deliveryMobile: payload.customerMobile,
        phone: payload.customerMobile,
        customerEmail: payload.customerEmail || order.customerEmail || '',
        fullAddress: payload.fullAddress,
        deliveryAddress: payload.fullAddress,
        address: payload.fullAddress,
        division: payload.division,
        district: payload.district,
        upazila: payload.upazila,
        area: payload.area,
        deliveryInstructions: payload.deliveryInstructions,
        items: payload.items,
        subtotal: payload.subtotal,
        deliveryCharge: payload.deliveryCharge,
        discount: payload.discount,
        discountAmount: payload.discount,
        discountReason: payload.discountReason || order.discountReason,
        totalAmount: payload.totalAmount,
        dueAmount: nextDue,
        paymentStatus: nextPaymentStatus,
        paymentMethod: payload.paymentMethod,
        orderSourceChannel: payload.orderSourceChannel ?? order.orderSourceChannel,
        orderSourceCustomText: payload.orderSourceCustomText ?? order.orderSourceCustomText,
      };

      const diffLines = buildOrderEditDiffSummary(order, proposedUpdates);
      const diffSummary = diffLines.join(' · ');

      const event = createTimelineEvent({
        status: order.orderStatus || 'Pending',
        eventType: 'edit',
        note: isBn ? 'অর্ডার তথ্য এডিট করা হয়েছে' : 'Order details edited',
        diffSummary,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      await onUpdateOrder(order.id, {
        ...proposedUpdates,
        timeline: [...(order.timeline || []), event],
        orderVersion: (order.orderVersion || 0) + 1,
      });

      setIsEditDirty(false);
      setMode('view');
      showNotice(isBn ? 'অর্ডার পরিবর্তন সংরক্ষিত হয়েছে।' : 'Order changes saved.', 'success');
    } finally {
      setIsBusy(false);
    }
  };

  // 10. Manual Order Creation Save (Section 10 + R5 Re-order)
  const handleCreateSave = async (payload: EditCreateSavePayload) => {
    if (!onAddOrder) return;
    setIsBusy(true);
    try {
      const nowISO = new Date().toISOString();
      const advancePaid = Math.max(0, Number(payload.advancePaid || 0));
      const dueAmount = Math.max(0, payload.totalAmount - advancePaid);
      const paymentStatus: Order['paymentStatus'] =
        advancePaid >= payload.totalAmount && payload.totalAmount > 0
          ? 'Paid'
          : advancePaid > 0
          ? 'Partially Paid'
          : 'Unpaid';

      const initialStatus: OrderStatus = payload.initialStatus || 'Confirmed';

      const paymentRecords: OrderPaymentRecord[] =
        advancePaid > 0
          ? [
              {
                id: `pay-${Date.now()}-adv`,
                type: 'payment',
                amount: advancePaid,
                method: payload.paymentMethod,
                senderNumber: payload.senderMobileNumber,
                transactionId: payload.transactionId,
                note: isBn ? 'অর্ডার তৈরির সময় অগ্রিম পেমেন্ট' : 'Advance payment on order creation',
                recordedBy: actor.staffName,
                recordedByRole: actor.staffRole,
                recordedAt: nowISO,
              },
            ]
          : [];

      const sourceNote =
        payload.orderSourceChannel === 'other' && payload.orderSourceCustomText
          ? `${payload.orderSourceCustomText}`
          : payload.orderSourceChannel || 'phone_call';

      const isFromIncompleteLead = Boolean(reorderSource && String(reorderSource.id || '').startsWith('inc'));
      const createdEvent = createTimelineEvent({
        status: initialStatus,
        eventType: 'created',
        note: reorderSource
          ? isFromIncompleteLead
            ? isBn
              ? `অসম্পূর্ণ অর্ডার লিড থেকে তৈরি করা হয়েছে · উৎস: ${sourceNote}`
              : `Created from Incomplete Order lead · Source: ${sourceNote}`
            : isBn
            ? `ম্যানুয়ালি রি-অর্ডার তৈরি করা হয়েছে (#${reorderSource.id} থেকে) · উৎস: ${sourceNote}`
            : `Manually re-ordered from #${reorderSource.id} · Source: ${sourceNote}`
          : isBn
          ? `ম্যানুয়ালি তৈরি করা হয়েছে · উৎস: ${sourceNote}`
          : `Manually created · Source: ${sourceNote}`,
        staffName: actor.staffName,
        staffId: actor.staffId,
        staffRole: actor.staffRole,
      });

      const hasPrefillLandingOrigin = Boolean(reorderSource?.landingPageId || reorderSource?.landingPageSlug);
      const newOrder: Order = {
        id: 'KB-PENDING',
        orderNumber: '',
        customerId: `guest-${payload.customerMobile.replace(/\D/g, '') || Date.now()}`,
        customerName: payload.customerName,
        deliveryName: payload.customerName,
        customerMobile: payload.customerMobile,
        deliveryMobile: payload.customerMobile,
        phone: payload.customerMobile,
        customerEmail: payload.customerEmail || '',
        fullAddress: payload.fullAddress,
        deliveryAddress: payload.fullAddress,
        address: payload.fullAddress,
        division: payload.division,
        district: payload.district,
        upazila: payload.upazila,
        area: payload.area,
        deliveryInstructions: payload.deliveryInstructions,
        items: payload.items,
        subtotal: payload.subtotal,
        deliveryCharge: payload.deliveryCharge,
        discount: payload.discount,
        discountAmount: payload.discount,
        discountReason: payload.discountReason,
        totalAmount: payload.totalAmount,
        paidAmount: advancePaid,
        dueAmount,
        paymentStatus,
        paymentMethod: payload.paymentMethod,
        senderMobileNumber: payload.senderMobileNumber,
        transactionId: payload.transactionId,
        paymentRecords,
        orderStatus: initialStatus,
        orderSource: hasPrefillLandingOrigin ? 'landing_page' : 'manual',
        ...(hasPrefillLandingOrigin
          ? {
              landingPageId: reorderSource?.landingPageId,
              landingPageSlug: reorderSource?.landingPageSlug,
              landingPageName: reorderSource?.landingPageName,
              source: reorderSource?.landingPageName || 'Landing Page',
            }
          : {}),
        orderSourceChannel: payload.orderSourceChannel,
        orderSourceCustomText: payload.orderSourceCustomText,
        createdByStaffId: actor.staffId,
        createdByStaffName: actor.staffName,
        createdByStaffRole: actor.staffRole,
        handledByStaffId: actor.staffId,
        handledByStaffName: actor.staffName,
        handledByStaffRole: actor.staffRole,
        confirmedByStaffId: initialStatus === 'Confirmed' ? actor.staffId : undefined,
        confirmedByStaffName: initialStatus === 'Confirmed' ? actor.staffName : undefined,
        confirmedByStaffRole: initialStatus === 'Confirmed' ? actor.staffRole : undefined,
        confirmedAt: initialStatus === 'Confirmed' ? nowISO : undefined,
        timeline: [createdEvent],
        createdAt: nowISO,
        updatedAt: nowISO,
        orderVersion: 1,
        isV2Order: true,
        stockLifecycleState: 'reserved',
      };

      const saved = await onAddOrder(newOrder);
      setIsEditDirty(false);
      setReorderSource(null);
      if (saved && saved.id) {
        onSelectOrder(saved);
        setMode('view');
        showNotice(
          isBn
            ? `নতুন অর্ডার #${saved.id} সফলভাবে তৈরি হয়েছে।`
            : `Order #${saved.id} created successfully.`,
          'success'
        );
      } else {
        onBack();
      }
    } finally {
      setIsBusy(false);
    }
  };

  // --------------------------------------------------------------------------
  // Mobile Sticky Bottom Action Bar Primary Action (Section 12)
  // --------------------------------------------------------------------------
  const mobileNextTransition = useMemo(() => {
    if (!order || isReadOnly || !canChangeStatus) return null;
    const transitions = getAllowedOrderTransitions(order, {
      role: currentRole,
      canChangeStatus,
      canCancelOrder,
      isSuperAdmin,
    });
    return transitions.find((t) => t.tone === 'primary' && !t.disabled) || null;
  }, [order, isReadOnly, canChangeStatus, canCancelOrder, currentRole, isSuperAdmin]);

  // --------------------------------------------------------------------------
  // Render: Create or Edit Mode on THIS SAME page (Sections 9 & 10)
  // --------------------------------------------------------------------------
  if (mode === 'create' || (mode === 'edit' && order)) {
    return (
      <div className="min-h-full bg-[#FFF9EC] rounded-2xl p-3 sm:p-5 overflow-x-clip">
        <div className="max-w-5xl mx-auto space-y-4">
          {conflictDetected && (
            <div className="rounded-xl bg-rose-50 border border-rose-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-rose-800">
              <span className="inline-flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {isBn
                  ? 'এই অর্ডারটি ইতিমধ্যে আপডেট হয়েছে — পেজ রিফ্রেশ করুন'
                  : 'This order was already updated — please refresh'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setConflictDetected(false);
                  onRefreshOrder?.();
                  setMode('view');
                }}
                className="px-3 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {isBn ? 'রিফ্রেশ করুন' : 'Refresh'}
              </button>
            </div>
          )}

          <OrderEditCreateForm
            mode={mode === 'create' ? 'create' : 'edit'}
            initialOrder={mode === 'edit' ? order : null}
            prefillOrder={mode === 'create' ? reorderSource : null}
            products={products}
            allOrders={allOrders}
            deliveryZones={deliveryZones}
            settings={settings}
            isSaving={isBusy}
            isBn={isBn}
            onDirtyChange={setIsEditDirty}
            onCancel={() => {
              setIsEditDirty(false);
              if (mode === 'create') {
                if (order) {
                  setReorderSource(null);
                  setMode('view');
                } else {
                  onBack();
                }
              } else {
                setMode('view');
              }
            }}
            onSubmit={mode === 'create' ? handleCreateSave : handleEditSave}
          />
        </div>
      </div>
    );
  }

  // Fallback if no order loaded
  if (!order) {
    return (
      <div className="bg-[#FFF9EC] rounded-2xl p-8 text-center space-y-3 border border-[#EAE0C8]">
        <p className="text-sm font-bold text-slate-700">
          {isBn ? 'অর্ডারটি খুঁজে পাওয়া যায়নি।' : 'Order not found.'}
        </p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
        >
          {isBn ? 'তালিকায় ফিরুন' : 'Back to Orders'}
        </button>
      </div>
    );
  }

  // Phone helpers for Mobile Sticky Bottom Bar
  const rawPhone = order.deliveryMobile || order.customerMobile || order.phone || '';
  const cleanPhone = normalizeBDPhoneNumber(rawPhone) || rawPhone.trim();
  const waPhone = cleanPhone.startsWith('0')
    ? `88${cleanPhone}`
    : cleanPhone.startsWith('880')
    ? cleanPhone
    : cleanPhone;

  const hasTrackingId = Boolean((order.trackingNumber || order.courierConsignmentId || '').trim());
  const canonicalStage = normalizeCanonicalStage(order.orderStatus);
  const canMobileBookCourier =
    (canEditOrder || canChangeStatus) &&
    !isReadOnly &&
    canonicalStage !== 'Cancelled' &&
    canonicalStage !== 'Returned' &&
    canonicalStage !== 'Delivered' &&
    !hasTrackingId;

  return (
    <div className="min-h-full bg-[#FFF9EC] rounded-2xl pb-28 md:pb-8 overflow-x-clip">
      {/* Top Floating Toast Feedback */}
      {bannerFeedback && (
        <div
          role="status"
          className={`fixed bottom-24 md:bottom-5 right-4 z-[170] max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-xl shadow-lg border text-xs font-bold flex items-center gap-2 print:hidden ${
            bannerFeedback.tone === 'error'
              ? 'bg-rose-700 text-white border-rose-600'
              : bannerFeedback.tone === 'warning'
              ? 'bg-[#F2A007] text-slate-950 border-amber-500'
              : 'bg-[#0F766E] text-white border-teal-700'
          }`}
        >
          {bannerFeedback.tone === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span className="truncate">{bannerFeedback.text}</span>
        </div>
      )}

      {/* SECTION 1: FULL-WIDTH STICKY HEADER BAND */}
      <div className="px-3 sm:px-5 lg:px-6 pt-2 sm:pt-3">
        <div className="max-w-[1440px] mx-auto">
          <OrderDetailHeader
            order={order}
            settings={settings}
            currentRole={currentRole}
            isSuperAdmin={isSuperAdmin}
            canEditOrder={canEditOrder}
            canChangeStatus={canChangeStatus}
            canCancelOrder={canCancelOrder}
            canManageDelivery={canEditOrder || canChangeStatus}
            isReadOnly={isReadOnly}
            isBusy={isBusy}
            isBn={isBn}
            hasPrevOrder={Boolean(prevOrderObj)}
            hasNextOrder={Boolean(nextOrderObj)}
            onBack={onBack}
            onPrevOrder={() => prevOrderObj && onSelectOrder(prevOrderObj)}
            onNextOrder={() => nextOrderObj && onSelectOrder(nextOrderObj)}
            onEnterEditMode={() => {
              if (!isReadOnly && canEditOrder && !editLocked) {
                setMode('edit');
              }
            }}
            onReorder={() => {
              setReorderSource(order);
              setMode('create');
            }}
            onOpenCourierBooking={() => onOpenCourierBooking(order)}
            onPrintInvoice={() => setPrintPreviewType('invoice')}
            onPrintOrderReceipt={() => setPrintPreviewType('order_receipt')}
            onPrintHalfInvoice={() => setPrintPreviewType('half_invoice')}
            onPrintPackingSlip={() => setPrintPreviewType('packing_slip')}
            onPrintShippingLabel={() => setPrintPreviewType('shipping_label')}
            onPrintThermalReceipt={() => setPrintPreviewType('thermal_receipt')}
            onDownloadPdf={() => setPrintPreviewType('invoice')}
            onExecuteTransition={handleExecuteTransition}
          />
        </div>
      </div>

      {/* MAIN BODY CONTAINER (max-w-1440px, zero empty valleys on desktop, 2-col rail on tablet, exact §3 order on mobile) */}
      <div className="px-3 sm:px-5 lg:px-6 pt-4 sm:pt-5 space-y-4 sm:space-y-5 max-w-[1440px] mx-auto">
        {/* OWN ACTIVE LOCK BAR: Green pill + Release button */}
        {isLockedByMe && !isReadOnly && (
          <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-600 text-white text-xs font-extrabold shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
              <span>আপনি ম্যানেজ করছেন</span>
            </span>
            <button
              type="button"
              disabled={isReleasingLock}
              onClick={handleReleaseMyLock}
              className="min-h-[36px] px-3.5 rounded-full bg-white hover:bg-[#FFF9EC] text-[#0F766E] border border-[#0F766E]/40 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>লক ছাড়ুন</span>
            </button>
          </div>
        )}

        {/* EVICTION BANNER */}
        {evictedByName && (
          <div className="rounded-2xl bg-rose-50 border border-rose-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-rose-900 print:hidden">
            <span className="inline-flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{`অর্ডারটি ${evictedByName} টেকওভার করেছেন`}</span>
            </span>
            <button
              type="button"
              onClick={() => setEvictedByName(null)}
              className="p-1 rounded-lg hover:bg-rose-100 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* READ-ONLY LOCKED BY ANOTHER STAFF BANNER */}
        {isHeldByOther && activeLock && (
          <div className="rounded-2xl bg-[#FFF9EC] border-2 border-[#F2A007] p-3.5 sm:p-4 space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#F2A007]/20 text-amber-900 flex items-center justify-center shrink-0">
                  <Lock className="w-4 h-4" />
                </span>
                <p className="text-xs sm:text-sm font-extrabold text-slate-900 break-words">
                  {`🔒 ${activeLock.staffName} ম্যানেজ করছেন — আপনি শুধু দেখছেন`}
                </p>
              </div>

              {isSuperAdmin && takeOverStep === 0 && (
                <button
                  type="button"
                  onClick={() => setTakeOverStep(1)}
                  className="min-h-[38px] px-3.5 rounded-full bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>জোর করে টেকওভার</span>
                </button>
              )}
            </div>

            {isSuperAdmin && takeOverStep > 0 && (
              <div className="rounded-xl bg-white border border-rose-200 p-3 space-y-2.5">
                <p className="text-xs font-bold text-slate-900">
                  {takeOverStep === 1
                    ? `${activeLock.staffName}-এর কাছ থেকে জোর করে টেকওভার করবেন?`
                    : `${activeLock.staffName} এডিট মোডে আছেন — তবুও জোর করে টেকওভার করবেন?`}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isTakingOver}
                    onClick={() => handleTakeOverExpiredOrForce(true)}
                    className="min-h-[36px] px-3.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isTakingOver ? '...' : 'নিশ্চিত করুন'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTakeOverStep(0)}
                    className="min-h-[36px] px-3.5 rounded-full border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* EXPIRED / FREE LOCK TAKEOVER BAR (when viewer opened read-only and holder went offline > 2m or released) */}
        {manualReadOnly && !activeLock && !evictedByName && (
          <div className="rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 print:hidden">
            <span className="text-xs sm:text-sm font-bold text-slate-800">
              অর্ডারটি এখন ফাঁকা আছে
            </span>
            <button
              type="button"
              disabled={isTakingOver}
              onClick={() => handleTakeOverExpiredOrForce(false)}
              className="min-h-[38px] px-4 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors disabled:opacity-50"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>টেকওভার করুন</span>
            </button>
          </div>
        )}

        {/* R14: OPTIMISTIC CONCURRENCY CONFLICT BANNER */}
        {conflictDetected && (
          <div className="rounded-[18px] bg-rose-50 border-2 border-rose-300 px-4 py-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
            <span className="text-xs sm:text-sm font-bold text-rose-800 inline-flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              {isBn
                ? 'এই অর্ডারটি ইতিমধ্যে আপডেট হয়েছে — পেজ রিফ্রেশ করুন'
                : 'This order has been updated by someone else — please refresh the page'}
            </span>
            <button
              type="button"
              onClick={() => {
                setConflictDetected(false);
                if (onRefreshOrder) {
                  onRefreshOrder();
                } else {
                  window.location.reload();
                }
              }}
              className="px-3.5 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isBn ? 'রিফ্রেশ করুন' : 'Refresh'}</span>
            </button>
          </div>
        )}

        {/* SECTION 12: ORDER COMPLETENESS CHECK (when missing info on active orders) */}
        {completenessIssues.length > 0 && (
          <div className="rounded-[18px] bg-amber-50/90 border border-amber-200 p-3.5 flex flex-wrap items-center gap-2 print:hidden">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900 mr-1">
              <ClipboardCheck className="w-4 h-4 text-[#F2A007] shrink-0" />
              {isBn ? 'অসম্পূর্ণ তথ্য:' : 'Missing info:'}
            </span>
            {completenessIssues.map((issue) => (
              <button
                key={issue.key}
                type="button"
                onClick={() => {
                  const el = document.getElementById(issue.sectionId);
                  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-amber-900 hover:bg-amber-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{isBn ? issue.labelBn : issue.labelEn}</span>
                <ChevronRight className="w-3 h-3" />
              </button>
            ))}
          </div>
        )}

        {/* ORDER DOCUMENTS CARD — Smart, uncluttered row of Invoice, Receipt, Packing Slip, Shipping Label & Thermal actions */}
        <section
          aria-label={isBn ? 'অর্ডার ডকুমেন্ট ও প্রিন্ট' : 'Order Documents'}
          className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200/90 dark:border-[#24324A] shadow-xs px-4 py-3.5 print:hidden"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-[#0F766E]/10 dark:bg-teal-500/15 text-[#0F766E] dark:text-teal-300 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                  {isBn ? 'অর্ডার ডকুমেন্ট ও রসিদ' : 'Order Documents & Receipts'}
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPrintPreviewType('invoice')}
                className="min-h-[40px] sm:min-h-[36px] px-3.5 py-2 sm:py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'ইনভয়েস দেখুন' : 'View Invoice'}</span>
              </button>

              <button
                type="button"
                disabled={downloadingDoc !== null}
                onClick={async () => {
                  setDownloadingDoc('invoice');
                  try {
                    await printPremiumOrderInvoice({
                      order,
                      settings,
                      products,
                      language: isBn ? 'bn' : 'en',
                    });
                  } finally {
                    setDownloadingDoc(null);
                  }
                }}
                className="min-h-[40px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl bg-white dark:bg-[#1A253A] hover:bg-slate-50 dark:hover:bg-[#22304A] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-[#334461] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {downloadingDoc === 'invoice' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E] shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                )}
                <span>{isBn ? 'ইনভয়েস ডাউনলোড' : 'Download Invoice'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPrintPreviewType('order_receipt')}
                className="min-h-[40px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl bg-white dark:bg-[#1A253A] hover:bg-slate-50 dark:hover:bg-[#22304A] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-[#334461] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Receipt className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                <span>{isBn ? 'রসিদ দেখুন' : 'View Receipt'}</span>
              </button>

              <button
                type="button"
                disabled={downloadingDoc !== null}
                onClick={async () => {
                  setDownloadingDoc('receipt');
                  try {
                    await printPremiumOrderReceipt({
                      order,
                      settings,
                      products,
                      language: isBn ? 'bn' : 'en',
                    });
                  } finally {
                    setDownloadingDoc(null);
                  }
                }}
                className="min-h-[40px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl bg-white dark:bg-[#1A253A] hover:bg-slate-50 dark:hover:bg-[#22304A] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-[#334461] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                {downloadingDoc === 'receipt' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E] shrink-0" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                )}
                <span>{isBn ? 'রসিদ ডাউনলোড' : 'Download Receipt'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPrintPreviewType('packing_slip')}
                className="min-h-[40px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl bg-white dark:bg-[#1A253A] hover:bg-slate-50 dark:hover:bg-[#22304A] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#334461] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <PackageCheck className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>{isBn ? 'প্যাকিং স্লিপ' : 'Packing Slip'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPrintPreviewType('shipping_label')}
                className="min-h-[40px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl bg-white dark:bg-[#1A253A] hover:bg-slate-50 dark:hover:bg-[#22304A] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#334461] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>{isBn ? 'শিপিং লেবেল' : 'Shipping Label'}</span>
              </button>

              <button
                type="button"
                onClick={() => setPrintPreviewType('thermal_receipt')}
                className="col-span-2 sm:col-span-1 min-h-[40px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl bg-white dark:bg-[#1A253A] hover:bg-slate-50 dark:hover:bg-[#22304A] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#334461] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                <span>{isBn ? 'থার্মাল (80mm)' : 'Thermal (80mm)'}</span>
              </button>
            </div>
          </div>
        </section>

        {/* TWO-ZONE RESPONSIVE LAYOUT:
            - Desktop (≥1024px): 2fr Main Column (Items+Totals → Delivery → Timeline) + 1fr Sticky Right Rail (Customer → Payment → Fraud → Profit), ZERO row valleys
            - Tablet (768–1023px): Full-width Main Column on top, 2-Column Card Grid Rail below (Customer|Payment, Fraud|Profit)
            - Mobile (<768px): Single calm column in exact §3 reading order via display:contents (Customer → Items+Totals → Payment → Fraud → Delivery → Timeline → Profit) */}
        <div className="flex flex-col gap-4 md:gap-5 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(340px,1fr)] lg:gap-6 lg:items-start">
          {/* MAIN COLUMN */}
          <div className="contents md:flex md:flex-col md:gap-5 min-w-0">
            {/* Mobile ④ & ⑤: পণ্যসমূহ + হিসাব */}
            <div className="order-2 md:order-none min-w-0">
              <OrderItemsCard
                order={order}
                products={products}
                settings={settings}
                isSuperAdmin={isSuperAdmin}
                canEditFinancials={canEditOrder}
                canRecordPayment={canVerifyPayment || canEditOrder}
                isReadOnly={isReadOnly}
                isEditLocked={editLocked}
                isBn={isBn}
                onOpenProductPerformance={(pid) => onOpenProductPerformance?.(pid)}
                onOpenInlineAdjust={(kind) => setInlineAdjustKind(kind)}
                onCollectCustomerDue={handleCollectCustomerDue}
              />
            </div>

            {/* Mobile between ফ্রড চেক & টাইমলাইন: ডেলিভারি ও কুরিয়ার */}
            <div className="order-5 md:order-none min-w-0">
              <OrderDeliveryCard
                order={order}
                allOrders={allOrders}
                settings={settings}
                canManageDelivery={canEditOrder || canChangeStatus}
                canChangeStatus={canChangeStatus}
                isSuperAdmin={isSuperAdmin}
                isReadOnly={isReadOnly}
                isBn={isBn}
                onOpenCourierBooking={() => onOpenCourierBooking(order)}
                onSendToCourier={() => handleSendConsignmentToCourier()}
                onRetryBooking={(cName) => handleSendConsignmentToCourier(cName)}
                onNavigateToIntegration={onNavigateToIntegration}
                onSaveDeliveryNote={handleSaveDeliveryNote}
                onStartReturn={() => {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  showNotice(
                    isBn
                      ? 'রিটার্ন নিশ্চিত করতে উপরের স্ট্যাটাস বারে "রিটার্ন" বাটনে ট্যাপ করুন।'
                      : 'Tap the "Return" button in the top status bar to confirm.',
                    'warning'
                  );
                }}
              />
            </div>

            {/* Mobile ⑧: টাইমলাইন */}
            <div className="order-6 md:order-none min-w-0">
              <OrderTimelineCard
                order={order}
                isReadOnly={isReadOnly}
                isBn={isBn}
                onAddNote={handleAddNote}
              />
            </div>
          </div>

          {/* RIGHT RAIL (Desktop sticky 1fr; Tablet 2-col card grid; Mobile unwrapped via contents) */}
          <aside className="contents md:grid md:grid-cols-2 md:gap-4 md:items-start lg:flex lg:flex-col lg:gap-5 lg:sticky lg:top-[68px] min-w-0">
            {/* Mobile ③: কাস্টমার */}
            <div className="order-1 md:order-none min-w-0">
              <OrderCustomerCard
                order={order}
                allOrders={allOrders}
                settings={settings}
                isReadOnly={isReadOnly}
                canEditCustomer={canEditOrder && !editLocked}
                isSuperAdmin={isSuperAdmin}
                isBn={isBn}
                nowMs={effectiveNowMs}
                blockedIps={blockedIps}
                onSaveCustomerInfo={handleSaveInlineCustomerInfo}
                onBlockIp={onBlockIp}
                onQuickCallOutcome={handleQuickCallOutcome}
                onOpenCustomerProfile={(key) => onOpenCustomerPerformance?.(key)}
                onOpenOtherOrder={onSelectOrder}
              />
            </div>

            {/* Mobile ⑥: পেমেন্ট */}
            <div className="order-3 md:order-none min-w-0">
              <OrderPaymentCard
                order={order}
                allOrders={allOrders}
                settings={settings}
                canRecordPayment={canVerifyPayment || canEditOrder}
                isReadOnly={isReadOnly}
                isBn={isBn}
                onRecordPayment={handleRecordPayment}
                onRecordRefund={handleRecordRefund}
                onCollectCustomerDue={handleCollectCustomerDue}
                onOpenOrder={onSelectOrder}
              />
            </div>

            {/* Mobile ⑦: ফ্রড চেক */}
            <div className="order-4 md:order-none min-w-0">
              <OrderFraudCard
                order={order}
                allOrders={allOrders}
                settings={settings}
                fraudReport={fraudReport || null}
                isChecking={checkingFraud}
                courierApiConfigured={Boolean(courierApiConfigured)}
                isBn={isBn}
                onRunCheck={handleRunFraudCheck}
              />
            </div>

            {/* Mobile ⑨: লাভ (Super Admin ONLY) */}
            {isSuperAdmin && (
              <div className="order-7 md:order-none min-w-0">
                <OrderProfitCard
                  order={order}
                  products={products}
                  isSuperAdmin={isSuperAdmin}
                  isBn={isBn}
                />
              </div>
            )}
          </aside>
        </div>
      </div>

      {/* SECTION 8: RIGHT-SIDE SLIDE-OVER DRAWER / MOBILE SHEET FOR INLINE EDITS */}
      <OrderInlineAdjustDrawer
        kind={inlineAdjustKind}
        order={order}
        isBn={isBn}
        isSaving={isBusy}
        onClose={() => setInlineAdjustKind(null)}
        onSave={handleInlineAdjustSave}
      />

      {/* MOBILE STICKY BOTTOM ACTION BAR (full-width, ≥48px touch targets, safe-area padding, print:hidden) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#EAE0C8] px-3 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(15,23,42,0.08)] print:hidden">
        <div className="flex items-center gap-2 max-w-full">
          {mobileNextTransition ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                const target = mobileNextTransition.targetStage;
                if (target === 'Delivered' || target === 'Shipped') {
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                  showNotice(
                    target === 'Delivered'
                      ? isBn
                        ? 'ক্যাশ সংগ্রহ নিশ্চিত করতে উপরের বাটনে ট্যাপ করুন'
                        : 'Confirm COD collection in the top bar'
                      : isBn
                      ? 'শিপ করার আগে কুরিয়ার তথ্য যাচাই করুন'
                      : 'Verify courier details in the top bar',
                    'warning'
                  );
                  return;
                }
                if (normalizeCanonicalStage(order.orderStatus) === 'Hold') {
                  handleExecuteTransition({
                    targetStage: resolveHoldResumeStage(order),
                  });
                  return;
                }
                handleExecuteTransition({ targetStage: target });
              }}
              className="flex-1 min-w-0 min-h-[48px] px-3.5 rounded-xl bg-[#0F766E] active:bg-[#0D655E] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer truncate shadow-xs transition-colors"
            >
              <ArrowRight className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {isBn ? mobileNextTransition.labelBn : mobileNextTransition.labelEn}
              </span>
            </button>
          ) : canEditOrder && !isReadOnly && !editLocked ? (
            <button
              type="button"
              onClick={() => setMode('edit')}
              className="flex-1 min-w-0 min-h-[48px] px-3.5 rounded-xl bg-[#0F766E] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Edit3 className="w-4 h-4 shrink-0" />
              <span>{isBn ? 'অর্ডার এডিট' : 'Edit Order'}</span>
            </button>
          ) : (
            <div className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] flex items-center text-xs font-extrabold text-slate-800 truncate tabular-nums">
              #{order.id} · {formatMoney(computeOrderFinancials(order).dueAmount, isBn)}
            </div>
          )}

          {canMobileBookCourier && (
            <button
              type="button"
              onClick={() => onOpenCourierBooking(order)}
              aria-label={isBn ? 'কুরিয়ার বুকিং' : 'Book Courier'}
              title={isBn ? 'কুরিয়ার বুকিং' : 'Book Courier'}
              className="w-12 h-12 rounded-xl bg-[#F2A007]/15 border border-[#F2A007]/50 text-amber-950 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            >
              <Truck className="w-4 h-4 text-[#0F766E]" />
            </button>
          )}

          {cleanPhone && (
            <>
              <a
                href={`tel:${cleanPhone}`}
                aria-label={isBn ? 'কল করুন' : 'Call'}
                className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center justify-center shrink-0 transition-colors"
              >
                <Phone className="w-4 h-4" />
              </a>
              <a
                href={`https://wa.me/${waPhone}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="WhatsApp"
                className="w-12 h-12 rounded-xl bg-teal-50 border border-teal-200 text-[#0F766E] flex items-center justify-center shrink-0 transition-colors"
              >
                <SiWhatsapp className="w-4 h-4" />
              </a>
            </>
          )}
        </div>
      </div>

      {/* Unified Print Preview Modal (Invoice, Receipt, Half Invoice, Packing Slip, Shipping Label, Thermal Receipt) */}
      <SharedPrintModal
        isOpen={Boolean(printPreviewType)}
        initialDocumentType={printPreviewType || 'invoice'}
        orders={[order]}
        products={products}
        settings={settings}
        allowTypeSwitch={true}
        onClose={() => setPrintPreviewType(null)}
      />

      {/* 5-Minute Idle Lock Auto-Release Confirmation Popup */}
      {showIdleModal && isLockedByMe && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[150] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
        >
          <div className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/50 text-[#F2A007] flex items-center justify-center shrink-0">
                  <Clock className="w-4 h-4" />
                </span>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                  আপনি কি এখনো কাজ করছেন?
                </h3>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#FFF9EC] border border-[#F2A007]/40 text-xs font-extrabold text-amber-900 tabular-nums shrink-0">
                {toBanglaDigits(idleCountdownSec)} সেকেন্ড
              </span>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                onClick={handleStayWorking}
                className="flex-1 min-h-[44px] px-4 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-extrabold shadow-xs cursor-pointer transition-colors"
              >
                হ্যাঁ, কাজ করছি
              </button>
              <button
                type="button"
                disabled={isReleasingLock}
                onClick={handleReleaseMyLock}
                className="min-h-[44px] px-4 rounded-full bg-white hover:bg-[#FFF9EC] text-[#0F766E] border border-[#0F766E]/40 text-xs sm:text-sm font-bold cursor-pointer transition-colors disabled:opacity-50"
              >
                লক ছাড়ুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default OrderDetailWorkspace;
