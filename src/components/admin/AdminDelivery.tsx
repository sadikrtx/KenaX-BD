import React, { useEffect, useMemo, useState } from 'react';
import {
  Truck,
  Search,
  ExternalLink,
  CheckCircle2,
  Clock,
  Package,
  MapPin,
  Phone,
  Edit3,
  X,
  Save,
  Copy,
  Check,
  Printer,
  MessageCircle,
  RefreshCw,
  SlidersHorizontal,
  Eye,
  AlertCircle,
  ArrowUpRight,
  MoreHorizontal,
} from 'lucide-react';
import { Order, OrderStatus, SiteSettings } from '../../types';
import { AdminCourierLogisticsSettings } from './AdminCourierLogisticsSettings';
import {
  getAllRegisteredCouriers,
  getCourierRegistryEntry,
  normalizeCourierBrandName,
  buildCourierTrackingUrl,
  getConfiguredDeliveryZones,
  getZoneShortBanglaLabel,
  resolveAreaToDeliveryZone,
  getOrderAssignmentState,
  checkOrderOverdue,
  getRealParcelTimeline,
  getCourierVerificationState,
  getConnectedParcelTrackingCourierNames,
  isCourierConnectedInHub,
  buildOrderWhatsAppTrackingHref,
  executeCourierBookingForOrder,
} from '../../utils/deliveryZoneHelper';
import { useCourierIntegrationStatus } from '../../hooks/useCourierIntegrationStatus';
import { buildStaffAuthHeaders } from '../../lib/firebase';
import { buildBackendApiUrl } from '../../lib/appEnv';
import {
  buildAdminUrlWithDestination,
  DeliverySection,
  parseDeliverySectionFromLocation,
} from '../../utils/adminRoutingGuard';
import { pushNavHistory, useHistoryModal } from '../../utils/navigationHistory';
import { SharedPrintModal } from './SharedPrintModal';
import { type HandoverManifestGroup } from '../../utils/orderPrintSystem';
import { computeOrderFinancials } from '../../utils/orderStatusMachine';

interface AdminDeliveryProps {
  orders: Order[];
  onUpdateStatus?: (orderId: string, status: OrderStatus) => void;
  onUpdateDelivery?: (orderId: string, courier: string, tracking: string, status: OrderStatus) => void;
  onUpdateOrder?: (orderId: string, data: Partial<Order>) => Promise<void> | void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  currentRole?: any;
  currentStaff?: any;
  settings?: SiteSettings;
  onUpdateSettings?: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  onNavigateToIntegration?: () => void;
  onRecordAuditLog?: (action: string, module: string, targetId: string, details: string) => void;
  onDirtyStateChange?: (dirty: boolean) => void;
}

type TrackingFilterKey =
  | 'all'
  | 'consigned'
  | 'pending_consignment'
  | 'in_transit'
  | 'delivered'
  | 'returned_cancelled'
  | 'overdue';

function buildCourierCredentialsPayload(courierId: string, settings?: SiteSettings | null) {
  const creds: Record<string, any> = (settings as any)?.courierCredentials || {};
  const id = String(courierId || 'steadfast').toLowerCase();
  if (id === 'steadfast') {
    return {
      courier: 'steadfast',
      baseUrl: creds.steadfastBaseUrl || creds.steadfastUrl || 'https://portal.packzy.com/api/v1',
    };
  }
  if (id === 'pathao') {
    return {
      courier: 'pathao',
      baseUrl: creds.pathaoBaseUrl || creds.pathaoUrl || 'https://api-hermes.pathao.com',
      storeId: creds.pathaoStoreId || settings?.pathaoStoreId || '',
    };
  }
  if (id === 'redx') {
    return {
      courier: 'redx',
      baseUrl: creds.redxBaseUrl || creds.redxUrl || 'https://openapi.redx.com.bd/v1.0.0-beta',
      storeId: creds.redxStoreId || '',
    };
  }
  if (id === 'carrybee') {
    return {
      courier: 'carrybee',
      baseUrl: creds.carrybeeBaseUrl || creds.carrybeeUrl || 'https://api.carrybee.com/v1',
      storeId: creds.carrybeeStoreId || '',
    };
  }
  const entry = getCourierRegistryEntry(id, settings);
  return {
    courier: id,
    baseUrl: entry?.customConfig?.apiBaseUrl || '',
  };
}

export const AdminDelivery: React.FC<AdminDeliveryProps> = ({
  orders,
  onUpdateStatus,
  onUpdateDelivery,
  onUpdateOrder,
  showToast: externalShowToast,
  currentStaff,
  settings,
  onUpdateSettings,
  onNavigateToIntegration,
  onRecordAuditLog,
  onDirtyStateChange,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState<TrackingFilterKey>('all');
  const [activeSection, setActiveSection] = useState<DeliverySection>(() => {
    try {
      return parseDeliverySectionFromLocation(window.location.search, window.location.hash) || 'setup';
    } catch {
      return 'setup';
    }
  });

  const scrollToDeliverySection = (section: DeliverySection, behavior: ScrollBehavior = 'smooth') => {
    const targetId = section === 'parcel-tracking' ? 'parcel-tracking' : 'delivery-setup';
    window.requestAnimationFrame(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior, block: 'start' });
      }
    });
  };

  const handleSelectDeliverySection = (section: DeliverySection) => {
    setActiveSection(section);
    try {
      const nextUrl = buildAdminUrlWithDestination(window.location.href, {
        tab: 'delivery',
        section,
      });
      if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
        pushNavHistory(nextUrl, {
          routeKey: 'admin:delivery',
          extraState: { adminTab: 'delivery', section },
          preserveScroll: true,
        });
      }
    } catch {}
    scrollToDeliverySection(section, 'smooth');
  };

  useEffect(() => {
    if (activeSection === 'parcel-tracking') {
      scrollToDeliverySection('parcel-tracking', 'instant');
    }
    const onSectionPopState = () => {
      try {
        const parsed =
          parseDeliverySectionFromLocation(window.location.search, window.location.hash) || 'setup';
        setActiveSection(parsed);
        scrollToDeliverySection(parsed, 'smooth');
      } catch {}
    };
    window.addEventListener('popstate', onSectionPopState);
    return () => window.removeEventListener('popstate', onSectionPopState);
  }, []);
  const [courierFilter, setCourierFilter] = useState<string>('All');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [openActionMenuId, setOpenActionMenuId] = useState<string | null>(null);
  const [localToast, setLocalToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' | 'info' = 'info') => {
    if (externalShowToast) {
      externalShowToast(msg, type);
    } else {
      setLocalToast({ msg, type });
      setTimeout(() => setLocalToast(null), 2600);
    }
  };

  // Logistics Edit Modal State
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [courierNameInput, setCourierNameInput] = useState('SteadFast');
  const [trackingNumberInput, setTrackingNumberInput] = useState('');
  const [courierStatusInput, setCourierStatusInput] = useState('');
  const [isUpdatingLogistics, setIsUpdatingLogistics] = useState(false);
  const [isCreatingApiConsignment, setIsCreatingApiConsignment] = useState(false);

  // Refresh state
  const [refreshingOrderId, setRefreshingOrderId] = useState<string | null>(null);
  const [isBulkRefreshing, setIsBulkRefreshing] = useState(false);

  // Detail & Print Modals
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [labelPrintOrder, setLabelPrintOrder] = useState<Order | null>(null);
  const [isHandoverSheetOpen, setIsHandoverSheetOpen] = useState(false);

  useHistoryModal(Boolean(editingOrder), () => setEditingOrder(null), 'delivery-edit-logistics-modal');
  useHistoryModal(Boolean(detailOrder), () => setDetailOrder(null), 'delivery-parcel-detail-modal');
  useHistoryModal(Boolean(labelPrintOrder), () => setLabelPrintOrder(null), 'delivery-label-print-modal');
  useHistoryModal(isHandoverSheetOpen, () => setIsHandoverSheetOpen(false), 'delivery-handover-sheet-modal');

  const { hubStatusMap, hubCustomCouriers, manualCouriers } = useCourierIntegrationStatus();

  const registeredCouriers = useMemo(() => {
    const base = getAllRegisteredCouriers(settings);
    const seen = new Set(base.map((c) => c.id.toLowerCase()));
    for (const hc of hubCustomCouriers) {
      if (!seen.has(hc.id.toLowerCase())) {
        seen.add(hc.id.toLowerCase());
        base.push({
          id: hc.id,
          name: hc.name,
          nameBn: hc.name,
          matchKeys: [hc.name.toLowerCase(), hc.id.toLowerCase()],
          trackingUrlPattern: '',
          portalUrl: '',
          defaultApiBaseUrl: '',
          isCustom: true,
        });
      }
    }
    return base;
  }, [settings, hubCustomCouriers]);
  const configuredZones = useMemo(() => getConfiguredDeliveryZones(settings), [settings]);

  // ONLY real parcels: booked or assigned to a courier (`assignment.state !== 'unassigned'`)
  const bookedParcelRows = useMemo(() => {
    return orders
      .map((order) => {
        const assignment = getOrderAssignmentState(order);
        if (assignment.state === 'unassigned') return null;

        const overdue = checkOrderOverdue(order, settings);
        const timeline = getRealParcelTimeline(order);
        const zone = resolveAreaToDeliveryZone(
          {
            division: order.division || order.customerDivision,
            district: order.district,
            upazila: order.upazila,
            area: order.area,
            address: order.fullAddress || order.deliveryAddress || order.address,
            deliveryZone:
              order.deliveryZoneName || (order as any).deliveryZone || (order as any).deliveryType,
          },
          settings
        );

        const rawOrderStatus = String(order.orderStatus || (order as any).status || 'Pending') as OrderStatus;
        const cStatusLower = String(order.courierStatus || '').toLowerCase();
        const isDelivered =
          rawOrderStatus === 'Delivered' ||
          rawOrderStatus === 'Completed' ||
          cStatusLower === 'delivered';
        const isReturnedOrCancelled =
          rawOrderStatus === 'Returned' ||
          rawOrderStatus === 'Refunded' ||
          rawOrderStatus === 'Cancelled' ||
          cStatusLower.includes('return') ||
          cStatusLower.includes('cancel');
        const isInTransit =
          !isDelivered &&
          !isReturnedOrCancelled &&
          (assignment.state === 'consigned' ||
            rawOrderStatus === 'In Transit' ||
            rawOrderStatus === 'Out for Delivery' ||
            (rawOrderStatus as string) === 'Sent to Courier' ||
            rawOrderStatus === 'Shipped');

        const cleanPhone = String(
          order.deliveryMobile || order.customerMobile || order.customerPhone || order.phone || ''
        )
          .replace(/\D/g, '')
          .slice(-11);

        const trackingUrl =
          buildCourierTrackingUrl(assignment.canonicalCourierName, assignment.trackingId, settings) ||
          order.trackingUrl ||
          order.courierTrackingUrl ||
          '';

        const whatsappHref = buildOrderWhatsAppTrackingHref(
          order,
          settings,
          assignment.canonicalCourierName,
          assignment.trackingId
        );

        return {
          order,
          assignment,
          zone,
          overdue,
          timeline,
          isDelivered,
          isReturnedOrCancelled,
          isInTransit,
          cleanPhone,
          trackingUrl,
          whatsappHref,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [orders, settings, configuredZones]);

  // Counts strictly over booked/assigned parcels
  const counts = useMemo(() => {
    const total = bookedParcelRows.length;
    const consigned = bookedParcelRows.filter((r) => r.assignment.state === 'consigned').length;
    const pendingConsignment = bookedParcelRows.filter(
      (r) => r.assignment.state === 'courier_selected'
    ).length;
    const inTransit = bookedParcelRows.filter((r) => r.isInTransit).length;
    const delivered = bookedParcelRows.filter((r) => r.isDelivered).length;
    const returnedCancelled = bookedParcelRows.filter((r) => r.isReturnedOrCancelled).length;
    const overdue = bookedParcelRows.filter((r) => r.overdue.isOverdue).length;

    return {
      total,
      consigned,
      pendingConsignment,
      inTransit,
      delivered,
      returnedCancelled,
      overdue,
    };
  }, [bookedParcelRows]);

  const connectedRegisteredCouriers = useMemo(
    () =>
      registeredCouriers.filter((c) => isCourierConnectedInHub(c.id, settings, hubStatusMap, orders)),
    [registeredCouriers, settings, hubStatusMap, orders]
  );

  const courierDropdownOptions = useMemo(
    () => getConnectedParcelTrackingCourierNames(registeredCouriers, settings, hubStatusMap, orders),
    [registeredCouriers, settings, hubStatusMap, orders]
  );

  // Reset courierFilter cleanly if the selected courier is no longer connected
  useEffect(() => {
    if (courierFilter === 'All') return;
    const stillConnected = courierDropdownOptions.some(
      (name) => name.toLowerCase() === courierFilter.toLowerCase()
    );
    if (!stillConnected) {
      setCourierFilter('All');
    }
  }, [courierFilter, courierDropdownOptions]);

  const filteredRows = useMemo(() => {
    return bookedParcelRows.filter((r) => {
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const idMatch = String(r.order.id || '').toLowerCase().includes(q);
        const nameMatch = String(r.order.deliveryName || r.order.customerName || '')
          .toLowerCase()
          .includes(q);
        const phoneMatch = String(
          r.order.deliveryMobile || r.order.customerMobile || r.order.customerPhone || r.order.phone || ''
        )
          .toLowerCase()
          .includes(q);
        const trackMatch = String(r.assignment.trackingId || '').toLowerCase().includes(q);
        if (!idMatch && !nameMatch && !phoneMatch && !trackMatch) return false;
      }

      if (courierFilter !== 'All') {
        if (r.assignment.canonicalCourierName.toLowerCase() !== courierFilter.toLowerCase()) {
          return false;
        }
      }

      if (activeFilter === 'consigned') return r.assignment.state === 'consigned';
      if (activeFilter === 'pending_consignment') return r.assignment.state === 'courier_selected';
      if (activeFilter === 'in_transit') return r.isInTransit;
      if (activeFilter === 'delivered') return r.isDelivered;
      if (activeFilter === 'returned_cancelled') return r.isReturnedOrCancelled;
      if (activeFilter === 'overdue') return r.overdue.isOverdue;

      return true;
    });
  }, [bookedParcelRows, searchTerm, courierFilter, activeFilter]);

  // Handover sheet groups (only assigned/booked active parcels)
  const handoverGroups = useMemo(() => {
    const activeRows = bookedParcelRows.filter(
      (r) => !r.isDelivered && !r.isReturnedOrCancelled
    );
    const map: Record<string, { courierName: string; rows: typeof bookedParcelRows }> = {};
    activeRows.forEach((r) => {
      const cName = r.assignment.canonicalCourierName;
      if (!map[cName]) {
        map[cName] = { courierName: cName, rows: [] };
      }
      map[cName].rows.push(r);
    });
    return Object.values(map);
  }, [bookedParcelRows]);

  const unifiedHandoverGroups = useMemo<HandoverManifestGroup[]>(() => {
    return handoverGroups.map((grp) => ({
      courierName: grp.courierName,
      rows: grp.rows.map((r) => {
        const fin = computeOrderFinancials(r.order, settings);
        const areaParts = [
          r.order.upazila,
          r.order.district,
          r.order.deliveryZone,
        ].filter((v, idx, arr) => v && String(v).trim() && arr.indexOf(v) === idx);
        return {
          order: r.order,
          courierName: grp.courierName,
          trackingId: r.assignment.trackingId || undefined,
          codAmount: Math.max(0, fin.dueAmount),
          areaLabel:
            areaParts.join(', ') ||
            String(r.order.fullAddress || r.order.deliveryAddress || r.order.address || '').trim(),
        };
      }),
    }));
  }, [handoverGroups, settings]);

  const handleCopyText = (text: string, label: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(text);
    showToast(`${label} কপি হয়েছে`, 'info');
    setTimeout(() => setCopiedId(null), 1800);
  };

  const openEditLogisticsModal = (row: (typeof bookedParcelRows)[number]) => {
    setEditingOrder(row.order);
    setCourierNameInput(
      row.assignment.canonicalCourierName ||
        connectedRegisteredCouriers[0]?.name ||
        registeredCouriers[0]?.name ||
        'SteadFast'
    );
    setTrackingNumberInput(row.assignment.trackingId || '');
    setCourierStatusInput(row.order.courierStatus || '');
  };

  const handleSaveLogistics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    setIsUpdatingLogistics(true);
    try {
      const canonicalCourier = normalizeCourierBrandName(courierNameInput) || courierNameInput.trim();
      const trimmedTracking = trackingNumberInput.trim();
      const trackingUrl = buildCourierTrackingUrl(canonicalCourier, trimmedTracking, settings);
      const nowIso = new Date().toISOString();

      const prevEvents = Array.isArray(editingOrder.courierTrackingEvents)
        ? editingOrder.courierTrackingEvents
        : [];
      const nextStatusText =
        courierStatusInput.trim() ||
        (trimmedTracking ? 'in_review' : editingOrder.courierStatus || '');

      const appendedEvents =
        trimmedTracking && prevEvents.length === 0
          ? [
              {
                status: nextStatusText || 'in_review',
                labelBn: `${canonicalCourier}-এ বুকিং সম্পন্ন`,
                timestamp: nowIso,
                note: `ট্র্যাকিং: ${trimmedTracking}`,
                source: 'app' as const,
              },
            ]
          : prevEvents;

      if (onUpdateOrder) {
        await onUpdateOrder(editingOrder.id, {
          courierName: canonicalCourier || undefined,
          trackingNumber: trimmedTracking || undefined,
          courierConsignmentId: trimmedTracking || undefined,
          trackingUrl: trackingUrl || undefined,
          courierTrackingUrl: trackingUrl || undefined,
          courierStatus: nextStatusText || undefined,
          courierBookedAt: editingOrder.courierBookedAt || (trimmedTracking ? nowIso : undefined),
          courierTrackingEvents: appendedEvents,
          courierBookingError: '',
        });
      }

      const currentSt = (editingOrder.orderStatus || (editingOrder as any).status || 'Pending') as OrderStatus;
      const nextSt: OrderStatus =
        trimmedTracking &&
        (currentSt === 'Pending' || currentSt === 'Confirmed' || currentSt === 'Processing')
          ? 'In Transit'
          : currentSt;

      if (onUpdateDelivery) {
        onUpdateDelivery(editingOrder.id, canonicalCourier, trimmedTracking, nextSt);
      } else if (trimmedTracking && onUpdateStatus) {
        onUpdateStatus(editingOrder.id, nextSt);
      }

      showToast(`অর্ডার #${editingOrder.id} সংরক্ষিত হয়েছে`, 'success');
      setEditingOrder(null);
    } catch {
      showToast('আপডেট ব্যর্থ হয়েছে', 'error');
    } finally {
      setIsUpdatingLogistics(false);
    }
  };

  const handleCreateApiConsignment = async () => {
    if (!editingOrder) return;
    setIsCreatingApiConsignment(true);
    try {
      const authHeaders = await buildStaffAuthHeaders({});
      const result = await executeCourierBookingForOrder({
        order: editingOrder,
        courierIdOrName: courierNameInput,
        settings,
        hubStatusMap,
        authHeaders,
        actor: currentStaff
          ? { staffId: currentStaff.id, staffName: currentStaff.name, staffRole: currentStaff.role }
          : undefined,
      });

      if (result.blockedUnverified) {
        showToast(result.errorReason || 'Integration-এ সংযোগ যাচাই বাকি', 'error');
        return;
      }

      if (result.success && result.trackingNumber) {
        setTrackingNumberInput(result.trackingNumber);
        setCourierStatusInput(result.courierStatus || 'in_review');
        if (onUpdateOrder) {
          await onUpdateOrder(editingOrder.id, result.orderUpdates);
        }
        showToast(`বুকিং সফল · ট্র্যাকিং: ${result.trackingNumber}`, 'success');
      } else {
        if (onUpdateOrder && Object.keys(result.orderUpdates).length > 0) {
          await onUpdateOrder(editingOrder.id, result.orderUpdates);
        }
        showToast(result.errorReason || 'বুকিং ব্যর্থ হয়েছে', 'error');
      }
    } finally {
      setIsCreatingApiConsignment(false);
    }
  };

  const syncSingleParcel = async (row: (typeof bookedParcelRows)[number]): Promise<boolean> => {
    if (!row.assignment.trackingId) return false;
    const entry = getCourierRegistryEntry(row.assignment.canonicalCourierName, settings);
    const courierId = entry?.id || 'steadfast';
    const ver = getCourierVerificationState(courierId, settings, hubStatusMap, orders);
    if (ver.status !== 'success') return false;

    const credsPayload = buildCourierCredentialsPayload(courierId, settings);
    const staffHeaders = await buildStaffAuthHeaders({});
    const workerHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (staffHeaders.Authorization) workerHeaders.Authorization = staffHeaders.Authorization;
    const response = await fetch(buildBackendApiUrl('/api/courier/status-check'), {
      method: 'POST',
      headers: workerHeaders,
      body: JSON.stringify({
        ...credsPayload,
        trackingCode: row.assignment.trackingId,
        consignmentId: row.assignment.consignmentId,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data?.success || !data.deliveryStatus) {
      return false;
    }

    const nowIso = new Date().toISOString();
    const deliveryStatus = String(data.deliveryStatus);
    const prevEvents = Array.isArray(row.order.courierTrackingEvents)
      ? row.order.courierTrackingEvents
      : [];
    const lastEventStatus = prevEvents[prevEvents.length - 1]?.status;
    const nextEvents =
      lastEventStatus !== deliveryStatus
        ? [
            ...prevEvents,
            {
              status: deliveryStatus,
              timestamp: nowIso,
              note: data.message || deliveryStatus,
              source: 'courier_api' as const,
            },
          ]
        : prevEvents;

    if (onUpdateOrder) {
      await onUpdateOrder(row.order.id, {
        courierStatus: deliveryStatus,
        courierLastSyncedAt: nowIso,
        courierTrackingEvents: nextEvents,
      });
    }

    const lower = deliveryStatus.toLowerCase();
    let mappedStatus: OrderStatus | null = null;
    if (lower === 'delivered') mappedStatus = 'Delivered';
    else if (lower.includes('return')) mappedStatus = 'Returned';
    else if (lower.includes('cancel')) mappedStatus = 'Cancelled';

    if (mappedStatus) {
      if (onUpdateDelivery) {
        onUpdateDelivery(
          row.order.id,
          row.assignment.canonicalCourierName,
          row.assignment.trackingId,
          mappedStatus
        );
      } else {
        onUpdateStatus?.(row.order.id, mappedStatus);
      }
    }

    return true;
  };

  const handleRefreshParcelStatus = async (row: (typeof bookedParcelRows)[number]) => {
    if (!row.assignment.trackingId) {
      openEditLogisticsModal(row);
      return;
    }
    const entry = getCourierRegistryEntry(row.assignment.canonicalCourierName, settings);
    const courierId = entry?.id || 'steadfast';
    const ver = getCourierVerificationState(courierId, settings, hubStatusMap, orders);
    if (ver.status !== 'success') {
      showToast('Integration-এ এই কুরিয়ারের সংযোগ যাচাই বাকি', 'info');
      return;
    }

    setRefreshingOrderId(row.order.id);
    try {
      const ok = await syncSingleParcel(row);
      showToast(
        ok
          ? `#${row.order.id} স্ট্যাটাস আপডেট হয়েছে`
          : `#${row.order.id} স্ট্যাটাস পাওয়া যায়নি`,
        ok ? 'success' : 'info'
      );
    } catch {
      showToast('কুরিয়ার সার্ভার থেকে স্ট্যাটাস আনা যায়নি', 'error');
    } finally {
      setRefreshingOrderId(null);
    }
  };

  const connectedConsignedRows = useMemo(() => {
    return bookedParcelRows.filter((r) => {
      if (r.assignment.state !== 'consigned') return false;
      if (r.isDelivered || r.isReturnedOrCancelled) return false;
      const entry = getCourierRegistryEntry(r.assignment.canonicalCourierName, settings);
      const cid = entry?.id || '';
      return cid ? getCourierVerificationState(cid, settings, hubStatusMap, orders).status === 'success' : false;
    });
  }, [bookedParcelRows, settings, hubStatusMap, orders]);

  const handleBulkRefreshStatuses = async () => {
    if (connectedConsignedRows.length === 0) {
      showToast('আপডেট করার মতো সংযুক্ত চলমান পার্সেল নেই', 'info');
      return;
    }
    setIsBulkRefreshing(true);
    let updatedCount = 0;
    try {
      for (const row of connectedConsignedRows) {
        try {
          const ok = await syncSingleParcel(row);
          if (ok) updatedCount += 1;
        } catch {
          // continue others
        }
      }
      showToast(`${updatedCount}/${connectedConsignedRows.length}টি পার্সেল আপডেট হয়েছে`, 'success');
    } finally {
      setIsBulkRefreshing(false);
    }
  };

  const formatBanglaDate = (raw?: string) => {
    if (!raw) return '—';
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleDateString('bn-BD', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  };

  const getStatusBanglaBadge = (status: OrderStatus | string) => {
    switch (status) {
      case 'Delivered':
      case 'Completed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" />
            ডেলিভারি হয়েছে
          </span>
        );
      case 'Sent to Courier':
      case 'Shipped':
      case 'In Transit':
      case 'Out for Delivery':
      case 'Ready to Ship':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20">
            <Truck className="w-3 h-3" />
            {status === 'Out for Delivery' ? 'ডেলিভারিতে বেরিয়েছে' : 'পথে আছে'}
          </span>
        );
      case 'Returned':
      case 'Refunded':
      case 'Cancelled':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
            {status === 'Returned' || status === 'Refunded' ? 'ফেরত' : 'বাতিল'}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3 h-3" />
            {status === 'Pending'
              ? 'পেন্ডিং'
              : status === 'Confirmed'
              ? 'কনফার্মড'
              : status === 'Processing'
              ? 'প্রসেসিং'
              : status === 'Packed' || status === 'Packaging'
              ? 'প্যাক করা'
              : status}
          </span>
        );
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF9EC] -m-4 sm:-m-6 p-3 sm:p-6 space-y-6">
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

      {/* Clean Single Header (No 3 Sub-Tabs) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900">ডেলিভারি ও কুরিয়ার</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
          <button
            type="button"
            data-testid="delivery-nav-setup"
            onClick={() => handleSelectDeliverySection('setup')}
            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
              activeSection === 'setup'
                ? 'bg-[#0F766E] text-white shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
            }`}
          >
            সেটআপ
          </button>
          <button
            type="button"
            data-testid="delivery-nav-parcel-tracking"
            onClick={() => handleSelectDeliverySection('parcel-tracking')}
            className={`px-3 py-1.5 rounded-lg transition-colors cursor-pointer ${
              activeSection === 'parcel-tracking'
                ? 'bg-[#0F766E] text-white shadow-sm'
                : 'bg-[#0F766E]/10 hover:bg-[#0F766E]/20 text-[#0F766E]'
            }`}
          >
            পার্সেল ট্র্যাকিং ({counts.total})
          </button>
        </div>
      </div>

      {/* =====================================================================
          SECTION 1: সেটআপ
          ===================================================================== */}
      <section id="delivery-setup" className="space-y-4">
        <AdminCourierLogisticsSettings
          settings={settings}
          orders={orders}
          onUpdateSettings={onUpdateSettings}
          showToast={showToast}
          onNavigateToIntegration={onNavigateToIntegration}
          onRecordAuditLog={onRecordAuditLog}
          onDirtyStateChange={onDirtyStateChange}
        />
      </section>

      {/* =====================================================================
          SECTION 2: পার্সেল ট্র্যাকিং (ONLY Booked / Assigned Parcels)
          ===================================================================== */}
      <section id="parcel-tracking" className="space-y-4">
        {/* Section Header + Bulk Refresh + Handover Print */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 sm:p-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
              <Package className="w-4.5 h-4.5" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">পার্সেল ট্র্যাকিং</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBulkRefreshStatuses}
              disabled={isBulkRefreshing || connectedConsignedRows.length === 0}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0F766E]/30 bg-white hover:bg-teal-50 disabled:opacity-50 text-[#0F766E] text-xs font-bold cursor-pointer disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isBulkRefreshing ? 'animate-spin' : ''}`} />
              <span>সব আপডেট করুন ({connectedConsignedRows.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setIsHandoverSheetOpen(true)}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>আজকের হ্যান্ডওভার তালিকা</span>
            </button>
          </div>
        </div>

        {/* Minimal KPI Strip (No COD money totals) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'মোট পার্সেল', val: counts.total, tone: 'text-slate-900' },
            { label: 'হস্তান্তরিত', val: counts.consigned, tone: 'text-[#0F766E]' },
            { label: 'পথে আছে', val: counts.inTransit, tone: 'text-[#0F766E]' },
            { label: 'ডেলিভারি সম্পন্ন', val: counts.delivered, tone: 'text-emerald-700' },
            { label: 'ফেরত / বাতিল', val: counts.returnedCancelled, tone: 'text-slate-800' },
            {
              label: 'দেরি',
              val: counts.overdue,
              tone: counts.overdue > 0 ? 'text-amber-700' : 'text-slate-500',
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-3.5"
            >
              <div className="text-xs font-semibold text-slate-600">{kpi.label}</div>
              <div className={`text-2xl font-bold mt-1 tabular-nums ${kpi.val === 0 ? 'text-slate-400' : kpi.tone}`}>
                {kpi.val}
              </div>
            </div>
          ))}
        </div>

        {/* Search, Per-Courier Filter & Status Chips */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ট্র্যাকিং আইডি, ফোন বা অর্ডার #"
                className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#0F766E]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-slate-500 shrink-0" />
              <span className="text-xs font-semibold text-slate-700">কুরিয়ার:</span>
              <select
                value={courierFilter}
                onChange={(e) => setCourierFilter(e.target.value)}
                className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:outline-none focus:border-[#0F766E]"
              >
                <option value="All">সব কুরিয়ার ({counts.total})</option>
                {courierDropdownOptions.map((cName) => (
                  <option key={cName} value={cName}>
                    {cName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'all', label: `সব (${counts.total})` },
                { key: 'consigned', label: `হস্তান্তরিত (${counts.consigned})` },
                { key: 'pending_consignment', label: `কনসাইনমেন্ট বাকি (${counts.pendingConsignment})` },
                { key: 'in_transit', label: `পথে আছে (${counts.inTransit})` },
                { key: 'delivered', label: `ডেলিভারি সম্পন্ন (${counts.delivered})` },
                { key: 'returned_cancelled', label: `ফেরত / বাতিল (${counts.returnedCancelled})` },
                {
                  key: 'overdue',
                  label: `দেরি (${counts.overdue})`,
                  isWarning: counts.overdue > 0,
                },
              ] as Array<{ key: TrackingFilterKey; label: string; isWarning?: boolean }>
            ).map((chip) => {
              const isActive = activeFilter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setActiveFilter(chip.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                    isActive
                      ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-sm'
                      : chip.isWarning
                      ? 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Parcel List: Mobile Cards (< md) + Desktop Table (>= md) */}
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          {filteredRows.length === 0 ? (
            <div className="p-8 sm:p-10 text-center space-y-2.5">
              <Package className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-800">
                {bookedParcelRows.length === 0
                  ? 'কোনো বুকড পার্সেল নেই'
                  : 'এই ফিল্টারে কোনো পার্সেল নেই'}
              </div>
              {bookedParcelRows.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveFilter('all');
                    setCourierFilter('All');
                    setSearchTerm('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0F766E] text-white hover:bg-[#0D655E] cursor-pointer"
                >
                  সব ফিল্টার রিসেট করুন
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Cards (< md, 360px safe) */}
              <div className="md:hidden divide-y divide-slate-200">
                {filteredRows.map((row) => {
                  const { order, assignment, overdue, timeline, zone } = row;
                  const deliveryFee = Number(order.deliveryCharge || 0);
                  const isMenuOpen = openActionMenuId === order.id;
                  return (
                    <div key={order.id} className="p-3.5 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="text-sm font-bold text-[#0F766E] hover:underline cursor-pointer"
                            >
                              #{order.id}
                            </button>
                            <span className="text-[11px] text-slate-500">
                              {formatBanglaDate(order.createdAt || (order as any).date)}
                            </span>
                          </div>
                          <div className="font-bold text-slate-900 mt-0.5 truncate">
                            {order.deliveryName || order.customerName || 'গ্রাহক'}
                          </div>
                          <div className="text-slate-600 font-mono mt-0.5">
                            {order.deliveryMobile ||
                              order.customerMobile ||
                              order.customerPhone ||
                              order.phone ||
                              '—'}
                          </div>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {getStatusBanglaBadge(
                            (order.orderStatus || (order as any).status || 'Pending') as OrderStatus
                          )}
                          <span className="text-[11px] font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums">
                            চার্জ: ৳{deliveryFee.toLocaleString('en-BD')}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0F766E]/10 text-[#0F766E] font-bold">
                          <Truck className="w-3 h-3" />
                          <span>{assignment.canonicalCourierName}</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold">
                          {getZoneShortBanglaLabel(zone)}
                        </span>
                        {overdue.isOverdue && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                            <Clock className="w-3 h-3 text-amber-600" />
                            <span>দেরি ({overdue.elapsedDays} দিন+)</span>
                          </span>
                        )}
                      </div>

                      {assignment.trackingId ? (
                        <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-slate-900 truncate">
                            {assignment.trackingId}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleCopyText(assignment.trackingId, 'ট্র্যাকিং আইডি')}
                              className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-600"
                              aria-label="কপি করুন"
                            >
                              {copiedId === assignment.trackingId ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {row.trackingUrl && (
                              <a
                                href={row.trackingUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg bg-white border border-slate-200 text-[#0F766E]"
                                aria-label="ট্র্যাক"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-lg">
                          কনসাইনমেন্ট বাকি
                        </div>
                      )}

                      {order.courierBookingError && (
                        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-semibold flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{order.courierBookingError}</span>
                        </div>
                      )}

                      {timeline.length > 0 && (
                        <div className="space-y-1 bg-slate-50 rounded-xl p-2.5 border border-slate-200/70">
                          {timeline.map((step) => (
                            <div key={step.key} className="flex items-center justify-between gap-2 text-[11px]">
                              <span
                                className={
                                  step.isErrorOrReturn
                                    ? 'font-bold text-rose-700'
                                    : step.isCurrent
                                    ? 'font-bold text-[#0F766E]'
                                    : 'font-medium text-slate-700'
                                }
                              >
                                • {step.labelBn}
                              </span>
                              {step.timestamp && (
                                <span className="text-slate-400 shrink-0">
                                  {formatBanglaDate(step.timestamp)}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Mobile Actions: same order as desktop, >=44px tap targets, tidy ⋯ menu */}
                      <div className="relative flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setOpenActionMenuId(null);
                            openEditLogisticsModal(row);
                          }}
                          className="min-h-[44px] flex-1 px-3 rounded-xl bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] border border-[#0F766E]/25 font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>লজিস্টিকস</span>
                        </button>

                        {assignment.state === 'consigned' && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenActionMenuId(null);
                              handleRefreshParcelStatus(row);
                            }}
                            disabled={refreshingOrderId === order.id}
                            className="min-h-[44px] px-3.5 rounded-xl bg-teal-50/80 hover:bg-teal-100 text-[#0F766E] border border-teal-200 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                refreshingOrderId === order.id ? 'animate-spin' : ''
                              }`}
                            />
                            <span>আপডেট</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setOpenActionMenuId((prev) => (prev === order.id ? null : order.id))
                          }
                          aria-label="আরও অ্যাকশন"
                          className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 inline-flex items-center justify-center cursor-pointer"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {isMenuOpen && (
                          <div className="absolute right-0 bottom-12 z-20 w-44 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                setOpenActionMenuId(null);
                                setDetailOrder(order);
                              }}
                              className="w-full min-h-[40px] px-3 text-left font-semibold text-slate-700 hover:bg-teal-50 hover:text-[#0F766E] flex items-center gap-2 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>বিস্তারিত</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenActionMenuId(null);
                                setLabelPrintOrder(order);
                              }}
                              className="w-full min-h-[40px] px-3 text-left font-semibold text-slate-700 hover:bg-teal-50 hover:text-[#0F766E] flex items-center gap-2 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>লেবেল</span>
                            </button>
                            {row.whatsappHref && (
                              <a
                                href={row.whatsappHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => setOpenActionMenuId(null)}
                                className="w-full min-h-[40px] px-3 font-semibold text-[#0F766E] hover:bg-teal-50 flex items-center gap-2"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                <span>WhatsApp</span>
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <th className="py-3.5 px-4 font-bold">অর্ডার</th>
                      <th className="py-3.5 px-4 font-bold">গ্রাহক</th>
                      <th className="py-3.5 px-4 font-bold">কুরিয়ার ও ট্র্যাকিং</th>
                      <th className="py-3.5 px-4 font-bold">চার্জ</th>
                      <th className="py-3.5 px-4 font-bold min-w-[210px]">স্ট্যাটাস</th>
                      <th className="py-3.5 px-4 font-bold text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {filteredRows.map((row) => {
                      const { order, assignment, overdue, timeline, zone } = row;
                      const deliveryFee = Number(order.deliveryCharge || 0);
                      return (
                        <tr key={order.id} className="hover:bg-slate-50/80 transition-colors align-top">
                          {/* 1. Order */}
                          <td className="py-4 px-4 space-y-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setDetailOrder(order)}
                              className="text-sm font-bold text-[#0F766E] hover:underline cursor-pointer block"
                            >
                              #{order.id}
                            </button>
                            <div className="text-[11px] text-slate-500">
                              {formatBanglaDate(order.createdAt || (order as any).date)}
                            </div>
                            {overdue.isOverdue && (
                              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
                                <Clock className="w-3 h-3 text-amber-600" />
                                <span>দেরি ({overdue.elapsedDays} দিন+)</span>
                              </div>
                            )}
                          </td>

                          {/* 2. Customer */}
                          <td className="py-4 px-4 space-y-1">
                            <div className="font-bold text-slate-900">
                              {order.deliveryName || order.customerName || 'গ্রাহক'}
                            </div>
                            <div className="text-slate-600 flex items-center gap-1">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="font-mono">
                                {order.deliveryMobile ||
                                  order.customerMobile ||
                                  order.customerPhone ||
                                  order.phone ||
                                  '—'}
                              </span>
                            </div>
                            <div className="text-slate-600 flex items-start gap-1 max-w-[200px]">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" />
                              <span className="line-clamp-2">
                                {order.fullAddress ||
                                  order.deliveryAddress ||
                                  order.address ||
                                  order.district ||
                                  'ঢাকা'}
                              </span>
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500">
                              {getZoneShortBanglaLabel(zone)}
                            </div>
                          </td>

                          {/* 3. Courier & Tracking */}
                          <td className="py-4 px-4 space-y-2">
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0F766E]/10 text-[#0F766E] font-bold">
                              <Truck className="w-3.5 h-3.5" />
                              <span>{assignment.canonicalCourierName}</span>
                            </div>

                            {assignment.state === 'consigned' ? (
                              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 max-w-[210px]">
                                <span className="text-xs font-bold font-mono text-slate-900 select-all truncate">
                                  {assignment.trackingId}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleCopyText(assignment.trackingId, 'ট্র্যাকিং আইডি')}
                                    className="p-1 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                                    title="কপি করুন"
                                  >
                                    {copiedId === assignment.trackingId ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                  {row.trackingUrl && (
                                    <a
                                      href={row.trackingUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="p-1 rounded hover:bg-slate-200 text-[#0F766E]"
                                      title="ট্র্যাক করুন"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md inline-block">
                                কনসাইনমেন্ট বাকি
                              </div>
                            )}

                            {order.courierBookingError && (
                              <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 font-semibold max-w-[210px]">
                                {order.courierBookingError}
                              </div>
                            )}
                          </td>

                          {/* 4. Charge */}
                          <td className="py-4 px-4 whitespace-nowrap">
                            <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                              ৳{deliveryFee.toLocaleString('en-BD')}
                            </span>
                          </td>

                          {/* 5. Status */}
                          <td className="py-4 px-4 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {getStatusBanglaBadge(
                                (order.orderStatus || (order as any).status || 'Pending') as OrderStatus
                              )}
                              {order.courierStatus && (
                                <span className="text-[11px] font-mono text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                                  {order.courierStatus}
                                </span>
                              )}
                            </div>

                            {timeline.length > 0 && (
                              <div className="space-y-1 pt-0.5">
                                {timeline.map((st) => (
                                  <div key={st.key} className="flex items-center gap-1.5 text-[11px]">
                                    <span
                                      className={`w-2 h-2 rounded-full shrink-0 ${
                                        st.isErrorOrReturn
                                          ? 'bg-red-500'
                                          : st.isCurrent
                                          ? 'bg-[#0F766E]'
                                          : 'bg-emerald-500'
                                      }`}
                                    />
                                    <span
                                      className={
                                        st.isErrorOrReturn
                                          ? 'font-bold text-red-700'
                                          : st.isCurrent
                                          ? 'font-bold text-[#0F766E]'
                                          : 'text-slate-700'
                                      }
                                    >
                                      {st.labelBn}
                                    </span>
                                    {st.timestamp && (
                                      <span className="text-slate-400">
                                        · {formatBanglaDate(st.timestamp)}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>

                          {/* 6. Actions (consistent tinted Deep Teal chips in identical order) */}
                          <td className="py-4 px-4 text-right">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditLogisticsModal(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>লজিস্টিকস</span>
                              </button>
                              {assignment.state === 'consigned' && (
                                <button
                                  type="button"
                                  onClick={() => handleRefreshParcelStatus(row)}
                                  disabled={refreshingOrderId === order.id}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] border border-[#0F766E]/20 text-xs font-semibold cursor-pointer disabled:opacity-50"
                                >
                                  <RefreshCw
                                    className={`w-3.5 h-3.5 ${
                                      refreshingOrderId === order.id ? 'animate-spin' : ''
                                    }`}
                                  />
                                  <span>আপডেট</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDetailOrder(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-teal-50 text-slate-700 hover:text-[#0F766E] border border-slate-200 text-xs font-semibold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>বিস্তারিত</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setLabelPrintOrder(order)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-teal-50 text-slate-700 hover:text-[#0F766E] border border-slate-200 text-xs font-semibold cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                <span>লেবেল</span>
                              </button>
                              {row.whatsappHref && (
                                <a
                                  href={row.whatsappHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-[#0F766E] border border-[#0F766E]/20 text-xs font-semibold"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>WhatsApp</span>
                                </a>
                              )}
                            </div>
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
      </section>

      {/* =====================================================================
          MODAL 1: Edit Logistics / Create Consignment (NO credentials, NO COD ledger)
          ===================================================================== */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center">
                  <Truck className="w-4 h-4" />
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  কুরিয়ার ও ট্র্যাকিং (#{editingOrder.id})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveLogistics} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">কুরিয়ার</label>
                <select
                  value={courierNameInput}
                  onChange={(e) => setCourierNameInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl font-semibold text-slate-800 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                >
                  {connectedRegisteredCouriers.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                  {courierNameInput &&
                    !connectedRegisteredCouriers.some(
                      (c) => c.name.toLowerCase() === courierNameInput.trim().toLowerCase()
                    ) &&
                    !manualCouriers.some(
                      (mc) => mc.name.toLowerCase() === courierNameInput.trim().toLowerCase()
                    ) && (
                      <option value={courierNameInput}>
                        {courierNameInput} (সংযোগ বাকি)
                      </option>
                    )}
                  {manualCouriers.map((mc) => (
                    <option key={mc.id} value={mc.name}>
                      {mc.name} (ম্যানুয়াল — API নেই)
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const matchedManual = manualCouriers.find(
                  (mc) => mc.name.toLowerCase() === courierNameInput.trim().toLowerCase()
                );
                if (matchedManual) {
                  return (
                    <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">
                          {matchedManual.name}
                        </span>
                        <span className="text-[11px] font-bold text-amber-800 bg-white border border-amber-300 px-2 py-0.5 rounded">
                          ম্যানুয়াল কুরিয়ার (API নেই)
                        </span>
                      </div>
                      {matchedManual.phone && (
                        <p className="text-xs font-mono text-slate-700">
                          ফোন: {matchedManual.phone}
                        </p>
                      )}
                      {matchedManual.hubAddress && (
                        <p className="text-xs text-slate-600">
                          হাব ঠিকানা: {matchedManual.hubAddress}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const text = `${matchedManual.name} (${matchedManual.phone})\nহাব: ${matchedManual.hubAddress}\nঅর্ডার #${editingOrder.id}\nগ্রাহক: ${editingOrder.deliveryName || editingOrder.customerName || '—'} (${editingOrder.deliveryMobile || editingOrder.customerMobile || editingOrder.phone || '—'})`;
                          navigator.clipboard.writeText(text).catch(() => {});
                          showToast('ম্যানুয়াল হ্যান্ডওভার তথ্য কপি হয়েছে', 'success');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-amber-900 hover:bg-amber-50 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>হ্যান্ডওভার তথ্য কপি করুন</span>
                      </button>
                    </div>
                  );
                }

                const selectedEntry = getCourierRegistryEntry(courierNameInput, settings);
                const hubMatch = hubCustomCouriers.find(
                  (hc) => hc.name.toLowerCase() === courierNameInput.trim().toLowerCase()
                );
                const ver = selectedEntry
                  ? getCourierVerificationState(selectedEntry.id, settings, hubStatusMap, orders)
                  : { status: 'untested' as const };
                const isVerified =
                  ver.status === 'success' ||
                  Boolean(hubMatch && hubMatch.status === 'connected' && !hubMatch.disconnected);

                return (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        {selectedEntry?.name || courierNameInput} এপিআই বুকিং
                      </span>
                      {isVerified ? (
                        <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded">
                          সংযুক্ত
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                          সংযোগ যাচাই বাকি
                        </span>
                      )}
                    </div>

                    {isVerified ? (
                      <button
                        type="button"
                        onClick={handleCreateApiConsignment}
                        disabled={isCreatingApiConsignment}
                        className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-[#0F766E] text-white hover:bg-[#0D655E] disabled:opacity-50 cursor-pointer"
                      >
                        {isCreatingApiConsignment ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isCreatingApiConsignment
                            ? 'বুকিং হচ্ছে...'
                            : `${selectedEntry?.name || courierNameInput}-এ বুকিং করুন`}
                        </span>
                      </button>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-600 font-medium">
                          আগে Integration-এ সংযোগ যাচাই করুন
                        </span>
                        {onNavigateToIntegration && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOrder(null);
                              onNavigateToIntegration();
                            }}
                            className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer shrink-0"
                          >
                            Integration-এ যান →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ট্র্যাকিং আইডি</label>
                  <input
                    type="text"
                    value={trackingNumberInput}
                    onChange={(e) => setTrackingNumberInput(e.target.value)}
                    placeholder="SF-10928374"
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">কুরিয়ার স্ট্যাটাস</label>
                  <input
                    type="text"
                    value={courierStatusInput}
                    onChange={(e) => setCourierStatusInput(e.target.value)}
                    placeholder="in_review / in_transit"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingOrder(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isUpdatingLogistics}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-[#0F766E] text-white hover:bg-[#0D655E] cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isUpdatingLogistics ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: Parcel Detail Modal (Real Timeline Only)
          ===================================================================== */}
      {detailOrder &&
        (() => {
          const row = bookedParcelRows.find((r) => r.order.id === detailOrder.id);
          if (!row) return null;
          return (
            <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-5 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">পার্সেল #{detailOrder.id}</h3>
                    <div className="text-xs text-slate-500">
                      তারিখ: {formatBanglaDate(detailOrder.createdAt || (detailOrder as any).date)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailOrder(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Real Timeline */}
                {row.timeline.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="text-xs font-bold text-slate-800">পার্সেল টাইমলাইন</div>
                    <div className="space-y-1.5">
                      {row.timeline.map((st) => (
                        <div key={st.key} className="flex items-center justify-between text-xs">
                          <span
                            className={
                              st.isErrorOrReturn
                                ? 'font-bold text-rose-700'
                                : st.isCurrent
                                ? 'font-bold text-[#0F766E]'
                                : 'font-medium text-slate-800'
                            }
                          >
                            • {st.labelBn}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatBanglaDate(st.timestamp)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                    <div className="font-bold text-slate-900">গ্রাহক ও ঠিকানা</div>
                    <div>
                      নাম: <strong>{detailOrder.deliveryName || detailOrder.customerName}</strong>
                    </div>
                    <div>
                      ফোন:{' '}
                      <strong className="font-mono">
                        {detailOrder.deliveryMobile ||
                          detailOrder.customerMobile ||
                          detailOrder.customerPhone ||
                          detailOrder.phone}
                      </strong>
                    </div>
                    <div>
                      ঠিকানা:{' '}
                      {detailOrder.fullAddress ||
                        detailOrder.deliveryAddress ||
                        detailOrder.address}
                    </div>
                    <div>জোন: {getZoneShortBanglaLabel(row.zone)}</div>
                  </div>

                  <div className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                    <div className="font-bold text-slate-900">কুরিয়ার তথ্য</div>
                    <div>
                      কুরিয়ার: <strong>{row.assignment.canonicalCourierName}</strong>
                    </div>
                    <div>
                      ট্র্যাকিং আইডি:{' '}
                      <strong className="font-mono">
                        {row.assignment.trackingId || 'কনসাইনমেন্ট বাকি'}
                      </strong>
                    </div>
                    {detailOrder.courierStatus && (
                      <div>কুরিয়ার স্ট্যাটাস: {detailOrder.courierStatus}</div>
                    )}
                    {row.whatsappHref && (
                      <div className="pt-1">
                        <a
                          href={row.whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 font-bold"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp ট্র্যাকিং খসড়া</span>
                        </a>
                      </div>
                    )}
                  </div>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden text-xs">
                  <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                    পণ্য ({detailOrder.items?.length || 0})
                  </div>
                  <div className="divide-y divide-slate-100">
                    {(detailOrder.items || []).map((it, idx) => (
                      <div key={idx} className="px-3.5 py-2.5 flex items-center justify-between">
                        <div>
                          <span className="font-bold text-slate-900">
                            {it.productName || (it as any).name}
                          </span>
                          <span className="text-slate-500 ml-2">× {it.quantity}</span>
                        </div>
                        <span className="font-bold text-slate-800">
                          ৳{(Number(it.price || 0) * Number(it.quantity || 1)).toLocaleString('en-BD')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDetailOrder(null);
                      setLabelPrintOrder(detailOrder);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>শিপিং লেবেল</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailOrder(null);
                      openEditLogisticsModal(row);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D655E] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>সম্পাদনা</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* =====================================================================
          MODAL 3: Shipping Label Print Preview
          ===================================================================== */}
      {labelPrintOrder &&
        (() => {
          const assignment = getOrderAssignmentState(labelPrintOrder);
          return (
            <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-4 shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 print:hidden">
                  <h3 className="text-base font-bold text-slate-900">শিপিং লেবেল</h3>
                  <button
                    type="button"
                    onClick={() => setLabelPrintOrder(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-5 rounded-xl border-2 border-slate-900 space-y-3 text-slate-900">
                  <div className="flex items-center justify-between border-b-2 border-slate-900 pb-2">
                    <div>
                      <div className="text-lg font-extrabold tracking-tight">KenaX BD</div>
                      <div className="text-xs font-semibold">অর্ডার #{labelPrintOrder.id}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-bold uppercase">কুরিয়ার</div>
                      <div className="text-sm font-extrabold">
                        {assignment.canonicalCourierName || '—'}
                      </div>
                    </div>
                  </div>

                  {assignment.trackingId && (
                    <div className="p-2 bg-slate-100 rounded-lg text-center border border-slate-300">
                      <div className="text-[10px] font-bold uppercase text-slate-600">ট্র্যাকিং আইডি</div>
                      <div className="text-lg font-extrabold font-mono tracking-wider">
                        {assignment.trackingId}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-slate-500 uppercase">প্রাপক:</div>
                    <div className="text-base font-extrabold">
                      {labelPrintOrder.deliveryName || labelPrintOrder.customerName}
                    </div>
                    <div className="text-sm font-bold font-mono">
                      ফোন:{' '}
                      {labelPrintOrder.deliveryMobile ||
                        labelPrintOrder.customerMobile ||
                        labelPrintOrder.customerPhone ||
                        labelPrintOrder.phone}
                    </div>
                    <div className="text-xs font-medium pt-0.5">
                      ঠিকানা:{' '}
                      {labelPrintOrder.fullAddress ||
                        labelPrintOrder.deliveryAddress ||
                        labelPrintOrder.address}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => setLabelPrintOrder(null)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 text-slate-700 cursor-pointer"
                  >
                    বন্ধ করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:bg-[#0D655E] cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>প্রিন্ট করুন</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* =====================================================================
          MODAL 4: Unified Courier Handover Manifest (Shared Print System)
          ===================================================================== */}
      <SharedPrintModal
        isOpen={isHandoverSheetOpen}
        initialDocumentType="handover_manifest"
        orders={unifiedHandoverGroups.flatMap((g) => g.rows.map((r) => r.order))}
        settings={settings}
        handoverGroups={unifiedHandoverGroups}
        handoverDateIso={new Date().toISOString()}
        staffName={currentStaff?.name}
        allowTypeSwitch={false}
        onClose={() => setIsHandoverSheetOpen(false)}
      />
    </div>
  );
};
