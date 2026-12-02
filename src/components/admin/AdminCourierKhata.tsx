import React, { useMemo, useState } from 'react';
import {
  Wallet,
  Truck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Search,
  Printer,
  Download,
  RotateCcw,
  ExternalLink,
  X,
  Check,
  TrendingUp,
  Upload,
  Eye,
  Trash2,
  ArrowUpRight,
} from 'lucide-react';
import { CourierInvoiceRecord, Order, SiteSettings } from '../../types';
import {
  SINGLE_COURIER_REGISTRY,
  computeCourierKhataSummary,
  getCourierKhataStoredData,
  buildCourierTrackingUrl,
  isCourierConnectedInHub,
  CourierSettlementRecord,
  CourierClaimRecord,
  CourierMetaProfile,
  EnrichedCourierOrder,
} from '../../utils/deliveryZoneHelper';
import { useCourierIntegrationStatus } from '../../hooks/useCourierIntegrationStatus';
import {
  getCourierInvoicesFromDB,
  saveCourierInvoiceToDB,
  resolveCourierInvoiceDataUrl,
  deleteCourierInvoiceFromDB,
} from '../../lib/firebase';
import { CourierKhataCard } from './CourierKhataCard';
import { SharedPrintModal } from './SharedPrintModal';
import { type HandoverManifestGroup } from '../../utils/orderPrintSystem';
import { computeOrderFinancials } from '../../utils/orderStatusMachine';
import { useHistoryModal } from '../../utils/navigationHistory';

interface AdminCourierKhataProps {
  orders: Order[];
  settings?: SiteSettings;
  onUpdateSettings?: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  onUpdateOrder?: (orderId: string, data: Partial<Order>) => Promise<void> | void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onLogActivity?: (action: string, details: string, orderId?: string) => void;
  onDirtyStateChange?: (dirty: boolean) => void;
  onNavigateToIntegration?: () => void;
  initialCourierFilter?: KhataCourierTab | null;
}

export type KhataCourierTab = 'all' | 'steadfast' | 'pathao' | 'redx' | 'carrybee';
type KhataWorkspaceTab =
  | 'held_orders'
  | 'running_parcels'
  | 'settlements_recon'
  | 'rto_claims'
  | 'reports_trends'
  | 'invoices';
type PeriodFilterKey = 'all_time' | '7_days' | '3_days';
type AgingFilterKey = 'all' | '0-3' | '4-7' | '7+' | 'custom';

const TEAL_PRIMARY = '#0F766E';
const MARIGOLD_ACCENT = '#F2A007';

async function compressInvoiceImageIfNeeded(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি'));
    reader.readAsDataURL(file);
  });

  if (!file.type.startsWith('image/') || file.size <= 400 * 1024) {
    return { dataUrl: rawDataUrl, mimeType: file.type || 'image/jpeg' };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1600;
      let width = img.width;
      let height = img.height;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawDataUrl, mimeType: file.type });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outUrl = canvas.toDataURL('image/jpeg', 0.8);
      resolve({ dataUrl: outUrl, mimeType: 'image/jpeg' });
    };
    img.onerror = () => resolve({ dataUrl: rawDataUrl, mimeType: file.type });
    img.src = rawDataUrl;
  });
}

export const AdminCourierKhata: React.FC<AdminCourierKhataProps> = ({
  orders,
  settings,
  onUpdateSettings,
  onUpdateOrder,
  showToast: externalShowToast,
  onLogActivity,
  onDirtyStateChange,
  onNavigateToIntegration,
  initialCourierFilter = null,
}) => {
  const { hubStatusMap } = useCourierIntegrationStatus();
  const connectedCouriers = useMemo(
    () =>
      SINGLE_COURIER_REGISTRY.filter((c) =>
        isCourierConnectedInHub(c.id, settings, hubStatusMap, orders)
      ),
    [settings, hubStatusMap, orders]
  );
  const connectedCourierIds = useMemo(
    () => new Set<string>(connectedCouriers.map((c) => c.id)),
    [connectedCouriers]
  );

  const [selectedCourierTab, setSelectedCourierTab] = useState<KhataCourierTab>(
    initialCourierFilter || 'all'
  );

  React.useEffect(() => {
    if (initialCourierFilter) {
      setSelectedCourierTab(initialCourierFilter);
    }
  }, [initialCourierFilter]);
  const [workspaceTab, setWorkspaceTab] = useState<KhataWorkspaceTab>('held_orders');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilterKey>('all_time');
  const [agingFilter, setAgingFilter] = useState<AgingFilterKey>('all');
  const [customDueMode, setCustomDueMode] = useState<'days' | 'date_range'>('days');
  const [customDaysOperator, setCustomDaysOperator] = useState<'lte' | 'gte'>('lte');
  const [customDaysValue, setCustomDaysValue] = useState<string>('5');
  const [customFromDate, setCustomFromDate] = useState<string>('');
  const [customToDate, setCustomToDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [localToast, setLocalToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (externalShowToast) {
      externalShowToast(msg, type);
    } else {
      setLocalToast({ msg, type });
      setTimeout(() => setLocalToast(null), 2600);
    }
  };

  // Part 1: Inline locked zone rates on each courier card
  const [editingRateCourierId, setEditingRateCourierId] = useState<
    'steadfast' | 'pathao' | 'redx' | 'carrybee' | null
  >(null);
  const [rateDraft, setRateDraft] = useState<{ inside: number; sub: number; outside: number } | null>(null);
  const [isSavingCardRates, setIsSavingCardRates] = useState(false);

  React.useEffect(() => {
    onDirtyStateChange?.(Boolean(editingRateCourierId));
  }, [editingRateCourierId, onDirtyStateChange]);

  React.useEffect(() => {
    return () => {
      onDirtyStateChange?.(false);
    };
  }, [onDirtyStateChange]);

  React.useEffect(() => {
    if (!editingRateCourierId) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [editingRateCourierId]);

  // Part 4: Courier Invoices (Admin-only Firestore collection)
  const [invoices, setInvoices] = useState<CourierInvoiceRecord[]>([]);
  const [isLoadingInvoices, setIsLoadingInvoices] = useState(false);
  const [invoiceCourierId, setInvoiceCourierId] = useState<'steadfast' | 'pathao' | 'redx' | 'carrybee'>('steadfast');
  const [invoiceDate, setInvoiceDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [invoiceSettlementId, setInvoiceSettlementId] = useState<string>('');
  const [invoiceNote, setInvoiceNote] = useState<string>('');
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [isUploadingInvoice, setIsUploadingInvoice] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState<{ record: CourierInvoiceRecord; resolvedUrl: string } | null>(null);
  const [deleteInvoiceTarget, setDeleteInvoiceTarget] = useState<CourierInvoiceRecord | null>(null);
  const [isDeletingInvoice, setIsDeletingInvoice] = useState(false);

  React.useEffect(() => {
    let active = true;
    setIsLoadingInvoices(true);
    getCourierInvoicesFromDB()
      .then((list) => {
        if (active) setInvoices(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingInvoices(false);
      });
    return () => {
      active = false;
    };
  }, []);

  React.useEffect(() => {
    if (selectedCourierTab !== 'all') {
      setInvoiceCourierId(selectedCourierTab);
    }
  }, [selectedCourierTab]);

  // One-Click "আদায়" confirmation popup state
  const [oneClickOrder, setOneClickOrder] = useState<EnrichedCourierOrder | null>(null);
  const [oneClickAmount, setOneClickAmount] = useState<string>('');
  const [oneClickCourierFee, setOneClickCourierFee] = useState<string>('');
  const [oneClickMethod, setOneClickMethod] = useState<'ব্যাংক' | 'বিকাশ' | 'নগদ' | 'অন্যান্য'>('ব্যাংক');
  const [oneClickTrxId, setOneClickTrxId] = useState<string>('');
  const [oneClickNote, setOneClickNote] = useState<string>('');
  const [isSubmittingOneClick, setIsSubmittingOneClick] = useState(false);

  // Bulk Settlement state
  const [selectedOrderIdsForBulk, setSelectedOrderIdsForBulk] = useState<string[]>([]);
  const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
  const [bulkCourierId, setBulkCourierId] = useState<'steadfast' | 'pathao' | 'redx' | 'carrybee'>('steadfast');
  const [bulkMode, setBulkMode] = useState<'selected' | 'oldest_first'>('oldest_first');
  const [bulkAmountInput, setBulkAmountInput] = useState<string>('');
  const [bulkMethod, setBulkMethod] = useState<'ব্যাংক' | 'বিকাশ' | 'নগদ' | 'অন্যান্য'>('ব্যাংক');
  const [bulkTrxId, setBulkTrxId] = useState<string>('');
  const [bulkNote, setBulkNote] = useState<string>('');
  const [isSubmittingBulk, setIsSubmittingBulk] = useState(false);

  // Courier Profile Editor Modal
  const [editingProfileCourierId, setEditingProfileCourierId] = useState<
    'steadfast' | 'pathao' | 'redx' | 'carrybee' | null
  >(null);
  const [profileForm, setProfileForm] = useState<CourierMetaProfile | null>(null);

  // Statement Reconciliation input state
  const [reconInputText, setReconInputText] = useState('');

  // New Claim Form state
  const [claimCourierId, setClaimCourierId] = useState<'steadfast' | 'pathao' | 'redx' | 'carrybee'>('steadfast');
  const [claimOrderId, setClaimOrderId] = useState('');
  const [claimTrackingId, setClaimTrackingId] = useState('');
  const [claimCustomerName, setClaimCustomerName] = useState('');
  const [claimType, setClaimType] = useState<'হারানো পার্সেল' | 'ক্ষতিগ্রস্ত পার্সেল'>('হারানো পার্সেল');
  const [claimAmount, setClaimAmount] = useState('');
  const [claimNote, setClaimNote] = useState('');

  // Printable Handover Sheet modal
  const [isHandoverPrintOpen, setIsHandoverPrintOpen] = useState(false);

  // Printable Settlement Statement modal
  const [printSettlementRecord, setPrintSettlementRecord] =
    useState<CourierSettlementRecord | null>(null);

  useHistoryModal(Boolean(previewInvoice), () => setPreviewInvoice(null), 'khata-invoice-preview-modal');
  useHistoryModal(
    Boolean(deleteInvoiceTarget),
    () => {
      if (!isDeletingInvoice) setDeleteInvoiceTarget(null);
    },
    'khata-invoice-delete-modal'
  );
  useHistoryModal(Boolean(oneClickOrder), () => setOneClickOrder(null), 'khata-one-click-modal');
  useHistoryModal(isBulkModalOpen, () => setIsBulkModalOpen(false), 'khata-bulk-settlement-modal');
  useHistoryModal(Boolean(editingProfileCourierId), () => setEditingProfileCourierId(null), 'khata-profile-edit-modal');
  useHistoryModal(isHandoverPrintOpen, () => setIsHandoverPrintOpen(false), 'khata-handover-print-modal');
  useHistoryModal(Boolean(printSettlementRecord), () => setPrintSettlementRecord(null), 'khata-settlement-print-modal');

  // Keep active tabs, dialogs, and courier selectors strictly scoped to connected couriers
  React.useEffect(() => {
    if (selectedCourierTab !== 'all' && !connectedCourierIds.has(selectedCourierTab)) {
      setSelectedCourierTab('all');
    }
    if (editingRateCourierId && !connectedCourierIds.has(editingRateCourierId)) {
      setEditingRateCourierId(null);
      setRateDraft(null);
    }
    if (editingProfileCourierId && !connectedCourierIds.has(editingProfileCourierId)) {
      setEditingProfileCourierId(null);
      setProfileForm(null);
    }
    if (oneClickOrder && !connectedCourierIds.has(oneClickOrder.courierId)) {
      setOneClickOrder(null);
    }
    if (connectedCouriers.length > 0) {
      const firstId = connectedCouriers[0].id;
      if (!connectedCourierIds.has(bulkCourierId)) setBulkCourierId(firstId);
      if (!connectedCourierIds.has(invoiceCourierId)) setInvoiceCourierId(firstId);
      if (!connectedCourierIds.has(claimCourierId)) setClaimCourierId(firstId);
    } else if (isBulkModalOpen) {
      setIsBulkModalOpen(false);
    }
  }, [
    connectedCouriers,
    connectedCourierIds,
    selectedCourierTab,
    editingRateCourierId,
    editingProfileCourierId,
    oneClickOrder,
    bulkCourierId,
    invoiceCourierId,
    claimCourierId,
    isBulkModalOpen,
  ]);

  const summary = useMemo(
    () => computeCourierKhataSummary(orders, settings, undefined, { connectedCourierIds }),
    [orders, settings, connectedCourierIds]
  );

  // Filter helpers
  const matchesSearch = (eo: EnrichedCourierOrder) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.trim().toLowerCase();
    const idMatch = String(eo.order.id || '').toLowerCase().includes(q);
    const trackMatch = String(eo.trackingId || '').toLowerCase().includes(q);
    const phoneMatch = String(
      eo.order.deliveryMobile || eo.order.customerMobile || eo.order.customerPhone || eo.order.phone || ''
    )
      .toLowerCase()
      .includes(q);
    const nameMatch = String(eo.order.deliveryName || eo.order.customerName || '')
      .toLowerCase()
      .includes(q);
    return idMatch || trackMatch || phoneMatch || nameMatch;
  };

  const matchesCourierTab = (eo: EnrichedCourierOrder) => {
    if (eo.courierId === 'unassigned' || !connectedCourierIds.has(eo.courierId)) return false;
    if (selectedCourierTab === 'all') return true;
    return eo.courierId === selectedCourierTab;
  };

  const matchesPeriod = (eo: EnrichedCourierOrder) => {
    if (periodFilter === 'all_time') return true;
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const cutoff = periodFilter === '3_days' ? now - 3 * dayMs : now - 7 * dayMs;
    return eo.deliveredDateMs >= cutoff || eo.createdDateMs >= cutoff;
  };

  const matchesAgingOrCustom = (eo: EnrichedCourierOrder) => {
    if (agingFilter === 'all') return true;
    if (agingFilter !== 'custom') return eo.agingBucket === agingFilter;

    if (customDueMode === 'days') {
      const n = Math.max(0, Number(customDaysValue) || 0);
      return customDaysOperator === 'lte'
        ? eo.daysSinceDelivered <= n
        : eo.daysSinceDelivered >= n;
    }

    const fromMs = customFromDate ? new Date(`${customFromDate}T00:00:00`).getTime() : null;
    const toMs = customToDate ? new Date(`${customToDate}T23:59:59`).getTime() : null;
    if (fromMs !== null && !Number.isNaN(fromMs) && eo.deliveredDateMs < fromMs) return false;
    if (toMs !== null && !Number.isNaN(toMs) && eo.deliveredDateMs > toMs) return false;
    return true;
  };

  // Filtered Held Orders (Unsettled Delivered COD Orders)
  const filteredHeldOrders = useMemo(() => {
    return summary.allEnrichedOrders
      .filter(
        (eo) =>
          eo.isDelivered &&
          !eo.isCodSettled &&
          eo.netReceivableFromOrder > 0 &&
          matchesCourierTab(eo) &&
          matchesPeriod(eo) &&
          matchesSearch(eo) &&
          matchesAgingOrCustom(eo)
      )
      .sort((a, b) => a.deliveredDateMs - b.deliveredDateMs);
  }, [
    summary,
    selectedCourierTab,
    periodFilter,
    searchQuery,
    agingFilter,
    customDueMode,
    customDaysOperator,
    customDaysValue,
    customFromDate,
    customToDate,
  ]);

  const filteredHeldNetTotal = useMemo(
    () => filteredHeldOrders.reduce((sum, eo) => sum + eo.netReceivableFromOrder, 0),
    [filteredHeldOrders]
  );

  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (!connectedCourierIds.has(inv.courierId)) return false;
      if (selectedCourierTab !== 'all' && inv.courierId !== selectedCourierTab) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          inv.fileName.toLowerCase().includes(q) ||
          inv.courierName.toLowerCase().includes(q) ||
          (inv.note || '').toLowerCase().includes(q) ||
          (inv.settlementTrxId || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [invoices, connectedCourierIds, selectedCourierTab, searchQuery]);

  // Filtered Running Parcels
  const filteredRunningParcels = useMemo(() => {
    return summary.allEnrichedOrders
      .filter(
        (eo) => eo.isRunningParcel && matchesCourierTab(eo) && matchesSearch(eo)
      )
      .sort((a, b) => a.createdDateMs - b.createdDateMs);
  }, [summary, selectedCourierTab, searchQuery]);

  // Unified Handover Manifest Groups (shared with orderPrintSystem Part A.6)
  const handoverManifestGroups = useMemo<HandoverManifestGroup[]>(() => {
    const sourceParcels =
      filteredRunningParcels.length > 0
        ? filteredRunningParcels
        : summary.allEnrichedOrders.filter((eo) => {
            const st = String(eo.order.orderStatus || '');
            return (
              !eo.isDelivered &&
              st !== 'Returned' &&
              st !== 'Cancelled' &&
              st !== 'Refunded' &&
              matchesCourierTab(eo)
            );
          });

    const courierHubMap = new Map<string, string>();
    summary.courierList.forEach((c) => {
      if (c.profile?.hubName) {
        courierHubMap.set(c.courierName, c.profile.hubName);
      }
    });

    const grouped = new Map<string, HandoverManifestGroup>();
    sourceParcels.forEach((eo) => {
      const cName = eo.courierName || eo.order.courierName || 'কুরিয়ার';
      if (!grouped.has(cName)) {
        grouped.set(cName, {
          courierName: cName,
          hubName: courierHubMap.get(cName),
          rows: [],
        });
      }
      const fin = computeOrderFinancials(eo.order, settings);
      const areaParts = [
        eo.order.upazila,
        eo.order.district,
        eo.order.deliveryZone,
      ].filter((v, idx, arr) => v && String(v).trim() && arr.indexOf(v) === idx);
      const areaLabel =
        areaParts.join(', ') ||
        String(eo.order.fullAddress || eo.order.deliveryAddress || eo.order.address || '').trim();

      grouped.get(cName)!.rows.push({
        order: eo.order,
        courierName: cName,
        trackingId: eo.trackingId || eo.order.trackingNumber || eo.order.consignmentId || undefined,
        codAmount: Math.max(0, fin.dueAmount),
        areaLabel,
      });
    });

    return Array.from(grouped.values());
  }, [filteredRunningParcels, summary, selectedCourierTab, settings]);

  // Filtered RTO / Returned Parcels
  const filteredRtoParcels = useMemo(() => {
    return summary.allEnrichedOrders.filter((eo) => {
      const st = String(eo.order.orderStatus || (eo.order as any).status || '');
      return (
        (st === 'Returned' ||
          st === 'Refunded' ||
          String(eo.order.courierStatus || '').toLowerCase().includes('return')) &&
        matchesCourierTab(eo) &&
        matchesSearch(eo)
      );
    });
  }, [summary, selectedCourierTab, searchQuery]);

  // D23: Open One-Click Collection Confirmation
  const openOneClickModal = (eo: EnrichedCourierOrder) => {
    setOneClickOrder(eo);
    setOneClickAmount(String(eo.netReceivableFromOrder));
    setOneClickCourierFee(String(eo.actualCourierBill));
    setOneClickMethod('ব্যাংক');
    setOneClickTrxId('');
    setOneClickNote('');
  };

  // D23: Confirm One-Click "টাকা আদায় হয়েছে"
  const handleConfirmOneClickCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oneClickOrder || !onUpdateSettings) return;
    setIsSubmittingOneClick(true);
    try {
      const collectedAmt = Math.max(0, Number(oneClickAmount) || 0);
      const courierFeeAmt = Math.max(0, Number(oneClickCourierFee) || 0);
      const nowIso = new Date().toISOString();
      const stored = getCourierKhataStoredData(settings);

      const maxExpectedNet = Math.max(
        0,
        oneClickOrder.codCollectibleAmount -
          courierFeeAmt -
          oneClickOrder.codFeeAmount -
          oneClickOrder.returnChargeAmount
      );
      const prevSettled = oneClickOrder.settledAmount || 0;
      const totalSettledForOrder = prevSettled + collectedAmt;
      const isFullySettled = totalSettledForOrder >= maxExpectedNet;

      const settlementId = `stl_${Date.now()}`;
      const cid =
        oneClickOrder.courierId !== 'unassigned' ? oneClickOrder.courierId : 'steadfast';

      const newSettlement: CourierSettlementRecord = {
        id: settlementId,
        courierId: cid,
        courierName: oneClickOrder.courierName || 'SteadFast',
        amount: collectedAmt,
        grossAmount: oneClickOrder.codCollectibleAmount,
        courierFeeDeducted: courierFeeAmt,
        codFeeDeducted: oneClickOrder.codFeeAmount,
        returnChargeDeducted: oneClickOrder.returnChargeAmount,
        method: oneClickMethod,
        referenceTrxId: oneClickTrxId.trim() || `REF-${Date.now().toString().slice(-6)}`,
        date: nowIso,
        createdAt: nowIso,
        orderIds: [oneClickOrder.order.id],
        note:
          oneClickNote.trim() ||
          (isFullySettled
            ? `অর্ডার #${oneClickOrder.order.id} পূর্ণ আদায়`
            : `অর্ডার #${oneClickOrder.order.id} আংশিক আদায় (৳${collectedAmt})`),
      };

      const prevOrderEntry = stored.orderLedgerMap[oneClickOrder.order.id] || {
        orderId: oneClickOrder.order.id,
      };
      const updatedOrderLedgerMap = {
        ...stored.orderLedgerMap,
        [oneClickOrder.order.id]: {
          ...prevOrderEntry,
          orderId: oneClickOrder.order.id,
          courierBill: courierFeeAmt,
          codSettled: isFullySettled,
          codSettledAt: nowIso,
          codSettledAmount: totalSettledForOrder,
          codSettlementId: settlementId,
          codSettlementMethod: oneClickMethod,
          codSettlementTrxId: newSettlement.referenceTrxId,
        },
      };

      await onUpdateSettings({
        courierKhataData: {
          ...stored,
          settlements: [newSettlement, ...stored.settlements],
          orderLedgerMap: updatedOrderLedgerMap,
        },
      } as any);

      if (onUpdateOrder) {
        await onUpdateOrder(oneClickOrder.order.id, {
          courierBill: courierFeeAmt,
          codSettled: isFullySettled,
          codSettledAt: nowIso,
        } as any);
      }

      onLogActivity?.(
        'Courier COD Collected',
        `কুরিয়ার খাতা: অর্ডার #${oneClickOrder.order.id} (${oneClickOrder.courierName}) থেকে ৳${collectedAmt} আদায় রেকর্ড করা হয়েছে (${oneClickMethod}, TrxID: ${newSettlement.referenceTrxId})`,
        oneClickOrder.order.id
      );

      showToast(
        isFullySettled
          ? `অর্ডার #${oneClickOrder.order.id}-এর ৳${collectedAmt} আদায় সম্পন্ন হয়েছে!`
          : `অর্ডার #${oneClickOrder.order.id}-এর আংশিক ৳${collectedAmt} আদায় রেকর্ড হয়েছে (বাকি টাকা পাওনা তালিকায় থাকবে)`,
        'success'
      );
      setOneClickOrder(null);
    } catch {
      showToast('টাকা আদায় রেকর্ড করতে সমস্যা হয়েছে', 'error');
    } finally {
      setIsSubmittingOneClick(false);
    }
  };

  // D16 & D18f: Open Bulk Settlement Modal
  const openBulkSettlementModal = (
    defaultCourier?: 'steadfast' | 'pathao' | 'redx' | 'carrybee'
  ) => {
    if (connectedCouriers.length === 0) {
      showToast('প্রথমে ইন্টিগ্রেশন থেকে একটি কুরিয়ার সংযুক্ত করুন', 'info');
      return;
    }
    const candidateId =
      defaultCourier && connectedCourierIds.has(defaultCourier)
        ? defaultCourier
        : selectedCourierTab !== 'all' && connectedCourierIds.has(selectedCourierTab)
        ? selectedCourierTab
        : connectedCouriers[0].id;
    const cid = candidateId;
    setBulkCourierId(cid);
    const selectedOrders = filteredHeldOrders.filter((eo) =>
      selectedOrderIdsForBulk.includes(eo.order.id)
    );
    if (selectedOrders.length > 0) {
      setBulkMode('selected');
      const sum = selectedOrders.reduce((s, o) => s + o.netReceivableFromOrder, 0);
      setBulkAmountInput(String(sum));
    } else {
      setBulkMode('oldest_first');
      const cSummary = summary.couriers[cid];
      setBulkAmountInput(String(cSummary?.netReceivableNow || 0));
    }
    setBulkMethod('ব্যাংক');
    setBulkTrxId('');
    setBulkNote('');
    setIsBulkModalOpen(true);
  };

  // D16 & D18f: Confirm Bulk Settlement
  const handleConfirmBulkSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateSettings) return;
    const targetAmount = Math.max(0, Number(bulkAmountInput) || 0);
    if (targetAmount <= 0) {
      showToast('সঠিক টাকার পরিমাণ লিখুন', 'error');
      return;
    }

    setIsSubmittingBulk(true);
    try {
      const nowIso = new Date().toISOString();
      const stored = getCourierKhataStoredData(settings);
      const settlementId = `stl_bulk_${Date.now()}`;
      const cEntry = connectedCouriers.find((c) => c.id === bulkCourierId);
      if (!cEntry) {
        showToast('সংযুক্ত কুরিয়ার নির্বাচন করুন', 'error');
        return;
      }

      const candidateOrders =
        bulkMode === 'selected' && selectedOrderIdsForBulk.length > 0
          ? summary.allEnrichedOrders.filter(
              (eo) =>
                selectedOrderIdsForBulk.includes(eo.order.id) &&
                eo.isDelivered &&
                !eo.isCodSettled
            )
          : summary.couriers[bulkCourierId].heldOrders
              .slice()
              .sort((a, b) => a.deliveredDateMs - b.deliveredDateMs);

      let remainingToAllocate = targetAmount;
      const affectedOrderIds: string[] = [];
      const updatedMap = { ...stored.orderLedgerMap };
      let grossSum = 0;
      let feeSum = 0;
      let codFeeSum = 0;

      for (const eo of candidateOrders) {
        if (remainingToAllocate <= 0) break;
        const needed = eo.netReceivableFromOrder;
        const allocated = Math.min(needed, remainingToAllocate);
        remainingToAllocate -= allocated;
        affectedOrderIds.push(eo.order.id);
        grossSum += eo.codCollectibleAmount;
        feeSum += eo.actualCourierBill;
        codFeeSum += eo.codFeeAmount;

        const prevEntry = updatedMap[eo.order.id] || { orderId: eo.order.id };
        const newSettledTotal = (eo.settledAmount || 0) + allocated;
        const isFull = newSettledTotal >= needed;

        updatedMap[eo.order.id] = {
          ...prevEntry,
          orderId: eo.order.id,
          codSettled: isFull,
          codSettledAt: nowIso,
          codSettledAmount: newSettledTotal,
          codSettlementId: settlementId,
          codSettlementMethod: bulkMethod,
          codSettlementTrxId: bulkTrxId.trim() || `BULK-${Date.now().toString().slice(-6)}`,
        };
      }

      const newSettlement: CourierSettlementRecord = {
        id: settlementId,
        courierId: bulkCourierId,
        courierName: cEntry.name,
        amount: targetAmount,
        grossAmount: grossSum,
        courierFeeDeducted: feeSum,
        codFeeDeducted: codFeeSum,
        method: bulkMethod,
        referenceTrxId: bulkTrxId.trim() || `BULK-${Date.now().toString().slice(-6)}`,
        date: nowIso,
        createdAt: nowIso,
        orderIds: affectedOrderIds,
        note:
          bulkNote.trim() ||
          `${cEntry.name} বাল্ক সেটেলমেন্ট (${affectedOrderIds.length}টি অর্ডার সমন্বিত)`,
      };

      await onUpdateSettings({
        courierKhataData: {
          ...stored,
          settlements: [newSettlement, ...stored.settlements],
          orderLedgerMap: updatedMap,
        },
      } as any);

      onLogActivity?.(
        'Courier Bulk Settlement',
        `কুরিয়ার খাতা বাল্ক আদায়: ${cEntry.name} থেকে ৳${targetAmount} (${affectedOrderIds.length}টি অর্ডার, মাধ্যম: ${bulkMethod}, TrxID: ${newSettlement.referenceTrxId})`
      );

      setSelectedOrderIdsForBulk([]);
      setIsBulkModalOpen(false);
      showToast(
        `${cEntry.name} থেকে ৳${targetAmount} আদায় সফলভাবে রেকর্ড করা হয়েছে (${affectedOrderIds.length}টি অর্ডার)`,
        'success'
      );
    } catch {
      showToast('বাল্ক সেটেলমেন্ট সংরক্ষণ করা যায়নি', 'error');
    } finally {
      setIsSubmittingBulk(false);
    }
  };

  // D25c: Undo / Reverse a Settlement Entry (with Activity Log)
  const handleUndoSettlement = async (record: CourierSettlementRecord) => {
    if (!onUpdateSettings) return;
    try {
      const nowIso = new Date().toISOString();
      const stored = getCourierKhataStoredData(settings);
      const updatedSettlements = stored.settlements.map((s) =>
        s.id === record.id
          ? {
              ...s,
              isUndone: true,
              undoneAt: nowIso,
              undoneReason: 'অ্যাডমিন কর্তৃক সংশোধন/বাতিল',
            }
          : s
      );

      const updatedMap = { ...stored.orderLedgerMap };
      for (const oid of record.orderIds || []) {
        if (updatedMap[oid]) {
          updatedMap[oid] = {
            ...updatedMap[oid],
            codSettled: false,
            codSettledAmount: 0,
            codSettledAt: undefined,
            codSettlementId: undefined,
          };
        }
      }

      await onUpdateSettings({
        courierKhataData: {
          ...stored,
          settlements: updatedSettlements,
          orderLedgerMap: updatedMap,
        },
      } as any);

      onLogActivity?.(
        'Courier Settlement Reversed',
        `কুরিয়ার খাতা সংশোধন (Undo): ${record.courierName}-এর ৳${record.amount} আদায় এন্ট্রি (${record.referenceTrxId}) বাতিল করে পুনরায় পাওনা তালিকায় ফেরত নেওয়া হয়েছে।`
      );

      showToast(
        `সেটেলমেন্ট এন্ট্রি (#${record.referenceTrxId}) বাতিল করা হয়েছে এবং অর্ডারগুলো পুনরায় পাওনা তালিকায় যুক্ত হয়েছে`,
        'info'
      );
    } catch {
      showToast('সেটেলমেন্ট এন্ট্রি সংশোধন করা যায়নি', 'error');
    }
  };

  // D27b: Mark RTO / Returned Parcel as Physically Received Back ("হাতে পেয়েছি")
  const handleToggleRtoReceived = async (eo: EnrichedCourierOrder) => {
    if (!onUpdateSettings) return;
    const nextVal = !eo.rtoReceivedBack;
    const nowIso = new Date().toISOString();
    try {
      const stored = getCourierKhataStoredData(settings);
      const prevEntry = stored.orderLedgerMap[eo.order.id] || { orderId: eo.order.id };
      await onUpdateSettings({
        courierKhataData: {
          ...stored,
          orderLedgerMap: {
            ...stored.orderLedgerMap,
            [eo.order.id]: {
              ...prevEntry,
              orderId: eo.order.id,
              rtoReceivedBack: nextVal,
              rtoReceivedAt: nextVal ? nowIso : undefined,
            },
          },
        },
      } as any);

      showToast(
        nextVal
          ? `রিটার্ন অর্ডার #${eo.order.id} প্রোডাক্ট হাতে পেয়েছি হিসেবে চিহ্নিত হয়েছে`
          : `রিটার্ন অর্ডার #${eo.order.id} অপেক্ষমাণ হিসেবে চিহ্নিত হয়েছে`,
        'success'
      );
    } catch {
      showToast('রিটার্ন স্ট্যাটাস আপডেট করা যায়নি', 'error');
    }
  };

  // D25b: Add Lost/Damaged Parcel Claim
  const handleAddClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateSettings) return;
    if (!claimOrderId.trim() || !claimAmount.trim()) {
      showToast('অর্ডার আইডি এবং দাবিকৃত টাকার পরিমাণ লিখুন', 'error');
      return;
    }
    try {
      const stored = getCourierKhataStoredData(settings);
      const cEntry = connectedCouriers.find((c) => c.id === claimCourierId);
      if (!cEntry) {
        showToast('সংযুক্ত কুরিয়ার নির্বাচন করুন', 'error');
        return;
      }
      const newClaim: CourierClaimRecord = {
        id: `clm_${Date.now()}`,
        courierId: claimCourierId,
        courierName: cEntry.name,
        orderId: claimOrderId.trim(),
        trackingId: claimTrackingId.trim() || 'N/A',
        customerName: claimCustomerName.trim() || 'গ্রাহক',
        claimType,
        claimAmount: Math.max(0, Number(claimAmount) || 0),
        status: 'দাবি করা হয়েছে',
        createdAt: new Date().toISOString(),
        note: claimNote.trim(),
      };
      await onUpdateSettings({
        courierKhataData: {
          ...stored,
          claims: [newClaim, ...stored.claims],
        },
      } as any);
      setClaimOrderId('');
      setClaimTrackingId('');
      setClaimCustomerName('');
      setClaimAmount('');
      setClaimNote('');
      showToast('ক্ষতিপূরণ দাবি (Claim) সফলভাবে যুক্ত হয়েছে', 'success');
    } catch {
      showToast('দাবি সংরক্ষণ করা যায়নি', 'error');
    }
  };

  const handleUpdateClaimStatus = async (
    claimId: string,
    status: CourierClaimRecord['status']
  ) => {
    if (!onUpdateSettings) return;
    try {
      const stored = getCourierKhataStoredData(settings);
      const updatedClaims = stored.claims.map((c) =>
        c.id === claimId ? { ...c, status, updatedAt: new Date().toISOString() } : c
      );
      await onUpdateSettings({
        courierKhataData: {
          ...stored,
          claims: updatedClaims,
        },
      } as any);
      showToast(`ক্লেইম স্ট্যাটাস "${status}"-এ আপডেট হয়েছে`, 'success');
    } catch {
      showToast('ক্লেইম আপডেট করা যায়নি', 'error');
    }
  };

  // Save Courier Profile (Star rating D26c, Hub info D27d, Private note D24f, Threshold D24a)
  const handleSaveCourierProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProfileCourierId || !profileForm || !onUpdateSettings) return;
    try {
      const stored = getCourierKhataStoredData(settings);
      await onUpdateSettings({
        courierKhataData: {
          ...stored,
          profiles: {
            ...stored.profiles,
            [editingProfileCourierId]: profileForm,
          },
        },
      } as any);
      setEditingProfileCourierId(null);
      setProfileForm(null);
      showToast('কুরিয়ার প্রোফাইল, হাব তথ্য ও রেটিং সংরক্ষিত হয়েছে', 'success');
    } catch {
      showToast('কুরিয়ার প্রোফাইল সেভ করা যায়নি', 'error');
    }
  };

  // D18c: Statement Reconciliation Parser
  const reconciliationResults = useMemo(() => {
    if (!reconInputText.trim()) return [];
    const lines = reconInputText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    return lines.map((line) => {
      // Expected format: OrderID or TrackingID [comma/tab/space] Amount
      const tokens = line.split(/[\s,\t]+/).filter(Boolean);
      const idToken = tokens[0] || '';
      const amountToken = tokens.length > 1 ? Number(tokens[tokens.length - 1].replace(/[^\d.]/g, '')) : NaN;

      const matchedOrder = summary.allEnrichedOrders.find(
        (eo) =>
          eo.order.id.toLowerCase() === idToken.toLowerCase().replace(/^#/, '') ||
          (eo.trackingId && eo.trackingId.toLowerCase() === idToken.toLowerCase())
      );

      if (!matchedOrder) {
        return {
          rawLine: line,
          idToken,
          statementAmount: Number.isFinite(amountToken) ? amountToken : null,
          matched: false,
          storeNetExpected: null,
          storeGrossCod: null,
          diff: null,
          statusBn: 'অর্ডার/ট্র্যাকিং খুঁজে পাওয়া যায়নি',
        };
      }

      const storeNet =
        matchedOrder.codCollectibleAmount -
        matchedOrder.actualCourierBill -
        matchedOrder.codFeeAmount;
      const stmtAmt = Number.isFinite(amountToken) ? amountToken : storeNet;
      const diff = stmtAmt - storeNet;

      return {
        rawLine: line,
        idToken: `#${matchedOrder.order.id}`,
        statementAmount: stmtAmt,
        matched: true,
        storeNetExpected: storeNet,
        storeGrossCod: matchedOrder.codCollectibleAmount,
        diff,
        statusBn:
          diff === 0
            ? 'হুবহু মিলেছে'
            : diff < 0
            ? `কুরিয়ার ৳${Math.abs(diff)} কম দেখিয়েছে (অতিরিক্ত চার্জ কর্তন)`
            : `কুরিয়ার ৳${diff} বেশি দেখিয়েছে`,
      };
    });
  }, [reconInputText, summary]);

  // D25d: Monthly Trend Chart Data (পাওনা বনাম আদায়)
  const monthlyTrendData = useMemo(() => {
    const bucketMap: Record<
      string,
      { monthLabel: string; grossCod: number; netReceivable: number; settledAmount: number }
    > = {};

    summary.allEnrichedOrders.forEach((eo) => {
      if (!eo.isDelivered) return;
      const d = new Date(eo.deliveredDateMs);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('bn-BD', { month: 'short', year: 'numeric' });
      if (!bucketMap[key]) {
        bucketMap[key] = { monthLabel: label, grossCod: 0, netReceivable: 0, settledAmount: 0 };
      }
      bucketMap[key].grossCod += eo.codCollectibleAmount;
      bucketMap[key].netReceivable += eo.netReceivableFromOrder;
      bucketMap[key].settledAmount += eo.settledAmount;
    });

    const list = Object.entries(bucketMap)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => val);

    if (list.length === 0) {
      const nowLabel = new Date().toLocaleDateString('bn-BD', {
        month: 'short',
        year: 'numeric',
      });
      return [{ monthLabel: nowLabel, grossCod: 0, netReceivable: 0, settledAmount: 0 }];
    }
    return list;
  }, [summary]);

  // D26d: CSV Export of Courier Khata Ledger
  const handleExportCsv = () => {
    const headers = [
      'Order ID',
      'Date',
      'Courier',
      'Tracking ID',
      'Customer Name',
      'Zone',
      'Status',
      'Gross COD (BDT)',
      'Courier Fee (BDT)',
      'COD Fee (BDT)',
      'Net Receivable (BDT)',
      'Settled Amount (BDT)',
      'Settlement Status',
      'TrxID / Reference',
    ];
    const rows = summary.allEnrichedOrders
      .filter((eo) => eo.courierId !== 'unassigned')
      .map((eo) => [
        eo.order.id,
        eo.order.createdAt || (eo.order as any).date || '',
        eo.courierName,
        eo.trackingId || '',
        `"${String(eo.order.deliveryName || eo.order.customerName || '').replace(/"/g, '""')}"`,
        eo.zoneShortBn,
        eo.order.orderStatus || (eo.order as any).status || '',
        eo.codCollectibleAmount,
        eo.actualCourierBill,
        eo.codFeeAmount,
        eo.netReceivableFromOrder,
        eo.settledAmount,
        eo.isCodSettled ? 'Settled' : 'Unsettled',
        eo.codSettlementTrxId || '',
      ]);

    const csvContent =
      '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-courier-khata-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('কুরিয়ার খাতা CSV রিপোর্ট ডাউনলোড হয়েছে', 'success');
  };

  const formatBanglaDate = (raw?: string | number) => {
    if (!raw) return '—';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return String(raw);
    return d.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  return (
    <div className="min-h-screen bg-[#FFF9EC] -m-4 sm:-m-6 p-4 sm:p-6 space-y-6">
      {localToast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl shadow-lg text-xs font-bold border ${
            localToast.type === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-[#0F766E] text-white border-[#0D655E]'
          }`}
        >
          {localToast.msg}
        </div>
      )}
      {/* Top Header & Headline Receivable */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">কুরিয়ার খাতা</h1>
            <span className="px-2.5 py-1 rounded-xl bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 text-xs font-extrabold tabular-nums">
              বকেয়া: ৳{summary.totalNetReceivableAllCouriers.toLocaleString('en-BD')}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={connectedCouriers.length === 0}
            onClick={() => openBulkSettlementModal()}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>আদায়</span>
          </button>

          <button
            type="button"
            onClick={() => setIsHandoverPrintOpen(true)}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#0F766E]" />
            <span>হ্যান্ডওভার</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#0F766E]" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* 4 Equal KPI Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 items-stretch">
        <div className="bg-teal-50/70 rounded-2xl border border-teal-200/80 shadow-sm p-4 h-full flex flex-col justify-between">
          <div className="text-xs font-bold text-teal-900">হাতে পাবো</div>
          <div className="text-xl sm:text-2xl font-extrabold text-[#0F766E] mt-2 tabular-nums">
            ৳{summary.totalNetReceivableAllCouriers.toLocaleString('en-BD')}
          </div>
        </div>

        <div className="bg-emerald-50/70 rounded-2xl border border-emerald-200/80 shadow-sm p-4 h-full flex flex-col justify-between">
          <div className="text-xs font-bold text-emerald-900">মোট আদায়</div>
          <div className="text-xl sm:text-2xl font-extrabold text-emerald-700 mt-2 tabular-nums">
            ৳{summary.totalSettledAllTimeAllCouriers.toLocaleString('en-BD')}
          </div>
        </div>

        <div className="bg-amber-50/60 rounded-2xl border border-amber-200/80 shadow-sm p-4 h-full flex flex-col justify-between">
          <div className="text-xs font-bold text-amber-900">কুরিয়ার চার্জ</div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2 tabular-nums">
            ৳{summary.totalDeductionsAllTimeAllCouriers.toLocaleString('en-BD')}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 h-full flex flex-col justify-between">
          <div className="text-xs font-bold text-slate-700">মোট পাওনা</div>
          <div className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-2 tabular-nums">
            ৳{summary.totalGrossHeldAllCouriers.toLocaleString('en-BD')}
          </div>
        </div>
      </div>

      {/* আজকের হিসাব + এই সপ্তাহ বনাম গত সপ্তাহ Strip */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4">
          <div className="text-xs font-bold text-slate-900 mb-2.5 flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#0F766E]" />
            <span>আজকের হিসাব</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
              <div className="text-slate-600 font-medium">হস্তান্তর</div>
              <div className="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">
                {summary.todaySummary.handedOverTodayCount}টি
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
              <div className="text-slate-600 font-medium">ডেলিভারি</div>
              <div className="text-lg font-extrabold text-[#0F766E] mt-0.5 tabular-nums">
                {summary.todaySummary.deliveredTodayCount}টি · ৳
                {summary.todaySummary.deliveredTodayCodAmount.toLocaleString('en-BD')}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
              <div className="text-slate-600 font-medium">আদায়</div>
              <div className="text-lg font-extrabold text-emerald-700 mt-0.5 tabular-nums">
                ৳{summary.todaySummary.settledTodayAmount.toLocaleString('en-BD')}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4">
          <div className="text-xs font-bold text-slate-900 mb-2.5 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-[#0F766E]" />
            <span>সাপ্তাহিক তুলনা</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div className="p-3 rounded-xl bg-[#0F766E]/5 border border-[#0F766E]/20">
              <div className="font-bold text-[#0F766E]">এই সপ্তাহ</div>
              <div className="mt-1 text-slate-700">
                ডেলিভারি: <strong>{summary.weeklyComparison.thisWeekDeliveredCount}টি</strong>
              </div>
              <div className="text-slate-700">
                আদায়: <strong>৳{summary.weeklyComparison.thisWeekSettled.toLocaleString('en-BD')}</strong>
              </div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/70">
              <div className="font-bold text-slate-700">গত সপ্তাহ</div>
              <div className="mt-1 text-slate-600">
                ডেলিভারি: <strong>{summary.weeklyComparison.lastWeekDeliveredCount}টি</strong>
              </div>
              <div className="text-slate-600">
                আদায়: <strong>৳{summary.weeklyComparison.lastWeekSettled.toLocaleString('en-BD')}</strong>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Per-Courier Smart Account Cards (connected couriers only — up to 3/row desktop, 2 tablet, 1 mobile) */}
      {summary.courierList.length === 0 ? (
        <div
          data-testid="khata-no-connected-couriers"
          className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-6 sm:p-8 text-center space-y-3"
        >
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Truck className="w-5 h-5" />
          </div>
          <div className="text-sm font-bold text-slate-900">কোনো কুরিয়ার সংযুক্ত নেই</div>
          {onNavigateToIntegration && (
            <button
              type="button"
              onClick={onNavigateToIntegration}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>ইন্টিগ্রেশন-এ যান</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
          {summary.courierList.map((c) => {
            const isSelected = selectedCourierTab === c.courierId;
            const isEditingRates = editingRateCourierId === c.courierId;
            const courierInvoiceCount = invoices.filter((inv) => inv.courierId === c.courierId).length;
            return (
              <CourierKhataCard
                key={c.courierId}
                courier={c}
                settings={settings}
                isSelected={isSelected}
                invoiceCount={courierInvoiceCount}
                isEditingRates={isEditingRates}
                rateDraft={isEditingRates ? rateDraft : null}
                isSavingRates={isSavingCardRates}
                onToggleOpenKhata={() =>
                  setSelectedCourierTab(isSelected ? 'all' : c.courierId)
                }
                onOpenProfile={() => {
                  setEditingProfileCourierId(c.courierId);
                  setProfileForm({ ...c.profile });
                }}
                onStartEditRates={(initial) => {
                  setEditingRateCourierId(c.courierId);
                  setRateDraft(initial);
                }}
                onChangeRateDraft={(next) => setRateDraft(next)}
                onCancelEditRates={() => {
                  setEditingRateCourierId(null);
                  setRateDraft(null);
                }}
                onSaveRates={async () => {
                  if (!onUpdateSettings || !rateDraft) return;
                  setIsSavingCardRates(true);
                  try {
                    const stored = getCourierKhataStoredData(settings);
                    const prevProfile = stored.profiles[c.courierId] || c.profile;
                    const nextProfile: CourierMetaProfile = {
                      ...prevProfile,
                      defaultCourierFeeInside: rateDraft.inside,
                      defaultCourierFeeSub: rateDraft.sub,
                      defaultCourierFeeOutside: rateDraft.outside,
                      zoneRates: {
                        ...(prevProfile.zoneRates || {}),
                        inside_dhaka: rateDraft.inside,
                        sub_dhaka: rateDraft.sub,
                        outside_dhaka: rateDraft.outside,
                      },
                    };
                    await onUpdateSettings({
                      courierKhataData: {
                        ...stored,
                        profiles: {
                          ...stored.profiles,
                          [c.courierId]: nextProfile,
                        },
                      },
                    } as any);
                    onLogActivity?.(
                      'Courier Zone Rates Updated',
                      `${c.courierName} রেট আপডেট হয়েছে`,
                      c.courierId
                    );
                    showToast(`${c.courierName} রেট সেভ হয়েছে`, 'success');
                    setEditingRateCourierId(null);
                    setRateDraft(null);
                  } catch {
                    showToast('রেট সেভ ব্যর্থ হয়েছে', 'error');
                  } finally {
                    setIsSavingCardRates(false);
                  }
                }}
                onOpenSettlement={() => openBulkSettlementModal(c.courierId)}
                onOpenInvoices={() => {
                  setSelectedCourierTab(c.courierId);
                  setInvoiceCourierId(c.courierId);
                  setWorkspaceTab('invoices');
                }}
              />
            );
          })}
        </div>
      )}

      {/* Main Khata Workspace Navigation & Filters */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                {
                  key: 'held_orders',
                  label: `পাওনা অর্ডার (${filteredHeldOrders.length})`,
                },
                {
                  key: 'running_parcels',
                  label: `চলমান পার্সেল (${filteredRunningParcels.length})`,
                },
                {
                  key: 'settlements_recon',
                  label: `সেটেলমেন্ট (${summary.allSettlements.length})`,
                },
                {
                  key: 'rto_claims',
                  label: `রিটার্ন ও দাবি (${filteredRtoParcels.length + summary.claims.length})`,
                },
                {
                  key: 'reports_trends',
                  label: 'রিপোর্ট',
                },
                {
                  key: 'invoices',
                  label: `ইনভয়েস (${filteredInvoices.length})`,
                },
              ] as Array<{ key: KhataWorkspaceTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setWorkspaceTab(tab.key)}
                className={`min-h-[40px] sm:min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  workspaceTab === tab.key
                    ? 'bg-[#0F766E] text-white shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ট্র্যাকিং, ফোন বা অর্ডার #"
              className="w-full min-h-[40px] pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#0F766E]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Courier Filter Pills & Period Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-600 mr-1">কুরিয়ার:</span>
            {(
              [
                { id: 'all', label: 'সব' },
                ...connectedCouriers.map((c) => ({
                  id: c.id as KhataCourierTab,
                  label: c.name,
                })),
              ] as Array<{ id: KhataCourierTab; label: string }>
            ).map((cTab) => (
              <button
                key={cTab.id}
                type="button"
                onClick={() => setSelectedCourierTab(cTab.id)}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                  selectedCourierTab === cTab.id
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {cTab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-600 mr-1">সময়কাল:</span>
            {(
              [
                { id: 'all_time', label: 'সর্বমোট' },
                { id: '7_days', label: '৭ দিন' },
                { id: '3_days', label: '৩ দিন' },
              ] as Array<{ id: PeriodFilterKey; label: string }>
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodFilter(p.id)}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                  periodFilter === p.id
                    ? 'bg-slate-800 text-white border-slate-800'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* ===================================================================
            TAB 1: পাওনা অর্ডার ও ১-ক্লিক আদায়
            =================================================================== */}
        {workspaceTab === 'held_orders' && (
          <div className="space-y-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-slate-700">বকেয়ার মেয়াদ:</span>
                {(
                  [
                    { id: 'all', label: 'সব' },
                    { id: '0-3', label: '০–৩ দিন' },
                    { id: '4-7', label: '৪–৭ দিন' },
                    { id: '7+', label: '৭+ দিন' },
                    { id: 'custom', label: 'কাস্টম' },
                  ] as const
                ).map((ag) => (
                  <button
                    key={ag.id}
                    type="button"
                    data-testid={`khata-aging-${ag.id}`}
                    onClick={() => setAgingFilter(ag.id)}
                    className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                      agingFilter === ag.id
                        ? 'bg-[#0F766E] text-white border-[#0F766E]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {ag.label}
                  </button>
                ))}
                <span className="ml-1 px-2.5 py-1 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/30 text-xs font-bold text-slate-800 tabular-nums">
                  {filteredHeldOrders.length}টি · ৳{filteredHeldNetTotal.toLocaleString('en-BD')}
                </span>
              </div>

              {selectedOrderIdsForBulk.length > 0 && (
                <button
                  type="button"
                  onClick={() => openBulkSettlementModal()}
                  className="min-h-[44px] sm:min-h-[36px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>আদায় ({selectedOrderIdsForBulk.length}টি)</span>
                </button>
              )}
            </div>

            {agingFilter === 'custom' && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2.5 text-xs">
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => setCustomDueMode('days')}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      customDueMode === 'days' ? 'bg-[#0F766E] text-white' : 'text-slate-600'
                    }`}
                  >
                    দিন
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomDueMode('date_range')}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${
                      customDueMode === 'date_range' ? 'bg-[#0F766E] text-white' : 'text-slate-600'
                    }`}
                  >
                    তারিখ
                  </button>
                </div>

                {customDueMode === 'days' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={customDaysOperator}
                      onChange={(e) => setCustomDaysOperator(e.target.value as 'lte' | 'gte')}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold text-slate-800"
                    >
                      <option value="lte">০ থেকে দিন পর্যন্ত</option>
                      <option value="gte">কমপক্ষে দিন+</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={customDaysValue}
                      onChange={(e) => setCustomDaysValue(e.target.value)}
                      className="w-20 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-bold text-slate-900"
                    />
                    <span className="font-semibold text-slate-600">দিন</span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="date"
                      value={customFromDate}
                      onChange={(e) => setCustomFromDate(e.target.value)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold"
                    />
                    <span className="text-slate-500">–</span>
                    <input
                      type="date"
                      value={customToDate}
                      onChange={(e) => setCustomToDate(e.target.value)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white font-semibold"
                    />
                  </div>
                )}
              </div>
            )}

            {filteredHeldOrders.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200/80 text-sm font-bold text-slate-700">
                কোনো বকেয়া পাওনা নেই
              </div>
            ) : (
              <>
                {/* Mobile Cards (< md) */}
                <div className="md:hidden space-y-2.5">
                  {filteredHeldOrders.map((eo) => (
                    <div
                      key={eo.order.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <label className="flex items-start gap-2 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={selectedOrderIdsForBulk.includes(eo.order.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedOrderIdsForBulk((prev) => [...prev, eo.order.id]);
                              } else {
                                setSelectedOrderIdsForBulk((prev) =>
                                  prev.filter((id) => id !== eo.order.id)
                                );
                              }
                            }}
                            className="mt-1 rounded accent-[#0F766E]"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900">#{eo.order.id}</div>
                            <div className="font-semibold text-slate-700 truncate">
                              {eo.order.deliveryName || eo.order.customerName}
                            </div>
                            <div className="text-[11px] text-slate-500">{eo.zoneShortBn}</div>
                          </div>
                        </label>
                        <span
                          className={`px-2 py-0.5 rounded font-bold text-[11px] shrink-0 ${
                            eo.agingBucket === '7+'
                              ? 'bg-amber-50 text-amber-900 border border-amber-200'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {eo.daysSinceDelivered} দিন
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] font-bold">
                          {eo.courierName}
                        </span>
                        <span className="font-mono text-slate-600 truncate">
                          {eo.trackingId || '—'}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] tabular-nums">
                        <div>
                          <div className="text-slate-500">COD</div>
                          <div className="font-bold text-slate-900">৳{eo.codCollectibleAmount}</div>
                        </div>
                        <div>
                          <div className="text-slate-500">চার্জ</div>
                          <div className="font-bold text-slate-700">৳{eo.actualCourierBill + eo.codFeeAmount}</div>
                        </div>
                        <div className="text-right">
                          <div className="text-slate-500">হাতে পাবো</div>
                          <div className="font-extrabold text-[#0F766E]">৳{eo.netReceivableFromOrder}</div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openOneClickModal(eo)}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>আদায়</span>
                      </button>
                    </div>
                  ))}
                </div>

                {/* Desktop Table (>= md) */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="py-3 px-3 w-8">
                          <input
                            type="checkbox"
                            checked={
                              filteredHeldOrders.length > 0 &&
                              selectedOrderIdsForBulk.length === filteredHeldOrders.length
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedOrderIdsForBulk(
                                  filteredHeldOrders.map((o) => o.order.id)
                                );
                              } else {
                                setSelectedOrderIdsForBulk([]);
                              }
                            }}
                            className="rounded accent-[#0F766E]"
                          />
                        </th>
                        <th className="py-3 px-3 font-bold">অর্ডার ও গ্রাহক</th>
                        <th className="py-3 px-3 font-bold">কুরিয়ার ও ট্র্যাকিং</th>
                        <th className="py-3 px-3 font-bold">বকেয়া দিন</th>
                        <th className="py-3 px-3 font-bold">COD</th>
                        <th className="py-3 px-3 font-bold">চার্জ ও ফি</th>
                        <th className="py-3 px-3 font-bold">হাতে পাবো</th>
                        <th className="py-3 px-3 font-bold text-right">অ্যাকশন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {filteredHeldOrders.map((eo) => (
                        <tr key={eo.order.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-3">
                            <input
                              type="checkbox"
                              checked={selectedOrderIdsForBulk.includes(eo.order.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedOrderIdsForBulk((prev) => [...prev, eo.order.id]);
                                } else {
                                  setSelectedOrderIdsForBulk((prev) =>
                                    prev.filter((id) => id !== eo.order.id)
                                  );
                                }
                              }}
                              className="rounded accent-[#0F766E]"
                            />
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">#{eo.order.id}</div>
                            <div className="text-slate-700">
                              {eo.order.deliveryName || eo.order.customerName}
                            </div>
                            <div className="text-[11px] text-slate-500">{eo.zoneShortBn}</div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-bold text-[#0F766E]">{eo.courierName}</div>
                            <div className="font-mono text-[11px] text-slate-600">
                              {eo.trackingId || '—'}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded font-bold text-[11px] ${
                                eo.agingBucket === '7+'
                                  ? 'bg-amber-50 text-amber-900 border border-amber-200'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {eo.daysSinceDelivered} দিন
                            </span>
                          </td>
                          <td className="py-3 px-3 font-bold text-slate-900 tabular-nums">
                            ৳{eo.codCollectibleAmount.toLocaleString('en-BD')}
                          </td>
                          <td className="py-3 px-3">
                            <div className="text-slate-800 tabular-nums">
                              ৳{eo.actualCourierBill} + COD ৳{eo.codFeeAmount}
                            </div>
                            {eo.isOverchargedByCourier && (
                              <div className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded mt-0.5">
                                বেশি চার্জ: +৳{eo.overchargeDiff}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span className="text-sm font-extrabold text-[#0F766E] tabular-nums">
                              ৳{eo.netReceivableFromOrder.toLocaleString('en-BD')}
                            </span>
                            {eo.settledAmount > 0 && (
                              <div className="text-[10px] text-emerald-700 font-semibold">
                                জমা: ৳{eo.settledAmount}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => openOneClickModal(eo)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>আদায়</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ===================================================================
            TAB 2: চলমান পার্সেল (Running Parcels)
            =================================================================== */}
        {workspaceTab === 'running_parcels' && (
          <div className="space-y-3 pt-2">
            {filteredRunningParcels.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200/80 text-xs text-slate-500">
                কোনো চলমান পার্সেল নেই।
              </div>
            ) : (
              <>
                {/* Mobile Cards (< md) */}
                <div className="md:hidden space-y-2.5">
                  {filteredRunningParcels.map((eo) => {
                    const trackUrl = buildCourierTrackingUrl(eo.courierName, eo.trackingId);
                    return (
                      <div
                        key={eo.order.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 text-xs"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900">#{eo.order.id}</div>
                            <div className="font-semibold text-slate-700 truncate">
                              {eo.order.deliveryName || eo.order.customerName}
                            </div>
                          </div>
                          <span className="font-extrabold text-slate-900 tabular-nums shrink-0">
                            ৳{eo.codCollectibleAmount.toLocaleString('en-BD')}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-[#0F766E]">
                            {eo.courierName || 'সেট নেই'}
                          </span>
                          {eo.trackingId ? (
                            <a
                              href={trackUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono font-bold text-[#0F766E]"
                            >
                              <span>{eo.trackingId}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-slate-400">বাকি</span>
                          )}
                        </div>
                        <div className="text-[11px]">
                          {eo.isRunningDelayed3Days ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                              <AlertTriangle className="w-3 h-3 text-amber-600" />
                              দেরি ({eo.daysRunning} দিন)
                            </span>
                          ) : (
                            <span className="text-slate-600 font-semibold">
                              {eo.daysRunning} দিন
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table (>= md) */}
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="py-3 px-3 font-bold">অর্ডার ও পণ্য</th>
                        <th className="py-3 px-3 font-bold">গ্রাহক</th>
                        <th className="py-3 px-3 font-bold">কুরিয়ার</th>
                        <th className="py-3 px-3 font-bold">ট্র্যাকিং</th>
                        <th className="py-3 px-3 font-bold">চলমান সময়</th>
                        <th className="py-3 px-3 font-bold text-right">COD</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {filteredRunningParcels.map((eo) => {
                        const trackUrl = buildCourierTrackingUrl(eo.courierName, eo.trackingId);
                        const productTitle =
                          (eo.order.items || [])
                            .map((i) => i.productName || (i as any).name)
                            .filter(Boolean)
                            .join(', ') || 'পণ্য';
                        return (
                          <tr key={eo.order.id} className="hover:bg-slate-50/80">
                            <td className="py-3 px-3">
                              <div className="font-bold text-slate-900">#{eo.order.id}</div>
                              <div className="text-slate-600 line-clamp-1 max-w-[220px]">
                                {productTitle}
                              </div>
                            </td>
                            <td className="py-3 px-3">
                              <div className="font-bold text-slate-800">
                                {eo.order.deliveryName || eo.order.customerName}
                              </div>
                              <div className="text-slate-500 font-mono">
                                {eo.order.deliveryMobile || eo.order.customerMobile || eo.order.phone}
                              </div>
                            </td>
                            <td className="py-3 px-3 font-bold text-[#0F766E]">
                              {eo.courierName || 'সেট নেই'}
                            </td>
                            <td className="py-3 px-3">
                              {eo.trackingId ? (
                                <a
                                  href={trackUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 font-mono font-bold text-[#0F766E] hover:underline"
                                >
                                  <span>{eo.trackingId}</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              ) : (
                                <span className="text-slate-400">বাকি</span>
                              )}
                            </td>
                            <td className="py-3 px-3">
                              {eo.isRunningDelayed3Days ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                                  <AlertTriangle className="w-3 h-3 text-amber-600" />
                                  দেরি ({eo.daysRunning} দিন)
                                </span>
                              ) : (
                                <span className="text-slate-700 font-semibold">
                                  {eo.daysRunning} দিন
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums">
                              ৳{eo.codCollectibleAmount.toLocaleString('en-BD')}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ===================================================================
            TAB 3: সেটেলমেন্ট ইতিহাস ও রিকনসিলিয়েশন
            =================================================================== */}
        {workspaceTab === 'settlements_recon' && (
          <div className="space-y-6 pt-2">
            {/* Statement Reconciliation Tool */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="text-xs font-bold text-slate-900">স্টেটমেন্ট রিকনসিলিয়েশন</div>
              <textarea
                rows={3}
                value={reconInputText}
                onChange={(e) => setReconInputText(e.target.value)}
                placeholder="প্রতি লাইনে অর্ডার # ও টাকা (যেমন: KB-404401 1140)"
                className="w-full p-3 text-xs font-mono bg-white border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F766E]"
              />
              {reconciliationResults.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-xl bg-white">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="py-2 px-3 font-bold">অর্ডার / ট্র্যাকিং</th>
                        <th className="py-2 px-3 font-bold">প্রত্যাশিত</th>
                        <th className="py-2 px-3 font-bold">স্টেটমেন্ট</th>
                        <th className="py-2 px-3 font-bold">ফলাফল</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {reconciliationResults.map((res, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-bold">{res.idToken}</td>
                          <td className="py-2 px-3">
                            {res.storeNetExpected !== null ? `৳${res.storeNetExpected}` : '—'}
                          </td>
                          <td className="py-2 px-3">
                            {res.statementAmount !== null ? `৳${res.statementAmount}` : '—'}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`font-bold ${
                                res.matched && res.diff === 0
                                  ? 'text-emerald-700'
                                  : 'text-amber-800'
                              }`}
                            >
                              {res.statusBn}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Settlement History */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-900">সেটেলমেন্ট ইতিহাস</div>
              {summary.allSettlements.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500">
                  এখনো কোনো সেটেলমেন্ট নেই।
                </div>
              ) : (
                <>
                  {/* Mobile Cards (< md) */}
                  <div className="md:hidden space-y-2.5">
                    {summary.allSettlements.map((stl) => (
                      <div
                        key={stl.id}
                        className={`p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 text-xs ${
                          stl.isUndone ? 'opacity-60 bg-slate-50' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="font-bold text-slate-900">{stl.courierName}</div>
                            <div className="text-[11px] text-slate-500">
                              {formatBanglaDate(stl.date)} · {(stl.orderIds || []).length}টি অর্ডার
                            </div>
                          </div>
                          <span className="text-sm font-extrabold text-emerald-700 tabular-nums">
                            ৳{Number(stl.amount || 0).toLocaleString('en-BD')}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-700">{stl.method}</span>
                          <span className="font-mono text-slate-500">{stl.referenceTrxId}</span>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setPrintSettlementRecord(stl)}
                            className="min-h-[40px] px-3 rounded-lg border border-slate-200 text-slate-700 font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>রসিদ</span>
                          </button>
                          {!stl.isUndone && (
                            <button
                              type="button"
                              onClick={() => handleUndoSettlement(stl)}
                              className="min-h-[40px] px-3 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 font-bold inline-flex items-center gap-1 cursor-pointer ml-auto"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>বাতিল</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Desktop Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                          <th className="py-3 px-3 font-bold">তারিখ</th>
                          <th className="py-3 px-3 font-bold">কুরিয়ার</th>
                          <th className="py-3 px-3 font-bold">মাধ্যম ও TrxID</th>
                          <th className="py-3 px-3 font-bold">অর্ডার</th>
                          <th className="py-3 px-3 font-bold">আদায়</th>
                          <th className="py-3 px-3 font-bold">স্ট্যাটাস</th>
                          <th className="py-3 px-3 font-bold text-right">অ্যাকশন</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70">
                        {summary.allSettlements.map((stl) => (
                          <tr
                            key={stl.id}
                            className={stl.isUndone ? 'bg-slate-50 opacity-60' : 'hover:bg-slate-50'}
                          >
                            <td className="py-3 px-3">{formatBanglaDate(stl.date)}</td>
                            <td className="py-3 px-3 font-bold text-slate-900">{stl.courierName}</td>
                            <td className="py-3 px-3">
                              <div className="font-bold text-slate-800">{stl.method}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {stl.referenceTrxId}
                              </div>
                            </td>
                            <td className="py-3 px-3 font-semibold">
                              {(stl.orderIds || []).length}টি
                            </td>
                            <td className="py-3 px-3 font-extrabold text-emerald-700 tabular-nums">
                              ৳{Number(stl.amount || 0).toLocaleString('en-BD')}
                            </td>
                            <td className="py-3 px-3">
                              {stl.isUndone ? (
                                <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 font-bold">
                                  বাতিল
                                </span>
                              ) : (
                                <span className="text-slate-700">{stl.note || 'সম্পন্ন'}</span>
                              )}
                            </td>
                            <td className="py-3 px-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setPrintSettlementRecord(stl)}
                                  className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                                  title="রসিদ"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                {!stl.isUndone && (
                                  <button
                                    type="button"
                                    onClick={() => handleUndoSettlement(stl)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 font-bold hover:bg-amber-100 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>বাতিল</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 4: রিটার্ন ও ক্ষতিপূরণ দাবি
            =================================================================== */}
        {workspaceTab === 'rto_claims' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
            <div className="lg:col-span-6 space-y-3">
              <div className="text-xs font-bold text-slate-900">ফেরত পার্সেল</div>
              {filteredRtoParcels.length === 0 ? (
                <div className="p-6 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500">
                  কোনো রিটার্ন পার্সেল নেই।
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="py-2.5 px-3 font-bold">অর্ডার ও গ্রাহক</th>
                        <th className="py-2.5 px-3 font-bold">কুরিয়ার</th>
                        <th className="py-2.5 px-3 font-bold text-right">প্রাপ্তি</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {filteredRtoParcels.map((eo) => (
                        <tr key={eo.order.id}>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-slate-900">#{eo.order.id}</div>
                            <div className="text-slate-600">
                              {eo.order.deliveryName || eo.order.customerName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-bold text-[#0F766E]">
                              {eo.courierName || 'কুরিয়ার'}
                            </div>
                            <div className="text-slate-600">
                              চার্জ: ৳{eo.returnChargeAmount}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleToggleRtoReceived(eo)}
                              className={`min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                                eo.rtoReceivedBack
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-[#0F766E] text-white'
                              }`}
                            >
                              <Check className="w-3 h-3" />
                              <span>{eo.rtoReceivedBack ? 'পেয়েছি ✓' : 'হাতে পেয়েছি'}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-6 space-y-4">
              <div className="text-xs font-bold text-slate-900">ক্ষতিপূরণ দাবি</div>

              <form
                onSubmit={handleAddClaim}
                className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs"
              >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">কুরিয়ার</label>
                    <select
                      value={claimCourierId}
                      disabled={connectedCouriers.length === 0}
                      onChange={(e) => setClaimCourierId(e.target.value as any)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg font-semibold disabled:opacity-50"
                    >
                      {connectedCouriers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">অর্ডার #</label>
                    <input
                      type="text"
                      value={claimOrderId}
                      onChange={(e) => setClaimOrderId(e.target.value)}
                      placeholder="KB-404401"
                      className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">টাকা (৳)</label>
                    <input
                      type="number"
                      min={0}
                      value={claimAmount}
                      onChange={(e) => setClaimAmount(e.target.value)}
                      placeholder="1200"
                      className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">ধরন</label>
                    <select
                      value={claimType}
                      onChange={(e) => setClaimType(e.target.value as any)}
                      className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="হারানো পার্সেল">হারানো পার্সেল</option>
                      <option value="ক্ষতিগ্রস্ত পার্সেল">ক্ষতিগ্রস্ত পার্সেল</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">ট্র্যাকিং আইডি</label>
                    <input
                      type="text"
                      value={claimTrackingId}
                      onChange={(e) => setClaimTrackingId(e.target.value)}
                      placeholder="SF-..."
                      className="w-full min-h-[38px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      className="w-full min-h-[38px] py-1.5 px-3 rounded-lg bg-[#0F766E] text-white font-bold hover:bg-[#0D655E] cursor-pointer"
                    >
                      + যোগ করুন
                    </button>
                  </div>
                </div>
              </form>

              {summary.claims.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="py-2 px-3 font-bold">অর্ডার ও কুরিয়ার</th>
                        <th className="py-2 px-3 font-bold">ধরন ও দাবি</th>
                        <th className="py-2 px-3 font-bold text-right">স্ট্যাটাস</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {summary.claims.map((clm) => (
                        <tr key={clm.id}>
                          <td className="py-2 px-3">
                            <div className="font-bold">#{clm.orderId}</div>
                            <div className="text-slate-600">{clm.courierName}</div>
                          </td>
                          <td className="py-2 px-3">
                            <div>{clm.claimType}</div>
                            <div className="font-bold text-[#0F766E]">৳{clm.claimAmount}</div>
                          </td>
                          <td className="py-2 px-3 text-right">
                            <select
                              value={clm.status}
                              onChange={(e) =>
                                handleUpdateClaimStatus(clm.id, e.target.value as any)
                              }
                              className="px-2 py-1 rounded border border-slate-200 text-xs font-bold bg-white"
                            >
                              <option value="দাবি করা হয়েছে">দাবি করা হয়েছে</option>
                              <option value="পাওয়া গেছে">পাওয়া গেছে</option>
                              <option value="বাকি">বাকি</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 5: মাসিক রিপোর্ট ও জোন সাফল্য
            =================================================================== */}
        {workspaceTab === 'reports_trends' && (
          <div className="space-y-6 pt-2">
            <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">মাসিক পাওনা বনাম আদায়</div>
                <div className="flex items-center gap-4 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span
                      className="w-3 h-3 rounded-xs inline-block"
                      style={{ backgroundColor: TEAL_PRIMARY }}
                    />
                    আদায়
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-slate-700">
                    <span
                      className="w-3 h-3 rounded-xs inline-block"
                      style={{ backgroundColor: MARIGOLD_ACCENT }}
                    />
                    পাওনা
                  </span>
                </div>
              </div>
              <div className="h-56 w-full flex flex-col justify-end pt-6 pb-2 px-4 bg-slate-50/50 rounded-xl border border-slate-100">
                <div className="flex items-end justify-around gap-4 h-40 border-b border-slate-300 pb-2">
                  {monthlyTrendData.map((m) => {
                    const maxVal = Math.max(
                      100,
                      ...monthlyTrendData.map((d) => Math.max(d.settledAmount, d.netReceivable))
                    );
                    const settledPct =
                      m.settledAmount > 0
                        ? Math.max(12, Math.round((m.settledAmount / maxVal) * 100))
                        : 6;
                    const receivablePct =
                      m.netReceivable > 0
                        ? Math.max(12, Math.round((m.netReceivable / maxVal) * 100))
                        : 6;
                    return (
                      <div
                        key={m.monthLabel}
                        className="flex-1 max-w-[160px] h-full flex flex-col items-center justify-end gap-1"
                      >
                        <div className="flex items-end gap-2 h-full w-full justify-center">
                          <div className="flex flex-col items-center justify-end h-full">
                            <span className="text-[10px] font-bold text-[#0F766E] mb-1 tabular-nums">
                              ৳{m.settledAmount.toLocaleString('en-BD')}
                            </span>
                            <div
                              className="w-7 sm:w-9 rounded-t-md"
                              style={{
                                height: `${settledPct}%`,
                                backgroundColor: TEAL_PRIMARY,
                              }}
                            />
                          </div>
                          <div className="flex flex-col items-center justify-end h-full">
                            <span className="text-[10px] font-bold text-amber-800 mb-1 tabular-nums">
                              ৳{m.netReceivable.toLocaleString('en-BD')}
                            </span>
                            <div
                              className="w-7 sm:w-9 rounded-t-md"
                              style={{
                                height: `${receivablePct}%`,
                                backgroundColor: MARIGOLD_ACCENT,
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-around gap-4 pt-2">
                  {monthlyTrendData.map((m) => (
                    <div
                      key={`m-lbl-${m.monthLabel}`}
                      className="flex-1 max-w-[160px] text-center text-xs font-bold text-slate-700"
                    >
                      {m.monthLabel}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-900">কুরিয়ার রিপোর্ট</div>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <th className="py-3 px-3 font-bold">কুরিয়ার</th>
                      <th className="py-3 px-3 font-bold">অর্ডার</th>
                      <th className="py-3 px-3 font-bold">ডেলিভারি / ফেরত</th>
                      <th className="py-3 px-3 font-bold">মোট COD</th>
                      <th className="py-3 px-3 font-bold">চার্জ</th>
                      <th className="py-3 px-3 font-bold">আদায়</th>
                      <th className="py-3 px-3 font-bold">হাতে পাবো</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {summary.courierList.map((c) => (
                      <tr key={c.courierId}>
                        <td className="py-2.5 px-3 font-bold text-slate-900">{c.courierName}</td>
                        <td className="py-2.5 px-3">{c.totalAssignedOrders}টি</td>
                        <td className="py-2.5 px-3">
                          {c.deliveredCount}টি / {c.returnedCount}টি
                        </td>
                        <td className="py-2.5 px-3 font-bold tabular-nums">
                          ৳{c.grossDeliveredCodAllTime.toLocaleString('en-BD')}
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 tabular-nums">
                          ৳{c.totalDeductionsAllTime.toLocaleString('en-BD')}
                        </td>
                        <td className="py-2.5 px-3 font-bold text-emerald-700 tabular-nums">
                          ৳{c.totalSettledAllTime.toLocaleString('en-BD')}
                        </td>
                        <td className="py-2.5 px-3 font-extrabold text-[#0F766E] tabular-nums">
                          ৳{c.netReceivableNow.toLocaleString('en-BD')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-900">জোন ভিত্তিক সাফল্য</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {(
                  [
                    { key: 'inside_dhaka', label: 'ঢাকার ভেতরে' },
                    { key: 'sub_dhaka', label: 'সাব-ঢাকা' },
                    { key: 'outside_dhaka', label: 'ঢাকার বাইরে' },
                  ] as const
                ).map((z) => {
                  const rec = summary.recommendedCourierByZone[z.key];
                  return (
                    <div
                      key={z.key}
                      className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">{z.label}</span>
                        {rec && (
                          <span className="px-2 py-0.5 rounded bg-[#0F766E] text-white font-bold text-[11px]">
                            সেরা: {rec.courierName}
                          </span>
                        )}
                      </div>
                      <div className="space-y-1 pt-1">
                        {summary.courierList.map((c) => {
                          const zp = c.zonePerformance[z.key];
                          return (
                            <div
                              key={c.courierId}
                              className="flex items-center justify-between text-slate-700"
                            >
                              <span>{c.courierName}</span>
                              <span className="font-bold">
                                {zp && zp.rate !== null
                                  ? `${zp.rate}% (${zp.delivered}/${zp.total})`
                                  : '—'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ===================================================================
            TAB 6: কুরিয়ার ইনভয়েস (Admin-Only Upload / View / Download)
            =================================================================== */}
        {workspaceTab === 'invoices' && (
          <div className="space-y-5 pt-2">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!invoiceFile) {
                  showToast('ছবি বা PDF ফাইল নির্বাচন করুন', 'error');
                  return;
                }
                const allowedTypes = [
                  'image/jpeg',
                  'image/jpg',
                  'image/png',
                  'image/webp',
                  'application/pdf',
                ];
                if (!allowedTypes.includes(invoiceFile.type.toLowerCase())) {
                  showToast('শুধুমাত্র JPG, PNG, WEBP বা PDF ফাইল আপলোড করুন', 'error');
                  return;
                }
                if (invoiceFile.size > 2.5 * 1024 * 1024) {
                  showToast('ফাইল সর্বোচ্চ ২.৫ MB হতে পারবে', 'error');
                  return;
                }

                setIsUploadingInvoice(true);
                try {
                  const { dataUrl, mimeType } = await compressInvoiceImageIfNeeded(invoiceFile);
                  const cEntry = connectedCouriers.find((c) => c.id === invoiceCourierId);
                  if (!cEntry) {
                    showToast('সংযুক্ত কুরিয়ার নির্বাচন করুন', 'error');
                    return;
                  }
                  const linkedStl = summary.allSettlements.find((s) => s.id === invoiceSettlementId);
                  const newRecord: CourierInvoiceRecord = {
                    id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                    courierId: invoiceCourierId,
                    courierName: cEntry.name,
                    settlementId: linkedStl?.id || undefined,
                    settlementTrxId: linkedStl?.referenceTrxId || undefined,
                    invoiceDate: invoiceDate || new Date().toISOString().slice(0, 10),
                    fileName: invoiceFile.name,
                    mimeType,
                    fileSizeBytes: invoiceFile.size,
                    note: invoiceNote.trim() || undefined,
                    createdAt: new Date().toISOString(),
                    dataUrl,
                  };
                  const saved = await saveCourierInvoiceToDB(newRecord);
                  setInvoices((prev) => [saved, ...prev]);
                  setInvoiceFile(null);
                  setInvoiceNote('');
                  setInvoiceSettlementId('');
                  onLogActivity?.(
                    'Courier Invoice Uploaded',
                    `${newRecord.courierName} ইনভয়েস আপলোড: ${newRecord.fileName}`,
                    newRecord.id
                  );
                  showToast('ইনভয়েস আপলোড সম্পন্ন হয়েছে', 'success');
                } catch (err: any) {
                  showToast(err?.message || 'ইনভয়েস আপলোড ব্যর্থ হয়েছে', 'error');
                } finally {
                  setIsUploadingInvoice(false);
                }
              }}
              className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs"
            >
              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-[#0F766E]" />
                <span>নতুন কুরিয়ার ইনভয়েস</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">কুরিয়ার</label>
                  <select
                    value={invoiceCourierId}
                    disabled={connectedCouriers.length === 0}
                    onChange={(e) => setInvoiceCourierId(e.target.value as any)}
                    className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-bold disabled:opacity-50"
                  >
                    {connectedCouriers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">তারিখ</label>
                  <input
                    type="date"
                    value={invoiceDate}
                    onChange={(e) => setInvoiceDate(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl font-semibold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">সেটেলমেন্ট (ঐচ্ছিক)</label>
                  <select
                    value={invoiceSettlementId}
                    onChange={(e) => setInvoiceSettlementId(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                  >
                    <option value="">নির্বাচন করুন</option>
                    {summary.allSettlements
                      .filter((s) => s.courierId === invoiceCourierId && !s.isUndone)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {formatBanglaDate(s.date)} · ৳{s.amount} ({s.referenceTrxId})
                        </option>
                      ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">নোট (ঐচ্ছিক)</label>
                  <input
                    type="text"
                    value={invoiceNote}
                    onChange={(e) => setInvoiceNote(e.target.value)}
                    placeholder="যেমন: নভেম্বর বিল"
                    className="w-full min-h-[40px] px-2.5 py-1.5 bg-white border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  onChange={(e) => setInvoiceFile(e.target.files?.[0] || null)}
                  className="text-xs file:mr-3 file:py-2 file:px-3.5 file:rounded-xl file:border file:border-[#0F766E]/30 file:bg-teal-50 file:text-[#0F766E] file:font-bold file:cursor-pointer"
                />
                <button
                  type="submit"
                  disabled={isUploadingInvoice || !invoiceFile}
                  className="min-h-[44px] sm:min-h-[38px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer sm:ml-auto"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploadingInvoice ? 'আপলোড হচ্ছে...' : 'আপলোড'}</span>
                </button>
              </div>
            </form>

            {isLoadingInvoices ? (
              <div className="p-8 text-center text-xs text-slate-500">লোড হচ্ছে...</div>
            ) : filteredInvoices.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-xs font-semibold text-slate-500">
                কোনো ইনভয়েস আপলোড করা হয়নি।
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredInvoices.map((inv) => {
                  const isPdf = inv.mimeType?.toLowerCase().includes('pdf');
                  return (
                    <div
                      key={inv.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2.5 text-xs flex flex-col justify-between"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2 py-0.5 rounded bg-[#0F766E]/10 text-[#0F766E] font-bold">
                            {inv.courierName}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-bold uppercase text-[10px]">
                            {isPdf ? 'PDF' : 'ছবি'}
                          </span>
                        </div>
                        <div className="font-bold text-slate-900 truncate" title={inv.fileName}>
                          {inv.fileName}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center justify-between">
                          <span>{formatBanglaDate(inv.invoiceDate)}</span>
                          {inv.settlementTrxId && (
                            <span className="font-mono text-slate-600">{inv.settlementTrxId}</span>
                          )}
                        </div>
                        {inv.note && (
                          <div className="text-[11px] text-slate-600 bg-slate-50 px-2 py-1 rounded">
                            {inv.note}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={async () => {
                            const url = await resolveCourierInvoiceDataUrl(inv);
                            if (url) {
                              setPreviewInvoice({ record: inv, resolvedUrl: url });
                            } else {
                              showToast('ফাইল লোড করা যায়নি', 'error');
                            }
                          }}
                          className="flex-1 min-h-[40px] sm:min-h-[34px] px-2.5 rounded-lg bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>দেখুন</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const url = await resolveCourierInvoiceDataUrl(inv);
                            if (!url) {
                              showToast('ডাউনলোড ব্যর্থ হয়েছে', 'error');
                              return;
                            }
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = inv.fileName || `invoice-${inv.id}`;
                            a.click();
                          }}
                          className="min-h-[40px] sm:min-h-[34px] px-2.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>ডাউনলোড</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteInvoiceTarget(inv)}
                          className="min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] p-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 inline-flex items-center justify-center cursor-pointer"
                          aria-label="মুছুন"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

      {/* =====================================================================
          MODAL 1: D23 One-Click "টাকা আদায় হয়েছে" Confirmation Popup
          ===================================================================== */}
      {oneClickOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    টাকা আদায় নিশ্চিতকরণ — অর্ডার #{oneClickOrder.order.id}
                  </h3>
                  <div className="text-xs text-slate-500">
                    কুরিয়ার: {oneClickOrder.courierName} · গ্রাহক:{' '}
                    {oneClickOrder.order.deliveryName || oneClickOrder.order.customerName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOneClickOrder(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmOneClickCollection} className="space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600">গ্রাহক প্রদত্ত Gross COD:</span>
                  <span className="font-bold">৳{oneClickOrder.codCollectibleAmount}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">COD কমিশন ফি:</span>
                  <span className="font-bold">-৳{oneClickOrder.codFeeAmount}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    কুরিয়ার ডেলিভারি চার্জ (৳)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={oneClickCourierFee}
                    onChange={(e) => {
                      const fee = Math.max(0, Number(e.target.value) || 0);
                      setOneClickCourierFee(e.target.value);
                      const net = Math.max(
                        0,
                        oneClickOrder.codCollectibleAmount -
                          fee -
                          oneClickOrder.codFeeAmount -
                          oneClickOrder.settledAmount
                      );
                      setOneClickAmount(String(net));
                    }}
                    className="w-full px-3 py-2 text-sm font-bold bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    আদায়কৃত নিট টাকা (৳)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={oneClickAmount}
                    onChange={(e) => setOneClickAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-extrabold text-[#0F766E] bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    পেমেন্ট মাধ্যম
                  </label>
                  <select
                    value={oneClickMethod}
                    onChange={(e) => setOneClickMethod(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl"
                  >
                    <option value="ব্যাংক">ব্যাংক ট্রান্সফার</option>
                    <option value="বিকাশ">বিকাশ</option>
                    <option value="নগদ">নগদ</option>
                    <option value="অন্যান্য">অন্যান্য / ক্যাশ</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    রেফারেন্স / TrxID
                  </label>
                  <input
                    type="text"
                    value={oneClickTrxId}
                    onChange={(e) => setOneClickTrxId(e.target.value)}
                    placeholder="যেমন: TRX928374"
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setOneClickOrder(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingOneClick}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white font-bold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {isSubmittingOneClick ? 'সংরক্ষণ হচ্ছে...' : '✓ টাকা আদায় নিশ্চিত করুন'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: D16 & D18f Bulk Settlement Modal
          ===================================================================== */}
      {isBulkModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                কুরিয়ার থেকে একসাথে (বাল্ক) টাকা আদায় এন্ট্রি
              </h3>
              <button
                type="button"
                onClick={() => setIsBulkModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmBulkSettlement} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">কুরিয়ার নির্বাচন</label>
                <select
                  value={bulkCourierId}
                  onChange={(e) => {
                    const cid = e.target.value as any;
                    setBulkCourierId(cid);
                    setBulkAmountInput(String(summary.couriers[cid]?.netReceivableNow || 0));
                  }}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                >
                  {connectedCouriers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (বর্তমান পাওনা: ৳
                      {summary.couriers[c.id].netReceivableNow.toLocaleString('en-BD')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  আদায়কৃত মোট টাকা (৳)
                </label>
                <input
                  type="number"
                  min={1}
                  value={bulkAmountInput}
                  onChange={(e) => setBulkAmountInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-extrabold text-[#0F766E] bg-slate-50 border border-slate-200 rounded-xl"
                />
                <div className="text-[11px] text-slate-500 mt-1">
                  পুরাতন বকেয়া অর্ডার থেকে ক্রমানুসারে সমন্বয় হবে
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">পেমেন্ট মাধ্যম</label>
                  <select
                    value={bulkMethod}
                    onChange={(e) => setBulkMethod(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    <option value="ব্যাংক">ব্যাংক ট্রান্সফার</option>
                    <option value="বিকাশ">বিকাশ</option>
                    <option value="নগদ">নগদ</option>
                    <option value="অন্যান্য">অন্যান্য</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">রেফারেন্স / TrxID</label>
                  <input
                    type="text"
                    value={bulkTrxId}
                    onChange={(e) => setBulkTrxId(e.target.value)}
                    placeholder="BANK-TRX-..."
                    className="w-full px-3 py-2 font-mono bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">নোট (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={bulkNote}
                  onChange={(e) => setBulkNote(e.target.value)}
                  placeholder="সাপ্তাহিক ব্যাংক সেটেলমেন্ট"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBulkModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingBulk}
                  className="px-5 py-2 rounded-xl bg-[#0F766E] text-white font-bold hover:bg-[#0D655E] cursor-pointer"
                >
                  {isSubmittingBulk ? 'সংরক্ষণ হচ্ছে...' : 'বাল্ক আদায় সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 3: Courier Profile Editor
          ===================================================================== */}
      {editingProfileCourierId && profileForm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                কুরিয়ার প্রোফাইল, হাব তথ্য ও চার্জ সেটিংস ({editingProfileCourierId.toUpperCase()})
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingProfileCourierId(null);
                  setProfileForm(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCourierProfile} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    রেটিং
                  </label>
                  <select
                    value={profileForm.starRating}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, starRating: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  >
                    {[5, 4, 3, 2, 1].map((st) => (
                      <option key={st} value={st}>
                        {st} ★ স্টার
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    সতর্ক সীমা (৳)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={profileForm.alertThreshold}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        alertThreshold: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ঢাকার ভেতরে চার্জ (৳)
                  </label>
                  <input
                    type="number"
                    value={profileForm.defaultCourierFeeInside}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        defaultCourierFeeInside: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    সাব-ঢাকা চার্জ (৳)
                  </label>
                  <input
                    type="number"
                    value={profileForm.defaultCourierFeeSub}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        defaultCourierFeeSub: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    ঢাকার বাইরে চার্জ (৳)
                  </label>
                  <input
                    type="number"
                    value={profileForm.defaultCourierFeeOutside}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        defaultCourierFeeOutside: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    COD কমিশন হার (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={profileForm.codPercentage}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        codPercentage: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    রিটার্ন পেনাল্টি (৳/অর্ডার)
                  </label>
                  <input
                    type="number"
                    value={profileForm.returnFeePerOrder}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        returnFeePerOrder: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    নিকটস্থ হাব নাম
                  </label>
                  <input
                    type="text"
                    value={profileForm.hubName}
                    onChange={(e) => setProfileForm({ ...profileForm, hubName: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">হাব ঠিকানা</label>
                  <input
                    type="text"
                    value={profileForm.hubAddress}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, hubAddress: e.target.value })
                    }
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">হাব ফোন</label>
                  <input
                    type="text"
                    value={profileForm.hubPhone}
                    onChange={(e) => setProfileForm({ ...profileForm, hubPhone: e.target.value })}
                    className="w-full px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ব্যক্তিগত নোট
                </label>
                <input
                  type="text"
                  value={profileForm.privateNote}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, privateNote: e.target.value })
                  }
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setEditingProfileCourierId(null);
                    setProfileForm(null);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#0F766E] text-white font-bold hover:bg-[#0D655E] cursor-pointer"
                >
                  সংরক্ষণ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 4: Unified Courier Handover Manifest (Shared Print System)
          ===================================================================== */}
      <SharedPrintModal
        isOpen={isHandoverPrintOpen}
        initialDocumentType="handover_manifest"
        orders={handoverManifestGroups.flatMap((g) => g.rows.map((r) => r.order))}
        settings={settings}
        handoverGroups={handoverManifestGroups}
        handoverDateIso={new Date().toISOString()}
        allowTypeSwitch={false}
        onClose={() => setIsHandoverPrintOpen(false)}
      />

      {/* =====================================================================
          MODAL 5: D22iii Printable Settlement Receipt / Statement
          ===================================================================== */}
      {printSettlementRecord && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 print:hidden">
              <h3 className="text-base font-bold text-slate-900">
                কুরিয়ার পেমেন্ট সেটেলমেন্ট রসিদ
              </h3>
              <button
                type="button"
                onClick={() => setPrintSettlementRecord(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl border border-slate-300 space-y-2.5 text-xs text-slate-900">
              <div className="text-base font-extrabold border-b border-slate-200 pb-2">
                KenaX BD — কুরিয়ার খাতা পেমেন্ট রসিদ
              </div>
              <div className="flex justify-between">
                <span>কুরিয়ার:</span>
                <strong>{printSettlementRecord.courierName}</strong>
              </div>
              <div className="flex justify-between">
                <span>তারিখ:</span>
                <strong>{formatBanglaDate(printSettlementRecord.date)}</strong>
              </div>
              <div className="flex justify-between">
                <span>পেমেন্ট মাধ্যম:</span>
                <strong>{printSettlementRecord.method}</strong>
              </div>
              <div className="flex justify-between">
                <span>রেফারেন্স / TrxID:</span>
                <strong className="font-mono">{printSettlementRecord.referenceTrxId}</strong>
              </div>
              <div className="flex justify-between">
                <span>সমন্বিত অর্ডার সংখ্যা:</span>
                <strong>{(printSettlementRecord.orderIds || []).length}টি</strong>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm">
                <span className="font-bold">আদায়কৃত নিট পরিমাণ:</span>
                <span className="font-extrabold text-[#0F766E]">
                  ৳{Number(printSettlementRecord.amount || 0).toLocaleString('en-BD')}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setPrintSettlementRecord(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold"
              >
                বন্ধ করুন
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>প্রিন্ট করুন</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: Courier Invoice Preview (Image or PDF) */}
      {previewInvoice && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 flex items-center justify-center p-4"
          onClick={() => setPreviewInvoice(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full p-4 sm:p-5 space-y-3 shadow-2xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                  {previewInvoice.record.courierName} — {previewInvoice.record.fileName}
                </h3>
                <div className="text-[11px] text-slate-500">
                  {formatBanglaDate(previewInvoice.record.invoiceDate)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPreviewInvoice(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto bg-slate-50 rounded-xl border border-slate-200 p-2 flex items-center justify-center min-h-[320px]">
              {previewInvoice.record.mimeType?.toLowerCase().includes('pdf') ? (
                <iframe
                  title={previewInvoice.record.fileName}
                  src={previewInvoice.resolvedUrl}
                  className="w-full h-[65vh] rounded-lg bg-white"
                />
              ) : (
                <img
                  src={previewInvoice.resolvedUrl}
                  alt={previewInvoice.record.fileName}
                  className="max-w-full max-h-[65vh] object-contain rounded-lg"
                />
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <a
                href={previewInvoice.resolvedUrl}
                download={previewInvoice.record.fileName}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ডাউনলোড</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: Delete Invoice Confirmation (In-app, no window.confirm) */}
      {deleteInvoiceTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setDeleteInvoiceTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-sm w-full p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-extrabold text-slate-900">
              ইনভয়েস মুছে ফেলবেন?
            </h3>
            <p className="text-xs text-slate-600">
              {deleteInvoiceTarget.courierName} — {deleteInvoiceTarget.fileName}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteInvoiceTarget(null)}
                className="min-h-[42px] px-3 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isDeletingInvoice}
                onClick={async () => {
                  setIsDeletingInvoice(true);
                  try {
                    await deleteCourierInvoiceFromDB(deleteInvoiceTarget);
                    setInvoices((prev) => prev.filter((i) => i.id !== deleteInvoiceTarget.id));
                    showToast('ইনভয়েস মুছে ফেলা হয়েছে', 'success');
                    setDeleteInvoiceTarget(null);
                  } catch {
                    showToast('মুছে ফেলা যায়নি', 'error');
                  } finally {
                    setIsDeletingInvoice(false);
                  }
                }}
                className="min-h-[42px] px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isDeletingInvoice ? 'মুছছে...' : 'মুছুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
