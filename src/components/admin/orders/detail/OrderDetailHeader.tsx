import React, { useState, useRef, useEffect } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Printer,
  FileDown,
  Phone,
  Edit3,
  Clock,
  ChevronDown,
  FileText,
  Layers,
  PackageCheck,
  Tag,
  Receipt,
  MessageSquareText,
  RotateCcw,
  RefreshCw,
  AlertOctagon,
  PauseCircle,
  XCircle,
  CheckCircle2,
  Truck,
  Globe,
  Store,
  Share2,
  Bot,
  Sparkles,
  Lock,
} from 'lucide-react';
import { WhatsAppIcon as SiWhatsapp, FacebookIcon as SiFacebook, MessengerIcon as SiMessenger } from '../../../common/BrandSocialIcons';
import type { Order, SiteSettings, UserRole } from '../../../../types/index.ts';
import { isUnifiedTestOrder } from '../../../../utils/salesAnalytics.ts';
import { detectTestLookingOrderHint } from '../../../../utils/orderIntegrityAudit.ts';
import type { ReturnStockDisposition } from '../../../../utils/inventoryLifecycle.ts';
import {
  ALL_CANONICAL_STAGES,
  MAIN_FLOW_STAGES,
  STAGE_META,
  type AllowedOrderTransition,
  type CanonicalOrderStage,
  buildWhatsAppCustomerSummary,
  computeOrderAgeInfo,
  computeOrderFinancials,
  formatBanglaOrderDateTime,
  formatMoney,
  getAllowedOrderTransitions,
  getReachedStageTimestamps,
  isOrderEditLocked,
  isTerminalOrderStage,
  normalizeCanonicalStage,
  resolveOrderSourceDisplay,
  toBanglaDigits,
} from '../../../../utils/orderStatusMachine.ts';
import { normalizeBDPhoneNumber } from '../../../../utils/phoneUtils.ts';
import {
  getSemanticAgeChipClass,
  getSemanticStageStyle,
} from './orderDetailTheme.ts';
import {
  RETURN_REASON_OPTIONS,
  summarizeReturnReasonsForOrder,
} from '../../../../utils/returnAnalytics.ts';

export type CodDeliverySettlementMode = 'paid' | 'courier_held' | 'customer_due';

export interface StatusTransitionRequest {
  targetStage: CanonicalOrderStage;
  note?: string;
  isCorrection?: boolean;
  codCollected?: boolean;
  codMode?: CodDeliverySettlementMode;
  returnDisposition?: ReturnStockDisposition;
  returnReason?: string;
  itemReturnReasons?: Record<number, string>;
}

interface OrderDetailHeaderProps {
  order: Order;
  settings?: SiteSettings | null;
  currentRole: UserRole;
  isSuperAdmin: boolean;
  canEditOrder: boolean;
  canChangeStatus: boolean;
  canCancelOrder: boolean;
  canManageDelivery?: boolean;
  isReadOnly: boolean;
  isBusy: boolean;
  isBn: boolean;
  hasPrevOrder: boolean;
  hasNextOrder: boolean;
  onBack: () => void;
  onPrevOrder: () => void;
  onNextOrder: () => void;
  onEnterEditMode: () => void;
  onReorder: () => void;
  onOpenCourierBooking?: () => void;
  onPrintInvoice: () => void;
  onPrintOrderReceipt?: () => void;
  onPrintHalfInvoice?: () => void;
  onPrintPackingSlip: () => void;
  onPrintShippingLabel: () => void;
  onPrintThermalReceipt?: () => void;
  onDownloadPdf: () => void;
  onExecuteTransition: (req: StatusTransitionRequest) => Promise<void> | void;
}

function renderSourceIcon(channelKey: string) {
  switch (channelKey) {
    case 'whatsapp':
      return <SiWhatsapp className="w-3.5 h-3.5" />;
    case 'messenger':
      return <SiMessenger className="w-3.5 h-3.5" />;
    case 'facebook':
      return <SiFacebook className="w-3.5 h-3.5" />;
    case 'phone_call':
      return <Phone className="w-3.5 h-3.5" />;
    case 'walk_in':
      return <Store className="w-3.5 h-3.5" />;
    case 'landing_page':
      return <Sparkles className="w-3.5 h-3.5" />;
    case 'chatbot':
      return <Bot className="w-3.5 h-3.5" />;
    case 'other':
      return <Share2 className="w-3.5 h-3.5" />;
    default:
      return <Globe className="w-3.5 h-3.5" />;
  }
}

/**
 * Section 1 + 11 + 12 + 13: Order Details HEADER + Visual Status Timeline Stepper
 * + State-Machine Action Controls (R1–R15) + Print Menu + Quick Customer Actions.
 */
export const OrderDetailHeader: React.FC<OrderDetailHeaderProps> = ({
  order,
  settings,
  currentRole,
  isSuperAdmin,
  canEditOrder,
  canChangeStatus,
  canCancelOrder,
  canManageDelivery = false,
  isReadOnly,
  isBusy,
  isBn,
  hasPrevOrder,
  hasNextOrder,
  onBack,
  onPrevOrder,
  onNextOrder,
  onEnterEditMode,
  onReorder,
  onOpenCourierBooking,
  onPrintInvoice,
  onPrintOrderReceipt,
  onPrintHalfInvoice,
  onPrintPackingSlip,
  onPrintShippingLabel,
  onPrintThermalReceipt,
  onDownloadPdf,
  onExecuteTransition,
}) => {
  const [copiedId, setCopiedId] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [printMenuOpen, setPrintMenuOpen] = useState(false);
  const printMenuRef = useRef<HTMLDivElement>(null);

  // Inline note / confirmation state for status transitions (R2, R4, R6, R7, R8, R11)
  const [pendingTransition, setPendingTransition] = useState<AllowedOrderTransition | null>(null);
  const [transitionNote, setTransitionNote] = useState('');
  const [codSettlementMode, setCodSettlementMode] = useState<CodDeliverySettlementMode>('paid');
  const [rtoCondition, setRtoCondition] = useState<ReturnStockDisposition>('restock');
  const [selectedReturnReason, setSelectedReturnReason] = useState<string>('');
  const [itemReturnReasons, setItemReturnReasons] = useState<Record<number, string>>({});
  const [transitionError, setTransitionError] = useState<string | null>(null);

  // R8 Super Admin Correction Override panel
  const [showCorrectionPanel, setShowCorrectionPanel] = useState(false);
  const [correctionTarget, setCorrectionTarget] = useState<CanonicalOrderStage>('Pending');
  const [correctionNote, setCorrectionNote] = useState('');
  const [correctionReturnReason, setCorrectionReturnReason] = useState<string>('');
  const [correctionItemReasons, setCorrectionItemReasons] = useState<Record<number, string>>({});
  const [correctionError, setCorrectionError] = useState<string | null>(null);

  // Optional 1-tap note input
  const [quickStatusNote, setQuickStatusNote] = useState('');

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (printMenuRef.current && !printMenuRef.current.contains(e.target as Node)) {
        setPrintMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const canonicalStage = normalizeCanonicalStage(order.orderStatus);
  const stageMeta = STAGE_META[canonicalStage];
  const fin = computeOrderFinancials(order, settings);
  const ageInfo = computeOrderAgeInfo(order);
  const sourceDisplay = resolveOrderSourceDisplay(order, isBn);
  const stageTimestamps = getReachedStageTimestamps(order);
  const editLocked = isOrderEditLocked(order);
  const terminal = isTerminalOrderStage(order.orderStatus);

  const allowedMoves = getAllowedOrderTransitions(order, {
    role: currentRole,
    canChangeStatus,
    canCancelOrder,
    isSuperAdmin,
  });

  const phone = normalizeBDPhoneNumber(order.deliveryMobile || order.customerMobile || order.phone || '');
  const waPhone = phone.startsWith('0') ? `88${phone}` : phone;

  const mainStageIndex = MAIN_FLOW_STAGES.indexOf(canonicalStage);

  const handleCopyOrderId = () => {
    navigator.clipboard.writeText(order.id).catch(() => {});
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const handleCopySummary = () => {
    const summary = buildWhatsAppCustomerSummary(order, isBn);
    navigator.clipboard.writeText(summary).catch(() => {});
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  const handleClickMove = async (move: AllowedOrderTransition) => {
    if (move.disabled || isReadOnly || isBusy) return;
    // R7: Pending -> Confirmed and Confirmed -> Processing and Hold -> Resume stay 1-tap
    if (!move.requiresConfirmation && !move.requiresNote && !move.isCodDeliveryCheck && !move.requiresReturnCondition) {
      await onExecuteTransition({
        targetStage: move.targetStage,
        note: quickStatusNote.trim() || undefined,
      });
      setQuickStatusNote('');
      return;
    }
    setPendingTransition(move);
    setTransitionNote(quickStatusNote.trim());
    setCodSettlementMode(order.courierName ? 'courier_held' : 'paid');
    setRtoCondition('restock');
    setSelectedReturnReason('');
    setItemReturnReasons({});
    setTransitionError(null);
    setShowCorrectionPanel(false);
  };

  const handleConfirmPendingTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingTransition) return;
    const isReturnMove = pendingTransition.targetStage === 'Returned';
    const orderItems = Array.isArray(order.items) ? order.items : [];

    if (isReturnMove) {
      const missingItemReason =
        orderItems.length > 0
          ? orderItems.some((_, idx) => !(itemReturnReasons[idx] || selectedReturnReason).trim())
          : !selectedReturnReason.trim();
      if (missingItemReason) {
        setTransitionError(
          isBn
            ? 'রিটার্নের কারণ নির্বাচন করুন।'
            : 'Please select a return reason.'
        );
        return;
      }
    }

    const resolvedPerItemReasons: Record<number, string> = {};
    if (isReturnMove) {
      orderItems.forEach((_, idx) => {
        const val = (itemReturnReasons[idx] || selectedReturnReason).trim();
        if (val) resolvedPerItemReasons[idx] = val;
      });
    }
    const summaryReturnReason = isReturnMove
      ? summarizeReturnReasonsForOrder(
          orderItems.map((it, idx) => ({ ...it, returnReason: resolvedPerItemReasons[idx] || selectedReturnReason })),
          selectedReturnReason
        )
      : '';

    const effectiveNote = transitionNote.trim() || summaryReturnReason;
    if (pendingTransition.requiresNote && !effectiveNote) {
      setTransitionError(
        isBn
          ? 'এই স্ট্যাটাস পরিবর্তনের জন্য কারণ লেখা আবশ্যক।'
          : 'A reason note is required for this status change.'
      );
      return;
    }
    setTransitionError(null);
    const hasDamagedReason =
      isReturnMove &&
      (selectedReturnReason === 'ড্যামেজ' ||
        Object.values(resolvedPerItemReasons).some((r) => r === 'ড্যামেজ'));
    const effectiveDisposition: ReturnStockDisposition | undefined = pendingTransition.requiresReturnCondition
      ? rtoCondition === 'damaged' ||
        (orderItems.length > 0 && orderItems.every((_, idx) => resolvedPerItemReasons[idx] === 'ড্যামেজ')) ||
        (orderItems.length === 0 && hasDamagedReason)
        ? 'damaged'
        : rtoCondition
      : undefined;

    await onExecuteTransition({
      targetStage: pendingTransition.targetStage,
      note: effectiveNote || undefined,
      codCollected: pendingTransition.isCodDeliveryCheck ? codSettlementMode === 'paid' : undefined,
      codMode: pendingTransition.isCodDeliveryCheck ? codSettlementMode : undefined,
      returnDisposition: effectiveDisposition,
      returnReason: isReturnMove ? summaryReturnReason : undefined,
      itemReturnReasons: isReturnMove ? resolvedPerItemReasons : undefined,
    });
    setPendingTransition(null);
    setTransitionNote('');
    setSelectedReturnReason('');
    setItemReturnReasons({});
    setQuickStatusNote('');
  };

  const handleConfirmCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) return;
    const isReturnTarget = correctionTarget === 'Returned';
    const orderItems = Array.isArray(order.items) ? order.items : [];
    const resolvedItemReasons: Record<number, string> = {};
    if (isReturnTarget) {
      const missingItemReason =
        orderItems.length > 0
          ? orderItems.some((_, idx) => !(correctionItemReasons[idx] || correctionReturnReason).trim())
          : !correctionReturnReason.trim();
      if (missingItemReason) {
        setCorrectionError(
          isBn ? 'রিটার্নের কারণ নির্বাচন করুন।' : 'Please select a return reason.'
        );
        return;
      }
      orderItems.forEach((_, idx) => {
        const val = (correctionItemReasons[idx] || correctionReturnReason).trim();
        if (val) resolvedItemReasons[idx] = val;
      });
    }
    const summaryReason = isReturnTarget
      ? summarizeReturnReasonsForOrder(
          orderItems.map((it, idx) => ({ ...it, returnReason: resolvedItemReasons[idx] || correctionReturnReason })),
          correctionReturnReason
        )
      : '';
    const effectiveNote = correctionNote.trim() || summaryReason;
    if (!effectiveNote) {
      setCorrectionError(
        isBn
          ? 'স্ট্যাটাস সংশোধনের কারণ লেখা আবশ্যক।'
          : 'A mandatory reason note is required for status correction.'
      );
      return;
    }
    setCorrectionError(null);
    await onExecuteTransition({
      targetStage: correctionTarget,
      note: effectiveNote,
      isCorrection: true,
      returnReason: isReturnTarget ? summaryReason : undefined,
      itemReturnReasons: isReturnTarget ? resolvedItemReasons : undefined,
      returnDisposition:
        isReturnTarget &&
        ((orderItems.length > 0 && orderItems.every((_, idx) => resolvedItemReasons[idx] === 'ড্যামেজ')) ||
          (orderItems.length === 0 && correctionReturnReason === 'ড্যামেজ'))
          ? 'damaged'
          : undefined,
    });
    setShowCorrectionPanel(false);
    setCorrectionNote('');
    setCorrectionReturnReason('');
    setCorrectionItemReasons({});
  };

  const paymentBadgeLabel =
    fin.codMoneyState === 'courier_held'
      ? isBn
        ? `কুরিয়ারের কাছে জমা: ${formatMoney(fin.courierHeldAmount, true)}`
        : `Courier Held: ${formatMoney(fin.courierHeldAmount, false)}`
      : fin.codMoneyState === 'customer_due'
      ? isBn
        ? `বকেয়া: ${formatMoney(fin.customerDueAmount, true)}`
        : `Due: ${formatMoney(fin.customerDueAmount, false)}`
      : fin.paymentState === 'Paid'
      ? isBn
        ? 'পেমেন্ট: পরিশোধিত'
        : 'Payment: Paid'
      : fin.paymentState === 'Partial'
      ? isBn
        ? 'পেমেন্ট: আংশিক'
        : 'Payment: Partial'
      : isBn
      ? 'পেমেন্ট: অপরিশোধিত'
      : 'Payment: Unpaid';

  const paymentBadgeClass =
    fin.codMoneyState === 'courier_held'
      ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
      : fin.codMoneyState === 'customer_due'
      ? 'bg-rose-50 text-rose-800 border-rose-300'
      : fin.paymentState === 'Paid'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : fin.paymentState === 'Partial'
      ? 'bg-amber-50 text-amber-800 border-amber-200'
      : 'bg-rose-50 text-rose-800 border-rose-200';

  const semanticStage = getSemanticStageStyle(canonicalStage);
  const semanticAgeClass = getSemanticAgeChipClass(ageInfo.severity);
  const hasTrackingId = Boolean((order.trackingNumber || order.courierConsignmentId || '').trim());
  const showHeaderBookCourier =
    canManageDelivery &&
    !isReadOnly &&
    !terminal &&
    canonicalStage !== 'Delivered' &&
    !hasTrackingId &&
    Boolean(onOpenCourierBooking);

  return (
    <header className="space-y-3">
      {/* Compact Sticky Top Utility Bar (Desktop & Mobile, print:hidden) */}
      <div className="sticky top-0 z-30 -mx-3 sm:-mx-5 lg:-mx-6 px-3 sm:px-5 lg:px-6 py-2 bg-[#FFF9EC]/95 backdrop-blur-md border-b border-[#EAE0C8]/90 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-[#EAE0C8] bg-white hover:border-[#0F766E] text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>{isBn ? 'তালিকা' : 'Orders'}</span>
          </button>

          {/* Prev / Next Order Navigation */}
          <div className="inline-flex items-center rounded-xl border border-[#EAE0C8] bg-white overflow-hidden">
            <button
              type="button"
              disabled={!hasPrevOrder}
              onClick={onPrevOrder}
              title={isBn ? 'আগের অর্ডার' : 'Previous order'}
              aria-label={isBn ? 'আগের অর্ডার' : 'Previous order'}
              className="min-h-[44px] w-10 sm:min-h-[38px] sm:w-9 flex items-center justify-center hover:bg-[#FFF9EC] text-slate-700 disabled:opacity-35 cursor-pointer border-r border-[#EAE0C8] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!hasNextOrder}
              onClick={onNextOrder}
              title={isBn ? 'পরের অর্ডার' : 'Next order'}
              aria-label={isBn ? 'পরের অর্ডার' : 'Next order'}
              className="min-h-[44px] w-10 sm:min-h-[38px] sm:w-9 flex items-center justify-center hover:bg-[#FFF9EC] text-slate-700 disabled:opacity-35 cursor-pointer transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Utility Actions Cluster */}
        <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
          {/* WhatsApp Summary Copy */}
          <button
            type="button"
            onClick={handleCopySummary}
            title={isBn ? 'সারাংশ কপি' : 'Copy Summary'}
            className="min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-[#EAE0C8] bg-white hover:border-[#0F766E] text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {copiedSummary ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <MessageSquareText className="w-3.5 h-3.5 text-[#0F766E]" />
            )}
            <span className="hidden lg:inline">
              {copiedSummary ? (isBn ? 'কপি হয়েছে' : 'Copied') : isBn ? 'সারাংশ কপি' : 'Copy Summary'}
            </span>
          </button>

          {/* Desktop Quick Call & WhatsApp Icons */}
          {phone && (
            <div className="hidden sm:inline-flex items-center gap-1.5">
              <a
                href={`tel:${phone}`}
                title={isBn ? 'কাস্টমারকে কল করুন' : 'Call Customer'}
                className="min-h-[38px] w-9 rounded-xl border border-[#EAE0C8] bg-white hover:border-[#0F766E] text-[#0F766E] inline-flex items-center justify-center transition-colors"
              >
                <Phone className="w-4 h-4" />
              </a>
              <a
                href={`https://wa.me/${waPhone}`}
                target="_blank"
                rel="noopener noreferrer"
                title="WhatsApp"
                className="min-h-[38px] w-9 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-700 inline-flex items-center justify-center transition-colors"
              >
                <SiWhatsapp className="w-4 h-4" />
              </a>
            </div>
          )}

          {/* Print Menu */}
          <div className="relative" ref={printMenuRef}>
            <button
              type="button"
              onClick={() => setPrintMenuOpen((v) => !v)}
              className="min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-[#EAE0C8] bg-white hover:border-[#0F766E] text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Printer className="w-3.5 h-3.5 text-[#0F766E]" />
              <span>{isBn ? 'প্রিন্ট' : 'Print'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
            </button>

            {printMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-56 rounded-2xl bg-white border border-[#EAE0C8] shadow-xl py-1.5 z-50">
                <button
                  type="button"
                  onClick={() => {
                    setPrintMenuOpen(false);
                    onPrintInvoice();
                  }}
                  className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-bold text-slate-800 hover:bg-[#FFF9EC] flex items-center gap-2.5 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'ইনভয়েস (A4)' : 'Invoice (A4)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintMenuOpen(false);
                    if (onPrintOrderReceipt) {
                      onPrintOrderReceipt();
                    } else {
                      onPrintInvoice();
                    }
                  }}
                  className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-bold text-slate-800 hover:bg-[#FFF9EC] flex items-center gap-2.5 cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'রসিদ ডাউনলোড (A4)' : 'Order Receipt (A4)'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintMenuOpen(false);
                    if (onPrintHalfInvoice) {
                      onPrintHalfInvoice();
                    } else {
                      onPrintInvoice();
                    }
                  }}
                  className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-bold text-slate-800 hover:bg-[#FFF9EC] flex items-center gap-2.5 cursor-pointer"
                >
                  <Layers className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'হাফ ইনভয়েস' : 'Half Invoice'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintMenuOpen(false);
                    onPrintPackingSlip();
                  }}
                  className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-bold text-slate-800 hover:bg-[#FFF9EC] flex items-center gap-2.5 cursor-pointer"
                >
                  <PackageCheck className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'প্যাকিং স্লিপ' : 'Packing Slip'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintMenuOpen(false);
                    onPrintShippingLabel();
                  }}
                  className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-bold text-slate-800 hover:bg-[#FFF9EC] flex items-center gap-2.5 cursor-pointer"
                >
                  <Tag className="w-4 h-4 text-[#0F766E] shrink-0" />
                  <span>{isBn ? 'শিপিং লেবেল' : 'Shipping Label'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrintMenuOpen(false);
                    if (onPrintThermalReceipt) {
                      onPrintThermalReceipt();
                    } else {
                      onPrintInvoice();
                    }
                  }}
                  className="w-full min-h-[40px] px-3.5 py-2 text-left text-xs font-bold text-slate-800 hover:bg-[#FFF9EC] flex items-center gap-2.5 cursor-pointer"
                >
                  <Receipt className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>{isBn ? 'থার্মাল রসিদ (80mm)' : 'Thermal Receipt (80mm)'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Download PDF */}
          <button
            type="button"
            onClick={onDownloadPdf}
            title={isBn ? 'PDF ইনভয়েস ডাউনলোড' : 'Download PDF Invoice'}
            className="min-h-[44px] sm:min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-[#EAE0C8] bg-white hover:border-[#0F766E] text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <FileDown className="w-3.5 h-3.5 text-[#0F766E]" />
            <span className="hidden md:inline">PDF</span>
          </button>

          {/* Edit OR Re-order */}
          {terminal ? (
            <button
              type="button"
              onClick={onReorder}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{isBn ? 'আবার অর্ডার' : 'Re-order'}</span>
            </button>
          ) : canEditOrder && !editLocked ? (
            <button
              type="button"
              disabled={isReadOnly}
              onClick={onEnterEditMode}
              className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0B5D56] disabled:opacity-45 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{isBn ? 'এডিট' : 'Edit'}</span>
            </button>
          ) : editLocked ? (
            <span className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl bg-white/90 border border-[#EAE0C8] text-slate-600 text-xs font-bold inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isBn ? 'লক করা' : 'Locked'}</span>
            </span>
          ) : null}
        </div>
      </div>

      {/* Full-Width Subtle Deep-Teal-Tinted Header Band */}
      <div className="rounded-[18px] bg-gradient-to-b from-[#0F766E]/[0.075] via-[#0F766E]/[0.025] to-white border border-[#0F766E]/15 shadow-[0_2px_10px_rgba(15,23,42,0.045)] p-4 sm:p-5 space-y-4 transition-all duration-200">
        {/* Top Identity & Semantic Status Row */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyOrderId}
                title={isBn ? 'অর্ডার নম্বর কপি করুন' : 'Copy order number'}
                className="inline-flex items-center gap-2 text-2xl sm:text-[26px] font-black font-mono tracking-tight text-slate-900 hover:text-[#0F766E] cursor-pointer transition-colors break-all"
              >
                <span>#{order.id}</span>
                {copiedId ? (
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <Copy className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </button>

              {/* Source Chip */}
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${sourceDisplay.badgeClass}`}
              >
                {renderSourceIcon(sourceDisplay.channelKey)}
                <span className="truncate max-w-[180px]">{sourceDisplay.label}</span>
              </span>

              {isUnifiedTestOrder(order) ? (
                <span
                  title={isBn ? 'টেস্ট অর্ডার' : 'Test Order'}
                  className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-extrabold"
                >
                  টেস্ট
                </span>
              ) : (() => {
                const testHint = detectTestLookingOrderHint(order);
                return testHint.flagged ? (
                  <span
                    data-testid="admin-order-detail-test-hint-badge"
                    title={`সম্ভাব্য টেস্ট অর্ডার: ${testHint.reasonsBn.join(' · ')} (স্বয়ংক্রিয়ভাবে বাদ দেওয়া হয়নি)`}
                    className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-dashed border-amber-400 text-[11px] font-bold"
                  >
                    টেস্ট?
                  </span>
                ) : null;
              })()}

              {Boolean(
                order.isPreOrder ||
                  (Array.isArray(order.items) && order.items.some((i) => i?.isPreOrder))
              ) && (
                <span
                  data-testid="admin-order-detail-preorder-badge"
                  className="inline-flex items-center px-2.5 py-0.5 rounded-full border border-[#0F766E] text-[#0F766E] bg-white text-[11px] font-extrabold"
                >
                  প্রি অর্ডার
                </span>
              )}
            </div>

            {/* Bangla Date + Time */}
            <p className="text-xs sm:text-[13px] font-semibold text-slate-600">
              {formatBanglaOrderDateTime(order.createdAt, isBn, {
                includeWeekday: true,
                includeTime: true,
              })}
            </p>
          </div>

          {/* Unified Semantic Status Pill + Payment + Order Age + Refund Flag */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 sm:justify-end">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-extrabold ${semanticStage.pillClass}`}
            >
              <span className={`w-2 h-2 rounded-full ${semanticStage.dotClass}`} />
              <span>{isBn ? stageMeta.labelBn : stageMeta.labelEn}</span>
            </span>

            <span
              className={`inline-flex items-center px-3 py-1.5 rounded-full border text-xs font-bold ${paymentBadgeClass}`}
            >
              {paymentBadgeLabel}
            </span>

            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full border text-xs font-bold tabular-nums ${semanticAgeClass}`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>{isBn ? ageInfo.labelBn : ageInfo.labelEn}</span>
            </span>

            {fin.refundPending && (
              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-rose-600 text-white text-xs font-extrabold tabular-nums">
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isBn
                    ? `রিফান্ড বাকি (${formatMoney(fin.refundDueAmount, true)})`
                    : `Refund Pending (${formatMoney(fin.refundDueAmount, false)})`}
                </span>
              </span>
            )}
          </div>
        </div>

        {/* 6-Step Visual Status Track */}
        <div className="pt-3 border-t border-[#0F766E]/10 space-y-2.5">
          {/* Mobile Compact Progress Line (Zero horizontal scroll at 360px) */}
          <div className="md:hidden space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-extrabold text-slate-800">
                {mainStageIndex >= 0
                  ? isBn
                    ? `ধাপ ${toBanglaDigits(mainStageIndex + 1)}/${toBanglaDigits(MAIN_FLOW_STAGES.length)} · ${stageMeta.labelBn}`
                    : `Step ${mainStageIndex + 1}/${MAIN_FLOW_STAGES.length} · ${stageMeta.labelEn}`
                  : isBn
                  ? stageMeta.labelBn
                  : stageMeta.labelEn}
              </span>
              {stageTimestamps[canonicalStage] && (
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  {formatBanglaOrderDateTime(stageTimestamps[canonicalStage], isBn, {
                    includeWeekday: false,
                    includeTime: false,
                  })}
                </span>
              )}
            </div>

            <div className="grid grid-cols-6 gap-1.5" aria-label="Order progress">
              {MAIN_FLOW_STAGES.map((stage, idx) => {
                const isDone =
                  mainStageIndex >= 0
                    ? idx < mainStageIndex
                    : Boolean(stageTimestamps[stage]);
                const isCurrent = canonicalStage === stage;
                const segStyle = getSemanticStageStyle(stage);
                return (
                  <div key={stage} className="space-y-1 min-w-0">
                    <div
                      className={`h-2 rounded-full transition-all duration-200 ${
                        isCurrent
                          ? segStyle.segmentClass
                          : isDone
                          ? 'bg-[#0F766E]'
                          : 'bg-slate-200/90'
                      }`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Desktop & Tablet Full 6-Step Visual Track */}
          <div className="hidden md:grid grid-cols-6 gap-2">
            {MAIN_FLOW_STAGES.map((stage, idx) => {
              const reached =
                mainStageIndex >= 0
                  ? idx <= mainStageIndex
                  : Boolean(stageTimestamps[stage]);
              const isCurrent = canonicalStage === stage;
              const ts = stageTimestamps[stage];
              const stepStyle = getSemanticStageStyle(stage);

              return (
                <div key={stage} className="min-w-0 flex flex-col items-center text-center">
                  <div className="w-full flex items-center">
                    <div
                      className={`h-1 flex-1 rounded-l-full transition-colors duration-200 ${
                        idx === 0
                          ? 'bg-transparent'
                          : reached
                          ? 'bg-[#0F766E]'
                          : 'bg-slate-200'
                      }`}
                    />
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-extrabold shrink-0 border-2 transition-all duration-200 ${
                        isCurrent
                          ? `${stepStyle.solidClass} border-transparent ring-4 ${stepStyle.ringClass}`
                          : reached
                          ? 'bg-[#0F766E]/10 border-[#0F766E] text-[#0F766E]'
                          : 'bg-white border-slate-200 text-slate-400'
                      }`}
                    >
                      {reached ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : isBn ? (
                        toBanglaDigits(idx + 1)
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <div
                      className={`h-1 flex-1 rounded-r-full transition-colors duration-200 ${
                        idx === MAIN_FLOW_STAGES.length - 1
                          ? 'bg-transparent'
                          : mainStageIndex > idx
                          ? 'bg-[#0F766E]'
                          : 'bg-slate-200'
                      }`}
                    />
                  </div>
                  <span
                    className={`mt-1.5 text-xs font-extrabold leading-tight truncate max-w-full ${
                      isCurrent
                        ? 'text-slate-900'
                        : reached
                        ? 'text-slate-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {isBn ? STAGE_META[stage].labelBn : STAGE_META[stage].labelEn}
                  </span>
                  {ts && (
                    <span className="text-[10px] font-semibold text-slate-500 mt-0.5 truncate max-w-full tabular-nums">
                      {formatBanglaOrderDateTime(ts, isBn, {
                        includeWeekday: false,
                        includeTime: false,
                      })}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Side / Terminal State Notice Strip */}
          {(canonicalStage === 'Hold' ||
            canonicalStage === 'Failed Delivery' ||
            canonicalStage === 'Cancelled' ||
            canonicalStage === 'Returned') && (
            <div
              className={`px-3.5 py-2.5 rounded-2xl border text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${semanticStage.pillClass}`}
            >
              <span className="inline-flex items-center gap-1.5">
                {canonicalStage === 'Hold' ? (
                  <PauseCircle className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {canonicalStage === 'Hold'
                    ? isBn
                      ? 'এই অর্ডারটি বর্তমানে হোল্ড অবস্থায় আছে (স্টক রিজার্ভড রাখা হয়েছে)।'
                      : 'This order is currently On Hold (stock remains reserved).'
                    : canonicalStage === 'Failed Delivery'
                    ? isBn
                      ? 'ডেলিভারি ব্যর্থ হয়েছে — আবার পাঠান অথবা ফেরত নিশ্চিত করুন।'
                      : 'Delivery failed — reschedule shipping or record Return to Warehouse (RTO).'
                    : canonicalStage === 'Cancelled'
                    ? isBn
                      ? 'অর্ডারটি বাতিল করা হয়েছে (রিজার্ভড স্টক মুক্ত)। প্রয়োজনে নতুন অর্ডার তৈরি করুন।'
                      : 'This order is Cancelled (reserved stock released). Create a new order if needed.'
                    : isBn
                    ? 'অর্ডারটি রিটার্ন সম্পন্ন হয়েছে। প্রয়োজনে নতুন অর্ডার তৈরি করুন।'
                    : 'This order is Returned. Create a new order if needed.'}
                </span>
              </span>
            </div>
          )}

          {/* R3 Delivered Edit Lock Notice */}
          {canonicalStage === 'Delivered' && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-emerald-50/75 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>
                {isBn
                  ? 'ডেলিভার্ড অর্ডার সম্পাদনার জন্য লক করা থাকে (বকেয়া থাকলে শুধু পেমেন্ট বা রিটার্ন রেকর্ড করা যাবে)।'
                  : 'Delivered orders are locked from edits (only payment recording or return flow remains open).'}
              </span>
            </div>
          )}
        </div>

        {/* Explicit read-only notice when user lacks status-change permission */}
        {!canChangeStatus && !isSuperAdmin && !isReadOnly && (
          <div className="pt-2 border-t border-[#0F766E]/10 print:hidden">
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-600 inline-flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                {isBn ? 'স্ট্যাটাস বদলানোর অনুমতি নেই' : 'No permission to change order status'}
              </span>
            </div>
          </div>
        )}

        {/* Current Stage Primary Actions Bar (print:hidden) */}
        {(allowedMoves.length > 0 || showHeaderBookCourier || isSuperAdmin) && !isReadOnly && (
          <div className="rounded-2xl bg-white/95 border border-[#EAE0C8]/90 p-3 sm:p-3.5 space-y-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {allowedMoves.map((move) => {
                  const btnClass =
                    move.tone === 'primary'
                      ? 'bg-[#0F766E] hover:bg-[#0B5D56] text-white shadow-xs'
                      : move.tone === 'amber'
                      ? 'bg-[#FFF9EC] hover:bg-amber-100 text-amber-950 border border-[#F2A007]/60'
                      : 'bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-700 border border-rose-200';

                  return (
                    <div key={move.actionType + move.targetStage} className="flex flex-col">
                      <button
                        type="button"
                        disabled={move.disabled || isBusy}
                        onClick={() => handleClickMove(move)}
                        title={isBn ? move.disabledReasonBn : move.disabledReasonEn}
                        className={`min-h-[44px] sm:min-h-[38px] px-4 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all duration-150 disabled:opacity-45 disabled:cursor-not-allowed ${btnClass}`}
                      >
                        {move.targetStage === 'Shipped' ? (
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                        ) : move.targetStage === 'Delivered' || move.targetStage === 'Confirmed' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        ) : move.targetStage === 'Hold' ? (
                          <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{isBn ? move.labelBn : move.labelEn}</span>
                      </button>
                      {move.disabled && (move.disabledReasonBn || move.disabledReasonEn) && (
                        <span className="text-[11px] font-semibold text-amber-800 mt-1">
                          {isBn ? move.disabledReasonBn : move.disabledReasonEn}
                        </span>
                      )}
                    </div>
                  );
                })}

                {showHeaderBookCourier && onOpenCourierBooking && (
                  <button
                    type="button"
                    onClick={onOpenCourierBooking}
                    className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#F2A007]/15 hover:bg-[#F2A007]/25 border border-[#F2A007]/50 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Truck className="w-3.5 h-3.5 text-[#0F766E] shrink-0" />
                    <span>{isBn ? 'কুরিয়ার বুকিং' : 'Book Courier'}</span>
                  </button>
                )}
              </div>

              {/* Super Admin ONLY Status Correction Override */}
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCorrectionPanel((v) => !v);
                    setPendingTransition(null);
                    setCorrectionTarget(canonicalStage);
                    setCorrectionError(null);
                  }}
                  className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <AlertOctagon className="w-3.5 h-3.5 text-[#F2A007] shrink-0" />
                  <span>{isBn ? 'স্ট্যাটাস সংশোধন' : 'Status Correction'}</span>
                </button>
              )}
            </div>

            {/* Optional 1-tap note input for Pending->Confirmed / Confirmed->Processing */}
            {allowedMoves.some((m) => !m.requiresConfirmation && !m.requiresNote) &&
              !pendingTransition &&
              !showCorrectionPanel && (
                <input
                  type="text"
                  value={quickStatusNote}
                  onChange={(e) => setQuickStatusNote(e.target.value)}
                  placeholder={
                    isBn
                      ? 'ঐচ্ছিক নোট (পরবর্তী ধাপে ক্লিক করলে টাইমলাইনে যুক্ত হবে)...'
                      : 'Optional status note (attached on click)...'
                  }
                  className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-[#FFF9EC]/60 text-xs text-slate-800 focus:border-[#0F766E] focus:bg-white outline-none"
                />
              )}

            {/* Confirmation / Required Note / COD Cash Check / RTO Condition Drawer-box (Inline, Not Popup) */}
            {pendingTransition && (
              <form
                onSubmit={handleConfirmPendingTransition}
                className="rounded-xl border-2 border-[#0F766E]/35 bg-[#FFF9EC] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                    {isBn
                      ? `অর্ডার #${order.id}: ${STAGE_META[canonicalStage].labelBn} → ${STAGE_META[pendingTransition.targetStage].labelBn}`
                      : `Order #${order.id}: ${STAGE_META[canonicalStage].labelEn} → ${STAGE_META[pendingTransition.targetStage].labelEn}`}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPendingTransition(null)}
                    className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {isBn ? 'বন্ধ করুন' : 'Close'}
                  </button>
                </div>

                {transitionError && (
                  <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                    {transitionError}
                  </p>
                )}

                {/* A10: COD Cash Collection 3-Option Panel */}
                {pendingTransition.isCodDeliveryCheck && (
                  <div className="rounded-xl bg-white border border-[#EAE0C8] p-3.5 space-y-2.5">
                    <p className="text-xs sm:text-sm font-extrabold text-slate-900">
                      {isBn
                        ? `টাকা সংগ্রহ হয়েছে? (বাকি: ${formatMoney(fin.dueAmount, true)})`
                        : `Was COD payment collected? (Remaining: ${formatMoney(fin.dueAmount, false)})`}
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      <button
                        type="button"
                        onClick={() => setCodSettlementMode('paid')}
                        className={`min-h-[44px] p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                          codSettlementMode === 'paid'
                            ? 'bg-emerald-50 border-emerald-500 ring-1 ring-emerald-400'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-emerald-900">
                          {isBn
                            ? 'হ্যাঁ — সম্পূর্ণ টাকা হাতে পেয়েছি'
                            : 'Yes — Full cash received in hand'}
                        </div>
                        <div className="text-[11px] font-medium text-emerald-700 mt-0.5">
                          {isBn ? 'অর্ডারটি পরিশোধিত হবে, বকেয়া ৳০' : 'Marks order Paid with ৳0 due'}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCodSettlementMode('courier_held')}
                        className={`min-h-[44px] p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                          codSettlementMode === 'courier_held'
                            ? 'bg-indigo-50 border-indigo-500 ring-1 ring-indigo-400'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-indigo-900">
                          {isBn
                            ? 'টাকা কুরিয়ারের কাছে জমা আছে'
                            : 'Money is held by the courier'}
                        </div>
                        <div className="text-[11px] font-medium text-indigo-700 mt-0.5">
                          {isBn
                            ? `${order.courierName ? `${order.courierName} ` : ''}কুরিয়ার খাতায় সেটেলমেন্ট বাকি দেখাবে — কাস্টমার বকেয়া নয়`
                            : `Tracked in ${order.courierName || 'Courier'} Khata — not counted as customer due`}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCodSettlementMode('customer_due')}
                        className={`min-h-[44px] p-3 rounded-xl border text-left cursor-pointer transition-colors ${
                          codSettlementMode === 'customer_due'
                            ? 'bg-rose-50 border-rose-500 ring-1 ring-rose-400'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-rose-900">
                          {isBn ? 'না — বকেয়া থাকবে' : 'No — Keep customer due open'}
                        </div>
                        <div className="text-[11px] font-medium text-rose-700 mt-0.5">
                          {isBn
                            ? `ডেলিভার্ড হবে এবং ${formatMoney(fin.dueAmount, true)} বকেয়া হিসেবে তালিকা ও বিবরণে দেখাবে`
                            : `Marks Delivered with ${formatMoney(fin.dueAmount, false)} flagged as customer due`}
                        </div>
                      </button>
                    </div>
                  </div>
                )}

                {/* Return Reason Picker (per item) when marking Returned */}
                {pendingTransition.targetStage === 'Returned' && (
                  <div className="rounded-xl bg-white border border-[#EAE0C8] p-3 space-y-2.5">
                    <label className="block text-xs font-bold text-slate-900">
                      {isBn ? 'রিটার্নের কারণ নির্বাচন করুন *' : 'Return Reason *'}
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {RETURN_REASON_OPTIONS.map((reasonOpt) => {
                        const isPicked = selectedReturnReason === reasonOpt;
                        return (
                          <button
                            key={reasonOpt}
                            type="button"
                            onClick={() => {
                              setSelectedReturnReason(reasonOpt);
                              const nextPerItem: Record<number, string> = {};
                              (order.items || []).forEach((_, idx) => {
                                nextPerItem[idx] = reasonOpt;
                              });
                              setItemReturnReasons(nextPerItem);
                              if (reasonOpt === 'ড্যামেজ') {
                                setRtoCondition('damaged');
                              } else {
                                setRtoCondition('restock');
                              }
                              if (transitionError) setTransitionError(null);
                            }}
                            className={`px-2.5 py-2 rounded-lg border text-xs font-bold text-left cursor-pointer transition-colors ${
                              isPicked
                                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                                : 'bg-[#FFF9EC]/50 border-[#EAE0C8] text-slate-800 hover:border-[#0F766E]'
                            }`}
                          >
                            {reasonOpt}
                          </button>
                        );
                      })}
                    </div>

                    {Array.isArray(order.items) && order.items.length > 1 && (
                      <div className="pt-2 border-t border-[#EAE0C8]/80 space-y-2">
                        {order.items.map((item, idx) => (
                          <div
                            key={`${item.productId || idx}-${idx}`}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <span className="font-semibold text-slate-800 truncate">
                              {item.productName} × {toBanglaDigits(item.quantity || 1)}
                            </span>
                            <select
                              value={itemReturnReasons[idx] || selectedReturnReason || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setItemReturnReasons((prev) => ({ ...prev, [idx]: val }));
                                if (val === 'ড্যামেজ') setRtoCondition('damaged');
                                if (transitionError) setTransitionError(null);
                              }}
                              className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-900 outline-none focus:border-[#0F766E]"
                            >
                              <option value="">{isBn ? 'কারণ বাছুন *' : 'Select reason *'}</option>
                              {RETURN_REASON_OPTIONS.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* R4: RTO Return Condition Check */}
                {pendingTransition.requiresReturnCondition && (
                  <div className="rounded-xl bg-white border border-[#EAE0C8] p-3 space-y-2">
                    <p className="text-xs font-bold text-slate-900">
                      {isBn ? 'ফেরত আসা পণ্যের অবস্থা নির্বাচন করুন *' : 'Select returned parcel condition *'}
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRtoCondition('restock')}
                        className={`p-2.5 rounded-lg border text-xs font-bold text-left cursor-pointer ${
                          rtoCondition === 'restock'
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {isBn ? 'ভালো অবস্থায় — বিক্রিযোগ্য স্টকে ফেরত' : 'Sellable — Return to Stock'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRtoCondition('damaged')}
                        className={`p-2.5 rounded-lg border text-xs font-bold text-left cursor-pointer ${
                          rtoCondition === 'damaged'
                            ? 'bg-rose-50 border-rose-500 text-rose-900'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {isBn ? 'ক্ষতিগ্রস্ত — স্টকে যোগ হবে না' : 'Damaged — Route to Damaged Stock'}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {pendingTransition.requiresNote
                      ? isBn
                        ? 'কারণ / নোট (আবশ্যক) *'
                        : 'Reason / Note (Required) *'
                      : isBn
                      ? 'নোট (ঐচ্ছিক)'
                      : 'Note (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={transitionNote}
                    onChange={(e) => {
                      setTransitionNote(e.target.value);
                      if (transitionError) setTransitionError(null);
                    }}
                    placeholder={
                      isBn ? 'বিস্তারিত কারণ বা মন্তব্য লিখুন...' : 'Enter reason or note...'
                    }
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingTransition(null)}
                    className="h-9 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    {isBn ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className={`h-9 px-4 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                      pendingTransition.tone === 'danger'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-[#0F766E] hover:bg-[#0B5D56]'
                    }`}
                  >
                    {isBn ? 'নিশ্চিত করুন' : 'Confirm Change'}
                  </button>
                </div>
              </form>
            )}

            {/* R8: Super Admin Correction Override Panel */}
            {showCorrectionPanel && isSuperAdmin && (
              <form
                onSubmit={handleConfirmCorrection}
                className="rounded-xl border-2 border-[#F2A007] bg-amber-50/70 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs sm:text-sm font-extrabold text-amber-950 flex items-center gap-1.5">
                    <AlertOctagon className="w-4 h-4 text-[#F2A007]" />
                    <span>{isBn ? 'সুপার অ্যাডমিন স্ট্যাটাস সংশোধন' : 'Super Admin Status Correction'}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCorrectionPanel(false)}
                    className="text-xs font-bold text-amber-800 cursor-pointer"
                  >
                    {isBn ? 'বন্ধ' : 'Close'}
                  </button>
                </div>

                {correctionError && (
                  <p className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                    {correctionError}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-amber-950 mb-1">
                      {isBn ? 'নতুন স্ট্যাটাস নির্বাচন করুন *' : 'Target Stage *'}
                    </label>
                    <select
                      value={correctionTarget}
                      onChange={(e) => setCorrectionTarget(e.target.value as CanonicalOrderStage)}
                      className="w-full h-10 px-3 rounded-xl border border-amber-300 bg-white text-xs font-bold text-slate-900 outline-none"
                    >
                      {ALL_CANONICAL_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {isBn ? STAGE_META[st].labelBn : STAGE_META[st].labelEn}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-amber-950 mb-1">
                      {isBn ? 'সংশোধনের কারণ (আবশ্যক) *' : 'Correction Reason (Mandatory) *'}
                    </label>
                    <input
                      type="text"
                      value={correctionNote}
                      onChange={(e) => {
                        setCorrectionNote(e.target.value);
                        if (correctionError) setCorrectionError(null);
                      }}
                      placeholder={isBn ? 'কেন স্ট্যাটাস সংশোধন করা হচ্ছে...' : 'Why is this correction needed...'}
                      className="w-full h-10 px-3 rounded-xl border border-amber-300 bg-white text-xs text-slate-900 outline-none"
                    />
                  </div>
                </div>

                {correctionTarget === 'Returned' && (
                  <div className="rounded-xl bg-white border border-amber-300 p-3 space-y-2">
                    <label className="block text-xs font-bold text-slate-900">
                      {isBn ? 'রিটার্নের কারণ নির্বাচন করুন *' : 'Return Reason *'}
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {RETURN_REASON_OPTIONS.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setCorrectionReturnReason(opt);
                            const map: Record<number, string> = {};
                            (order.items || []).forEach((_, idx) => {
                              map[idx] = opt;
                            });
                            setCorrectionItemReasons(map);
                            if (correctionError) setCorrectionError(null);
                          }}
                          className={`px-2.5 py-2 rounded-lg border text-xs font-bold text-left cursor-pointer ${
                            correctionReturnReason === opt
                              ? 'bg-[#0F766E] border-[#0F766E] text-white'
                              : 'bg-[#FFF9EC]/50 border-[#EAE0C8] text-slate-800 hover:border-[#0F766E]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCorrectionPanel(false)}
                    className="h-9 px-3.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    {isBn ? 'বাতিল' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    {isBn ? 'সংশোধন সংরক্ষণ করুন' : 'Save Correction'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
