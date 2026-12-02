import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Coins,
  Download,
  Edit,
  Heart,
  KeyRound,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  PhoneCall,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  CustomerRecord,
  NewsletterSubscriber,
  Order,
  StaffUser,
  UserRole,
} from '../../types';
import {
  deleteNewsletterSubscriber,
  subscribeToNewsletterSubscribers,
} from '../../lib/firebase';
import {
  getCollectionTotalCount,
  searchCustomersInFirestore,
} from '../../lib/firestorePagination';
import { adminDataCache } from '../../lib/adminCache';
import { getEnvCollectionName } from '../../utils/envHelper';
import { isUnifiedTestOrder } from '../../utils/salesAnalytics';
import { useLanguage } from '../../context/LanguageContext';
import { MobileActionOverflowMenu } from './MobileActionOverflowMenu';
import {
  normalizeCustomerPhone,
  resolveCustomerIdentities,
} from './customers/customerIdentityEngine';
import {
  CUSTOMER_DATE_PRESETS,
  CUSTOMER_MANUAL_TAGS,
  CUSTOMER_SORT_OPTIONS,
  buildDuplicatePhoneSet,
  buildRegistrationTrend,
  computeUnlinkedOrdersCount,
  exportCustomersCsvFile,
  formatCustDate,
  formatCustNum,
  formatCustTaka,
  getCallLink,
  getIdentityLastOrderIso,
  getIdentityManualTag,
  getIdentityNetSpend,
  getIdentityOrdersCount,
  getIdentityExcludedOrdersCount,
  getIdentityRegisteredDateIso,
  getIdentityWishlistCount,
  getWhatsAppLink,
  isIdentityCompleteContact,
  isIdentityDormant,
  isIdentityDuplicatePhone,
  isTestCustomerIdentity,
  maskCustomerPhone,
  matchesIdentityDateRange,
  sortIdentities,
  type CsvExportScope,
  type CustomerChipFilter,
  type CustomerDateRange,
  type CustomerSortBy,
  type CustomerSpecialFilter,
  type CustomerTagFilter,
} from './customers/customersUtils';
import {
  CustomerTabCharts,
  type CustomerSegmentSlice,
} from './customers/CustomerTabCharts';
import { SubscriberSection } from './customers/SubscriberSection';
import {
  BlockCustomerModal,
  CsvExportModal,
  DeleteCustomerModal,
  EditCustomerModal,
  SafeResetPasswordModal,
} from './customers/CustomerActionModals';
import {
  getCurrentNavId,
  loadNavViewSnapshot,
  saveNavViewSnapshot,
  loadRouteStateFallback,
  saveRouteStateFallback,
  useHistoryModal,
} from '../../utils/navigationHistory';
import { formatCustomerEmailDisplay } from '../../utils/customerEmailPlaceholder';

interface AdminCustomersProps {
  customers: CustomerRecord[];
  orders: Order[];
  onToggleCustomerStatus: (customerId: string, blockReason?: string) => void;
  onResetCustomerPassword?: (customerId: string, newPassword: string) => void;
  onEditCustomer?: (customerId: string, updatedData: Partial<CustomerRecord>) => void;
  onDeleteCustomer?: (customerId: string) => void;
  onOpenCustomerPerformance: (customerKey: string) => void;
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  cacheScope?: string;
  storeEmail?: string;
}

export const AdminCustomers: React.FC<AdminCustomersProps> = ({
  customers,
  orders,
  onToggleCustomerStatus,
  onResetCustomerPassword,
  onEditCustomer,
  onDeleteCustomer,
  onOpenCustomerPerformance,
  currentRole,
  currentStaff,
  cacheScope,
  storeEmail,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const initialCustomersSnap = useMemo(() => {
    const navSnap = loadNavViewSnapshot(getCurrentNavId())?.customersState;
    if (navSnap) return navSnap;
    return loadRouteStateFallback<Record<string, any>>('admin:customers');
  }, []);

  // Filters, Sorting & Scopes
  const [chipFilter, setChipFilter] = useState<CustomerChipFilter>(
    initialCustomersSnap?.chipFilter || 'all'
  );
  const [specialFilter, setSpecialFilter] = useState<CustomerSpecialFilter>(
    initialCustomersSnap?.specialFilter || 'all'
  );
  const [tagFilter, setTagFilter] = useState<CustomerTagFilter>(
    initialCustomersSnap?.tagFilter || 'all'
  );
  const [areaFilter, setAreaFilter] = useState<string>(initialCustomersSnap?.areaFilter || 'all');
  const [dateRange, setDateRange] = useState<CustomerDateRange>(
    initialCustomersSnap?.dateRange || 'all'
  );
  const [customStartDate, setCustomStartDate] = useState<string>(
    initialCustomersSnap?.customStartDate || ''
  );
  const [customEndDate, setCustomEndDate] = useState<string>(
    initialCustomersSnap?.customEndDate || ''
  );
  const [sortBy, setSortBy] = useState<CustomerSortBy>(
    initialCustomersSnap?.sortBy || 'recent_desc'
  );
  const [excludeTest, setExcludeTest] = useState<boolean>(
    typeof initialCustomersSnap?.excludeTest === 'boolean' ? initialCustomersSnap.excludeTest : false
  );
  const [searchQuery, setSearchQuery] = useState<string>(initialCustomersSnap?.searchQuery || '');

  // Subscribers State
  const [subscribers, setSubscribers] = useState<NewsletterSubscriber[]>([]);
  const [subscriberSearch, setSubscriberSearch] = useState<string>(
    initialCustomersSnap?.subscriberSearch || ''
  );

  // Pagination & Remote Search
  const [customerPage, setCustomerPage] = useState<number>(
    Number(initialCustomersSnap?.customerPage) > 0 ? Number(initialCustomersSnap.customerPage) : 1
  );
  const [customerPageSize, setCustomerPageSize] = useState<number>(
    Number(initialCustomersSnap?.customerPageSize) > 0 ? Number(initialCustomersSnap.customerPageSize) : 25
  );
  const [firestoreTotalCustomers, setFirestoreTotalCustomers] = useState<number | null>(null);
  const [remoteSearchMatches, setRemoteSearchMatches] = useState<CustomerRecord[]>([]);

  // Action Modals
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [resetTarget, setResetTarget] = useState<CustomerRecord | null>(null);
  const [blockingTarget, setBlockingTarget] = useState<CustomerRecord | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<{
    record: CustomerRecord;
    ordersCount: number;
    totalSpent: number;
  } | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);

  useHistoryModal(Boolean(editingCustomer), () => setEditingCustomer(null), 'customers-edit-modal');
  useHistoryModal(Boolean(resetTarget), () => setResetTarget(null), 'customers-reset-pw-modal');
  useHistoryModal(Boolean(blockingTarget), () => setBlockingTarget(null), 'customers-block-modal');
  useHistoryModal(Boolean(deletingTarget), () => setDeletingTarget(null), 'customers-delete-modal');
  useHistoryModal(csvModalOpen, () => setCsvModalOpen(false), 'customers-csv-export-modal');

  useEffect(() => {
    const customersState = {
      chipFilter,
      specialFilter,
      tagFilter,
      areaFilter,
      dateRange,
      customStartDate,
      customEndDate,
      sortBy,
      excludeTest,
      searchQuery,
      subscriberSearch,
      customerPage,
      customerPageSize,
    };
    saveNavViewSnapshot(getCurrentNavId(), { customersState });
    saveRouteStateFallback('admin:customers', customersState);
  }, [
    chipFilter,
    specialFilter,
    tagFilter,
    areaFilter,
    dateRange,
    customStartDate,
    customEndDate,
    sortBy,
    excludeTest,
    searchQuery,
    subscriberSearch,
    customerPage,
    customerPageSize,
  ]);

  const effectiveCacheScope =
    cacheScope ||
    adminDataCache.makeScope(
      currentStaff?.id || currentStaff?.email || 'staff',
      currentRole
    );

  // Subscribe to newsletter subscribers
  useEffect(() => {
    const unsub = subscribeToNewsletterSubscribers((list) => {
      setSubscribers(list);
    });
    return () => {
      if (unsub) unsub();
    };
  }, []);

  // Collection total check
  useEffect(() => {
    let active = true;
    getCollectionTotalCount(
      getEnvCollectionName('customers'),
      'customers',
      effectiveCacheScope,
      60_000
    )
      .then((count) => {
        if (active && count !== null) setFirestoreTotalCustomers(count);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [effectiveCacheScope, customers.length]);

  // Reset pagination whenever filters/sort change (skipping initial mount so Back navigation preserves page)
  const didMountCustomersFiltersRef = useRef(false);
  useEffect(() => {
    if (!didMountCustomersFiltersRef.current) {
      didMountCustomersFiltersRef.current = true;
      return;
    }
    setCustomerPage(1);
  }, [
    chipFilter,
    specialFilter,
    tagFilter,
    areaFilter,
    dateRange,
    customStartDate,
    customEndDate,
    sortBy,
    excludeTest,
    searchQuery,
    customerPageSize,
  ]);

  // Remote Firestore search helper for large catalogs
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || chipFilter === 'subscribers' || q.length < 4) {
      setRemoteSearchMatches([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchCustomersInFirestore(effectiveCacheScope, q)
        .then((matches) => {
          if (!cancelled) {
            setRemoteSearchMatches(
              matches.filter((c) => Boolean(c && c.id && !c.id.startsWith('staff-cust-')))
            );
          }
        })
        .catch(() => {});
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, chipFilter, effectiveCacheScope]);

  // Combine real CustomerRecords + remote search matches
  const mergedRealCustomers = useMemo(() => {
    const byId = new Map<string, CustomerRecord>();
    customers.forEach((c) => {
      if (c && c.id && !c.id.startsWith('staff-cust-')) {
        byId.set(c.id, c);
      }
    });
    remoteSearchMatches.forEach((c) => {
      if (c && c.id && !c.id.startsWith('staff-cust-') && !byId.has(c.id)) {
        byId.set(c.id, c);
      }
    });
    return Array.from(byId.values());
  }, [customers, remoteSearchMatches]);

  // Phone-based unified customer identities
  const allIdentities = useMemo(
    () => resolveCustomerIdentities(mergedRealCustomers, orders),
    [mergedRealCustomers, orders]
  );

  // H5: Duplicate normalized phone set across CustomerRecords
  const duplicatePhoneSet = useMemo(
    () => buildDuplicatePhoneSet(mergedRealCustomers),
    [mergedRealCustomers]
  );

  // Fix 4: Flag test identities & compute excluded count
  const { testKeySet, testExcludedCount } = useMemo(() => {
    const set = new Set<string>();
    for (const idn of allIdentities) {
      if (isTestCustomerIdentity(idn)) {
        set.add(idn.identityKey);
      }
    }
    return {
      testKeySet: set,
      testExcludedCount: excludeTest ? set.size : 0,
    };
  }, [allIdentities, excludeTest]);

  // Step 1 Scope: apply Test Toggle + Date Range + Area + Tag + Special filter
  // Note: Chip counts reflect everything above chipFilter so users can switch cleanly across chips!
  const testScopedIdentities = useMemo(() => {
    if (!excludeTest) return allIdentities;
    return allIdentities
      .filter((idn) => !testKeySet.has(idn.identityKey))
      .map((idn) => {
        const nonTestOrders = idn.orders.filter((o) => !isUnifiedTestOrder(o));
        if (nonTestOrders.length === idn.orders.length) return idn;
        return { ...idn, orders: nonTestOrders };
      });
  }, [allIdentities, excludeTest, testKeySet]);

  const dateScopedIdentities = useMemo(
    () =>
      testScopedIdentities.filter((idn) =>
        matchesIdentityDateRange(idn, dateRange, customStartDate, customEndDate)
      ),
    [testScopedIdentities, dateRange, customStartDate, customEndDate]
  );

  // H8: Extract real districts/areas from stored records & order addresses
  const availableAreas = useMemo(() => {
    const areaSet = new Set<string>();
    for (const idn of dateScopedIdentities) {
      if (idn.primaryDistrict?.trim()) {
        areaSet.add(idn.primaryDistrict.trim());
      }
    }
    return Array.from(areaSet).sort((a, b) => a.localeCompare(b));
  }, [dateScopedIdentities]);

  useEffect(() => {
    if (areaFilter !== 'all' && !availableAreas.includes(areaFilter)) {
      setAreaFilter('all');
    }
  }, [areaFilter, availableAreas]);

  // Apply secondary filters (specialFilter + tagFilter + areaFilter + searchQuery) before chip counts
  const subFilteredIdentities = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const normPhoneQ = q ? normalizeCustomerPhone(q) : '';

    return dateScopedIdentities.filter((idn) => {
      if (areaFilter !== 'all' && idn.primaryDistrict?.trim() !== areaFilter) {
        return false;
      }

      if (tagFilter !== 'all' && getIdentityManualTag(idn) !== tagFilter) {
        return false;
      }

      if (specialFilter === 'ordered' && getIdentityOrdersCount(idn) <= 0) {
        return false;
      } else if (specialFilter === 'wishlist' && getIdentityWishlistCount(idn) <= 0) {
        return false;
      } else if (specialFilter === 'dormant_60' && !isIdentityDormant(idn, 60)) {
        return false;
      } else if (specialFilter === 'dormant_90' && !isIdentityDormant(idn, 90)) {
        return false;
      } else if (specialFilter === 'blocked' && !idn.isBlocked) {
        return false;
      }

      if (q) {
        const matchesName =
          idn.displayName.toLowerCase().includes(q) ||
          idn.namesUsed.some((n) => n.toLowerCase().includes(q));
        const matchesPhone = idn.allPhones.some(
          (p) => p.includes(q) || (normPhoneQ && p.includes(normPhoneQ))
        );
        const matchesEmail = idn.allEmails.some((e) =>
          e.toLowerCase().includes(q)
        );
        if (!matchesName && !matchesPhone && !matchesEmail) return false;
      }

      return true;
    });
  }, [dateScopedIdentities, areaFilter, tagFilter, specialFilter, searchQuery]);

  // Live Chip Counts (S5: include EVERY guest customer, even with 0 counted orders)
  const chipCounts = useMemo(() => {
    let registered = 0;
    let guest = 0;
    for (const idn of subFilteredIdentities) {
      if (idn.isAccount) registered += 1;
      else guest += 1;
    }
    return {
      all: subFilteredIdentities.length,
      registered,
      guest,
      subscribers: subscribers.length,
    };
  }, [subFilteredIdentities, subscribers.length]);

  // Final filtered & sorted customer list (scoped for Table, KPIs & Charts!)
  const filteredIdentities = useMemo(() => {
    const chipMatched = subFilteredIdentities.filter((idn) => {
      if (chipFilter === 'registered') return idn.isAccount;
      if (chipFilter === 'guest') return !idn.isAccount;
      return true;
    });
    return sortIdentities(chipMatched, sortBy);
  }, [subFilteredIdentities, chipFilter, sortBy]);

  // Scoped metrics used by KPIs & Charts when not in Subscribers tab
  const analyticsScopeIdentities = useMemo(() => {
    if (chipFilter === 'subscribers') return subFilteredIdentities;
    return filteredIdentities;
  }, [chipFilter, subFilteredIdentities, filteredIdentities]);

  const scopeMetrics = useMemo(() => {
    let totalCount = analyticsScopeIdentities.length;
    let registeredCount = 0;
    let orderedCount = 0;
    let registeredNoOrderCount = 0;
    let totalSpendSum = 0;
    let repeatBuyerCount = 0;
    let singleOrderBuyerCount = 0;

    for (const idn of analyticsScopeIdentities) {
      const ordCnt = getIdentityOrdersCount(idn);
      const spend = getIdentityNetSpend(idn);
      if (idn.isAccount) registeredCount += 1;
      if (ordCnt > 0) {
        orderedCount += 1;
        totalSpendSum += spend;
        if (ordCnt >= 2) repeatBuyerCount += 1;
        else singleOrderBuyerCount += 1;
      } else if (idn.isAccount) {
        registeredNoOrderCount += 1;
      }
    }

    const avgSpend = orderedCount > 0 ? totalSpendSum / orderedCount : 0;

    return {
      totalCount,
      registeredCount,
      orderedCount,
      registeredNoOrderCount,
      totalSpendSum,
      avgSpend,
      repeatBuyerCount,
      singleOrderBuyerCount,
    };
  }, [analyticsScopeIdentities]);

  // Fix 2 Reconciliation count
  const unlinkedOrdersCount = useMemo(
    () => computeUnlinkedOrdersCount(mergedRealCustomers, orders, excludeTest),
    [mergedRealCustomers, orders, excludeTest]
  );

  // Charts Data (C1, C2, C3)
  // Count each PERSON once in their strongest group (Ordered > Registered No Order > Subscriber Only)
  const segmentSlices: CustomerSegmentSlice[] = useMemo(() => {
    const knownCustomerEmails = new Set<string>();
    for (const idn of analyticsScopeIdentities) {
      if (idn.email) {
        const em = idn.email.trim().toLowerCase();
        if (em) knownCustomerEmails.add(em);
      }
      for (const emRaw of idn.allEmails || []) {
        const em = String(emRaw || '').trim().toLowerCase();
        if (em) knownCustomerEmails.add(em);
      }
    }

    const uniqueSubscriberOnlyEmails = new Set<string>();
    let subscriberOnlyNoEmailCount = 0;
    for (const sub of subscribers || []) {
      const em = String(sub?.email || '').trim().toLowerCase();
      if (!em) {
        subscriberOnlyNoEmailCount += 1;
        continue;
      }
      if (!knownCustomerEmails.has(em)) {
        uniqueSubscriberOnlyEmails.add(em);
      }
    }
    const subscriberOnlyCount = uniqueSubscriberOnlyEmails.size + subscriberOnlyNoEmailCount;

    const slices: CustomerSegmentSlice[] = [
      {
        id: 'ordered',
        label: isBn ? 'অর্ডার করেছেন' : 'Ordered Customers',
        value: scopeMetrics.orderedCount,
        color: '#0F766E',
      },
      {
        id: 'registered_only',
        label: isBn ? 'শুধু নিবন্ধিত' : 'Registered (No Order)',
        value: scopeMetrics.registeredNoOrderCount,
        color: '#64748B',
      },
      {
        id: 'subscribers',
        label: isBn ? 'শুধু সাবস্ক্রাইবার' : 'Subscribers Only',
        value: subscriberOnlyCount,
        color: '#14B8A6',
      },
    ];
    return slices;
  }, [analyticsScopeIdentities, scopeMetrics, subscribers, isBn]);

  const topSpenders = useMemo(() => {
    return analyticsScopeIdentities
      .map((idn) => ({
        id: idn.identityKey,
        label: idn.displayName || maskCustomerPhone(idn.primaryPhone),
        value: getIdentityNetSpend(idn),
        ordersCount: getIdentityOrdersCount(idn),
      }))
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);
  }, [analyticsScopeIdentities]);

  const registrationTrend = useMemo(
    () => buildRegistrationTrend(analyticsScopeIdentities, isBn),
    [analyticsScopeIdentities, isBn]
  );

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredIdentities.length / customerPageSize));
  const safePage = Math.min(customerPage, totalPages);
  const paginatedIdentities = useMemo(() => {
    const start = (safePage - 1) * customerPageSize;
    return filteredIdentities.slice(start, start + customerPageSize);
  }, [filteredIdentities, safePage, customerPageSize]);

  // Handlers
  const handleSelectChartSegment = (sliceId: CustomerSegmentSlice['id']) => {
    if (sliceId === 'subscribers') {
      setChipFilter('subscribers');
      return;
    }
    if (sliceId === 'ordered') {
      setChipFilter('all');
      setSpecialFilter((prev) => (prev === 'ordered' ? 'all' : 'ordered'));
      return;
    }
    if (sliceId === 'registered_only') {
      setChipFilter('registered');
      setSpecialFilter('all');
    }
  };

  const handleExportByScope = (scope: CsvExportScope) => {
    let targetList = filteredIdentities;
    if (scope === 'all') {
      targetList = sortIdentities(testScopedIdentities, sortBy);
    } else if (scope === 'registered') {
      targetList = sortIdentities(
        testScopedIdentities.filter((idn) => idn.isAccount),
        sortBy
      );
    }
    exportCustomersCsvFile({
      scope,
      identities: targetList,
      subscribers,
      isBn,
    });
  };

  const handleDeleteSub = async (subId: string) => {
    await deleteNewsletterSubscriber(subId);
    setSubscribers((prev) => prev.filter((s) => s.id !== subId));
  };

  const specialFiltersList: Array<{
    id: CustomerSpecialFilter;
    bn: string;
    en: string;
  }> = [
    { id: 'all', bn: 'সব ধরন', en: 'All' },
    { id: 'ordered', bn: 'অর্ডার করেছেন', en: 'Ordered' },
    { id: 'wishlist', bn: 'উইশলিস্ট', en: 'Wishlist' },
    { id: 'dormant_60', bn: 'ঘুমন্ত (৬০ দিনে অর্ডার নেই)', en: 'Dormant 60d' },
    { id: 'dormant_90', bn: 'ঘুমন্ত (৯০ দিনে অর্ডার নেই)', en: 'Dormant 90d' },
    { id: 'blocked', bn: 'ব্লক করা', en: 'Blocked' },
  ];

  // Single source of truth: total = shown + excluded ALWAYS derived from allIdentities
  const totalIdentitiesCount = allIdentities.length;

  return (
    <div className="bg-[#FFF9EC] -m-3 sm:-m-6 p-3 sm:p-6 min-h-full space-y-5">
      {/* Uniform White + Deep Teal KPI Cards (Zero Subtitles, Zero Panel Concept) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            id: 'total',
            label: isBn ? 'মোট কাস্টমার' : 'Total Customers',
            value: formatCustNum(scopeMetrics.totalCount, isBn),
            icon: Users,
            active: chipFilter === 'all' && specialFilter === 'all',
            onClick: () => {
              setChipFilter('all');
              setSpecialFilter('all');
            },
          },
          {
            id: 'registered',
            label: isBn ? 'রেজিস্টার্ড' : 'Registered',
            value: formatCustNum(scopeMetrics.registeredCount, isBn),
            icon: UserCheck,
            active: chipFilter === 'registered',
            onClick: () => {
              setChipFilter('registered');
              setSpecialFilter('all');
            },
          },
          {
            id: 'ordered',
            label: isBn ? 'অর্ডার করেছেন' : 'Ordered',
            value: formatCustNum(scopeMetrics.orderedCount, isBn),
            icon: ShoppingBag,
            active: specialFilter === 'ordered' && chipFilter !== 'subscribers',
            onClick: () => {
              setChipFilter('all');
              setSpecialFilter((p) => (p === 'ordered' ? 'all' : 'ordered'));
            },
          },
          {
            id: 'spent',
            label: isBn ? 'মোট ক্রয়মূল্য (রেকর্ড)' : 'Total Spend (Records)',
            value: formatCustTaka(scopeMetrics.totalSpendSum, isBn),
            icon: Coins,
            active: false,
            onClick: () => {
              setChipFilter('all');
              setSortBy('spent_desc');
            },
          },
          {
            id: 'avg',
            label: isBn ? 'গড় ক্রয় (রেকর্ড)' : 'Avg Spend (Records)',
            value: formatCustTaka(scopeMetrics.avgSpend, isBn),
            icon: Tag,
            active: false,
            onClick: undefined,
          },
          {
            id: 'subscribers',
            label: isBn ? 'সাবস্ক্রাইবার' : 'Subscribers',
            value: formatCustNum(subscribers.length, isBn),
            icon: Mail,
            active: chipFilter === 'subscribers',
            onClick: () => setChipFilter('subscribers'),
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.id}
              type="button"
              onClick={kpi.onClick}
              disabled={!kpi.onClick}
              className={`bg-white rounded-2xl border p-3.5 sm:p-4 text-left transition-all min-w-0 ${
                kpi.active
                  ? 'border-[#0F766E] ring-2 ring-[#0F766E]/20'
                  : 'border-slate-200 hover:border-slate-300'
              } ${kpi.onClick ? 'cursor-pointer' : 'cursor-default'}`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[11px] font-bold text-slate-600 truncate">
                  {kpi.label}
                </span>
                <div className="w-8 h-8 rounded-xl bg-teal-50 text-[#0F766E] flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="text-lg sm:text-xl font-black text-slate-900 tabular-nums truncate">
                {kpi.value}
              </div>
            </button>
          );
        })}
      </div>

      {/* Fix 2 Reconciliation Line + Fix 4 Test Data Toggle + Fix 8 Date Range Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Reconciliation Line (Fix 2) */}
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-[#B45309] tabular-nums">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isBn
                ? `অর্ডারের সাথে যুক্ত নয় এমন অর্ডার: ${formatCustNum(unlinkedOrdersCount, true)}টি`
                : `Orders without linked customer record: ${unlinkedOrdersCount}`}
            </span>
          </span>

          {/* Test Data Toggle (Fix 4) */}
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={excludeTest}
              onChange={(e) => setExcludeTest(e.target.checked)}
              className="accent-[#0F766E] w-3.5 h-3.5 rounded cursor-pointer"
            />
            <span>{isBn ? 'টেস্ট বাদ দিন' : 'Exclude Test'}</span>
            {testKeySet.size > 0 && (
              <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-[#B45309] text-[10.5px] tabular-nums">
                {excludeTest
                  ? isBn
                    ? `বাদ: ${formatCustNum(testExcludedCount, true)} / মোট ${formatCustNum(totalIdentitiesCount, true)}`
                    : `Excluded: ${testExcludedCount} / ${totalIdentitiesCount}`
                  : isBn
                  ? `টেস্ট: ${formatCustNum(testKeySet.size, true)} / মোট ${formatCustNum(totalIdentitiesCount, true)}`
                  : `Test: ${testKeySet.size} / ${totalIdentitiesCount}`}
              </span>
            )}
          </label>
        </div>

        {/* Date Range Presets (Fix 8) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-[#0F766E] shrink-0 mr-0.5" />
          {CUSTOMER_DATE_PRESETS.map((preset) => {
            const active = dateRange === preset.value;
            return (
              <button
                key={preset.value}
                type="button"
                onClick={() => setDateRange(preset.value)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {isBn ? preset.bn : preset.en}
              </button>
            );
          })}

          {dateRange === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 ml-1">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                aria-label={isBn ? 'শুরুর তারিখ' : 'Start Date'}
                className="px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-800"
              />
              <span className="text-xs text-slate-400">–</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                aria-label={isBn ? 'শেষ তারিখ' : 'End Date'}
                className="px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-800"
              />
            </div>
          )}
        </div>
      </div>

      {/* C1, C2, C3 Charts (Scoped by Active Filters) */}
      {chipFilter !== 'subscribers' && (
        <CustomerTabCharts
          isBn={isBn}
          segmentSlices={segmentSlices}
          topSpenders={topSpenders}
          registrationTrend={registrationTrend}
          repeatBuyerCount={scopeMetrics.repeatBuyerCount}
          singleOrderBuyerCount={scopeMetrics.singleOrderBuyerCount}
          onSelectSegmentSlice={handleSelectChartSegment}
          onSelectCustomer={onOpenCustomerPerformance}
        />
      )}

      {/* Primary Chips + Search + Export Bar (S5 + S6 + Fix 7) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 space-y-3">
        {/* Top Row: Smart Chips (clean wrapping on phone) + Primary CSV Export + Mobile Overflow */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 max-w-full">
            {(
              [
                {
                  id: 'all',
                  label: isBn ? 'সবাই' : 'All',
                  count: chipCounts.all,
                  icon: Users,
                },
                {
                  id: 'registered',
                  label: isBn ? 'রেজিস্টার্ড' : 'Registered',
                  count: chipCounts.registered,
                  icon: UserCheck,
                },
                {
                  id: 'guest',
                  label: isBn ? 'গেস্ট' : 'Guest',
                  count: chipCounts.guest,
                  icon: ShoppingBag,
                },
                {
                  id: 'subscribers',
                  label: isBn ? 'সাবস্ক্রাইবার' : 'Subscribers',
                  count: chipCounts.subscribers,
                  icon: Mail,
                },
              ] as const
            ).map((chip) => {
              const Icon = chip.icon;
              const active = chipFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setChipFilter(chip.id)}
                  className={`px-3 py-2 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{chip.label}</span>
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10.5px] tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-slate-700'
                    }`}
                  >
                    {formatCustNum(chip.count, isBn)}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCsvModalOpen(true)}
              className="flex-1 md:flex-initial min-h-[40px] md:min-h-[36px] px-4 py-2 rounded-xl md:rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isBn ? 'CSV এক্সপোর্ট' : 'CSV Export'}</span>
            </button>

            <MobileActionOverflowMenu
              testId="customers-mobile-overflow"
              ariaLabel={isBn ? 'গ্রাহক তালিকার আরও অ্যাকশন' : 'More customer actions'}
              sheetTitle={isBn ? 'গ্রাহক অ্যাকশন' : 'Customer Actions'}
              items={[
                {
                  id: 'toggle-exclude-test',
                  label: isBn ? 'টেস্ট কাস্টমার বাদ দিন' : 'Exclude Test Customers',
                  icon: <ShieldCheck className="w-4 h-4 text-[#0F766E]" />,
                  active: excludeTest,
                  onClick: () => setExcludeTest((prev) => !prev),
                },
                {
                  id: 'reset-customer-filters',
                  label: isBn ? 'সব ফিল্টার রিসেট করুন' : 'Reset All Filters',
                  icon: <Users className="w-4 h-4 text-slate-600" />,
                  onClick: () => {
                    setChipFilter('all');
                    setSpecialFilter('all');
                    setTagFilter('all');
                    setAreaFilter('all');
                    setSearchQuery('');
                    setDateRange('all');
                  },
                },
              ]}
            />
          </div>
        </div>

        {/* Customer-specific Controls (Search, Special Filters, Tag, Area, Sort) */}
        {chipFilter !== 'subscribers' && (
          <div className="space-y-3 pt-1 border-t border-slate-100">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              {/* Fix 7 Search */}
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isBn
                      ? 'নাম, মোবাইল বা ইমেইল দিয়ে খুঁজুন'
                      : 'Search by name, mobile or email'
                  }
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]"
                />
              </div>

              {/* H6 Tag Filter */}
              <div className="md:col-span-2">
                <div className="relative">
                  <Tag className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#0F766E] pointer-events-none" />
                  <select
                    value={tagFilter}
                    onChange={(e) =>
                      setTagFilter(e.target.value as CustomerTagFilter)
                    }
                    aria-label={isBn ? 'ট্যাগ ফিল্টার' : 'Filter by tag'}
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="all">{isBn ? 'সব ট্যাগ' : 'All Tags'}</option>
                    {CUSTOMER_MANUAL_TAGS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {isBn ? t.bn : t.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* H8 District / Area Filter (only shown if stored areas exist) */}
              {availableAreas.length > 0 && (
                <div className="md:col-span-2">
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#0F766E] pointer-events-none" />
                    <select
                      value={areaFilter}
                      onChange={(e) => setAreaFilter(e.target.value)}
                      aria-label={isBn ? 'জেলা ফিল্টার' : 'Filter by district'}
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <option value="all">
                        {isBn ? 'সব জেলা/এলাকা' : 'All Areas'}
                      </option>
                      {availableAreas.map((area) => (
                        <option key={area} value={area}>
                          {area}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {/* Fix 8 Sorting */}
              <div
                className={
                  availableAreas.length > 0 ? 'md:col-span-3' : 'md:col-span-5'
                }
              >
                <div className="relative">
                  <ArrowUpDown className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#0F766E] pointer-events-none" />
                  <select
                    value={sortBy}
                    onChange={(e) =>
                      setSortBy(e.target.value as CustomerSortBy)
                    }
                    aria-label={isBn ? 'সাজানোর ধরন' : 'Sort customers'}
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                  >
                    {CUSTOMER_SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {isBn ? opt.bn : opt.en}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* H4 Dormant + H7 Blocked + Ordered/Wishlist Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {specialFiltersList.map((sf) => {
                const active = specialFilter === sf.id;
                return (
                  <button
                    key={sf.id}
                    type="button"
                    onClick={() => setSpecialFilter(sf.id)}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {isBn ? sf.bn : sf.en}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Conditional Content: Subscribers View OR Customers Table & Mobile Cards */}
      {chipFilter === 'subscribers' ? (
        <SubscriberSection
          subscribers={subscribers}
          searchQuery={subscriberSearch}
          onSearchChange={setSubscriberSearch}
          onDeleteSubscriber={handleDeleteSub}
          isBn={isBn}
          currentStaff={currentStaff}
          storeEmail={storeEmail}
        />
      ) : (
        <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
          {/* Desktop Table (No Password Column, Masked Phones, Last Order H3, Bangla Labels) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-600 font-bold text-[11px]">
                  <th className="py-3.5 px-4">{isBn ? 'কাস্টমার' : 'Customer'}</th>
                  <th className="py-3.5 px-4">{isBn ? 'যোগাযোগ' : 'Contact'}</th>
                  <th className="py-3.5 px-4">{isBn ? 'ধরন ও ট্যাগ' : 'Type & Tag'}</th>
                  <th className="py-3.5 px-4 text-center">{isBn ? 'উইশলিস্ট' : 'Wishlist'}</th>
                  <th className="py-3.5 px-4 text-center">{isBn ? 'অর্ডার' : 'Orders'}</th>
                  <th className="py-3.5 px-4 text-right">{isBn ? 'মোট ক্রয়মূল্য' : 'Total Spent'}</th>
                  <th className="py-3.5 px-4">{isBn ? 'শেষ অর্ডার' : 'Last Order'}</th>
                  <th className="py-3.5 px-4 text-center">{isBn ? 'অবস্থা' : 'Status'}</th>
                  <th className="py-3.5 px-4 text-right">{isBn ? 'অ্যাকশন' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedIdentities.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-14 text-center text-slate-400">
                      <Users className="w-10 h-10 mx-auto mb-2 opacity-30 text-[#0F766E]" />
                      <p className="font-bold text-slate-700 text-sm">
                        {isBn ? 'কোনো কাস্টমার পাওয়া যায়নি' : 'No customers found'}
                      </p>
                    </td>
                  </tr>
                ) : (
                  paginatedIdentities.map((idn) => {
                    const c = idn.primaryAccount;
                    const ordersCount = getIdentityOrdersCount(idn);
                    const excludedOrdersCount = getIdentityExcludedOrdersCount(idn);
                    const totalSpent = getIdentityNetSpend(idn);
                    const wishlistCount = getIdentityWishlistCount(idn);
                    const lastOrderIso = getIdentityLastOrderIso(idn);
                    const regIso = getIdentityRegisteredDateIso(idn);
                    const isTest = testKeySet.has(idn.identityKey);
                    const isDupePhone = isIdentityDuplicatePhone(idn, duplicatePhoneSet);
                    const manualTag = getIdentityManualTag(idn);
                    const tagMeta = CUSTOMER_MANUAL_TAGS.find((t) => t.value === manualTag);
                    const completeContact = isIdentityCompleteContact(idn);
                    const emailDisplay = formatCustomerEmailDisplay(idn.email, isBn);
                    const waHref = getWhatsAppLink(idn.primaryPhone);
                    const telHref = getCallLink(idn.primaryPhone);
                    const initial = (idn.displayName || '?').charAt(0).toUpperCase();
                    const aliasList = idn.namesUsed.slice(1);

                    return (
                      <tr
                        key={idn.identityKey}
                        onClick={() => onOpenCustomerPerformance(idn.identityKey)}
                        className="hover:bg-[#FFF9EC]/70 transition-colors cursor-pointer"
                      >
                        {/* Customer Name & Guest/Registered Pill + Previous Name Aliases */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-teal-50 text-[#0F766E] border border-teal-200 font-bold flex items-center justify-center text-xs shrink-0">
                              {initial}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 hover:text-[#0F766E] flex items-center gap-1.5 flex-wrap">
                                <span className="truncate max-w-[180px]">{idn.displayName}</span>
                                {idn.isAccount ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#0F766E] text-white shrink-0">
                                    {isBn ? 'রেজিস্টার্ড' : 'Registered'}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F2A007] text-[#1E293B] shrink-0">
                                    {isBn ? 'গেস্ট' : 'Guest'}
                                  </span>
                                )}
                              </div>
                              {aliasList.length > 0 && (
                                <p
                                  title={`${isBn ? 'আগের নাম:' : 'Previous names:'} ${aliasList.join(', ')}`}
                                  className="text-[12px] text-[#6B7280] leading-snug mt-0.5 break-words max-w-[240px]"
                                >
                                  {isBn ? 'আগের নাম:' : 'Previous names:'} {aliasList.join(', ')}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Contact Info (Fix 3 Masked Mobile + Unified Email Placeholder + Completeness) */}
                        <td className="py-3.5 px-4">
                          <div className="space-y-0.5">
                            <p className="font-mono font-semibold text-slate-800 flex items-center gap-1">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{maskCustomerPhone(idn.primaryPhone)}</span>
                            </p>
                            {idn.alternatePhones.length > 0 && (
                              <p className="text-[10.5px] font-mono text-slate-500">
                                +{formatCustNum(idn.alternatePhones.length, isBn)}:{' '}
                                {maskCustomerPhone(idn.alternatePhones[0])}
                              </p>
                            )}
                            <p
                              className={`text-[11px] flex items-center gap-1 truncate max-w-[190px] ${
                                emailDisplay.isPlaceholder
                                  ? 'text-slate-400 italic'
                                  : 'text-slate-600'
                              }`}
                            >
                              <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{emailDisplay.text}</span>
                            </p>
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                completeContact
                                  ? 'bg-teal-50 text-[#0F766E]'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {isBn
                                ? completeContact
                                  ? 'যোগাযোগ: সম্পূর্ণ'
                                  : 'যোগাযোগ: অসম্পূর্ণ'
                                : completeContact
                                ? 'Contact: Complete'
                                : 'Contact: Incomplete'}
                            </span>
                          </div>
                        </td>

                        {/* Registration Date + Test/Duplicate/Manual Tag */}
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-1">
                            {tagMeta && (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${tagMeta.badgeClass}`}
                              >
                                {isBn ? tagMeta.bn : tagMeta.en}
                              </span>
                            )}

                            {isTest && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-bold bg-amber-50 text-[#B45309] border border-amber-200">
                                {isBn ? 'টেস্ট' : 'Test'}
                              </span>
                            )}

                            {isDupePhone && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-[#B45309] border border-amber-200">
                                {isBn ? 'সম্ভাব্য ডুপ্লিকেট' : 'Possible Duplicate'}
                              </span>
                            )}

                            {!tagMeta && !isTest && !isDupePhone && !(idn.isAccount && regIso) && (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </div>

                          {idn.isAccount && regIso && (
                            <p className="text-[10.5px] text-slate-500 mt-1 tabular-nums">
                              {isBn ? 'নিবন্ধন:' : 'Reg:'} {formatCustDate(regIso, isBn)}
                            </p>
                          )}
                        </td>

                        {/* Wishlist (Fix 6: always numeric, 0/০ when none) */}
                        <td className="py-3.5 px-4 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold tabular-nums ${
                              wishlistCount > 0
                                ? 'bg-teal-50 text-[#0F766E] border border-teal-200'
                                : 'text-slate-600'
                            }`}
                          >
                            {wishlistCount > 0 && (
                              <Heart className="w-3 h-3 text-[#0F766E] fill-[#0F766E]" />
                            )}
                            <span>{formatCustNum(wishlistCount, isBn)}</span>
                          </span>
                        </td>

                        {/* Orders Count (same valid order set as Total Spent) */}
                        <td className="py-3.5 px-4 text-center font-bold text-slate-900 tabular-nums">
                          <div>{formatCustNum(ordersCount, isBn)}</div>
                          {excludedOrdersCount > 0 && (
                            <div className="text-[10px] font-normal text-slate-400 whitespace-nowrap">
                              {isBn
                                ? `(+${formatCustNum(excludedOrdersCount, true)} বাতিল/ফেরত)`
                                : `(+${excludedOrdersCount} cancel/ret)`}
                            </div>
                          )}
                        </td>

                        {/* Total Spent (exact same order set as Orders Count) */}
                        <td className="py-3.5 px-4 text-right font-bold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatCustTaka(totalSpent, isBn)}
                        </td>

                        {/* H3: Last Order Date */}
                        <td className="py-3.5 px-4 text-slate-600 text-[11px] whitespace-nowrap tabular-nums">
                          {lastOrderIso ? formatCustDate(lastOrderIso, isBn) : '—'}
                        </td>

                        {/* Status (H7) */}
                        <td className="py-3.5 px-4 text-center">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                              idn.isBlocked
                                ? 'bg-red-50 text-[#B91C1C] border border-red-200'
                                : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                            }`}
                          >
                            {idn.isBlocked
                              ? isBn
                                ? 'ব্লক করা'
                                : 'Blocked'
                              : isBn
                              ? 'সক্রিয়'
                              : 'Active'}
                          </span>
                        </td>

                        {/* Actions (H2 Quick Contact + Account Controls) */}
                        <td
                          className="py-3.5 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-1">
                            {waHref && (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                aria-label="WhatsApp"
                                className="p-1.5 rounded-lg bg-emerald-50 text-[#15803D] hover:bg-emerald-100 transition-colors"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </a>
                            )}
                            {telHref && (
                              <a
                                href={telHref}
                                aria-label={isBn ? 'কল করুন' : 'Call'}
                                className="p-1.5 rounded-lg bg-teal-50 text-[#0F766E] hover:bg-teal-100 transition-colors"
                              >
                                <PhoneCall className="w-3.5 h-3.5" />
                              </a>
                            )}
                            {c && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setEditingCustomer(c)}
                                  aria-label={isBn ? 'সম্পাদনা' : 'Edit'}
                                  className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setResetTarget(c)}
                                  aria-label={isBn ? 'পাসওয়ার্ড রিসেট' : 'Reset Password'}
                                  className="p-1.5 rounded-lg text-[#B45309] hover:bg-amber-50 transition-colors cursor-pointer"
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (c.isBlocked) {
                                      onToggleCustomerStatus(c.id);
                                    } else {
                                      setBlockingTarget(c);
                                    }
                                  }}
                                  aria-label={
                                    c.isBlocked
                                      ? isBn
                                        ? 'আনব্লক'
                                        : 'Unblock'
                                      : isBn
                                      ? 'ব্লক'
                                      : 'Block'
                                  }
                                  className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                                    c.isBlocked
                                      ? 'text-[#15803D] hover:bg-emerald-50'
                                      : 'text-[#B91C1C] hover:bg-red-50'
                                  }`}
                                >
                                  {c.isBlocked ? (
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                  ) : (
                                    <ShieldAlert className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeletingTarget({
                                      record: c,
                                      ordersCount,
                                      totalSpent,
                                    })
                                  }
                                  aria-label={isBn ? 'মুছুন' : 'Delete'}
                                  className="p-1.5 rounded-lg text-[#B91C1C] hover:bg-red-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards (360px zero horizontal overflow, clean responsive cards) */}
          <div className="md:hidden divide-y divide-slate-100">
            {paginatedIdentities.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                <Users className="w-8 h-8 mx-auto mb-2 opacity-30 text-[#0F766E]" />
                <p className="font-bold text-slate-700">
                  {isBn ? 'কোনো কাস্টমার পাওয়া যায়নি' : 'No customers found'}
                </p>
              </div>
            ) : (
              paginatedIdentities.map((idn) => {
                const c = idn.primaryAccount;
                const ordersCount = getIdentityOrdersCount(idn);
                const excludedOrdersCount = getIdentityExcludedOrdersCount(idn);
                const totalSpent = getIdentityNetSpend(idn);
                const wishlistCount = getIdentityWishlistCount(idn);
                const lastOrderIso = getIdentityLastOrderIso(idn);
                const regIso = getIdentityRegisteredDateIso(idn);
                const isTest = testKeySet.has(idn.identityKey);
                const isDupePhone = isIdentityDuplicatePhone(idn, duplicatePhoneSet);
                const manualTag = getIdentityManualTag(idn);
                const tagMeta = CUSTOMER_MANUAL_TAGS.find((t) => t.value === manualTag);
                const completeContact = isIdentityCompleteContact(idn);
                const emailDisplay = formatCustomerEmailDisplay(idn.email, isBn);
                const waHref = getWhatsAppLink(idn.primaryPhone);
                const telHref = getCallLink(idn.primaryPhone);
                const initial = (idn.displayName || '?').charAt(0).toUpperCase();
                const aliasList = idn.namesUsed.slice(1);

                return (
                  <div
                    key={idn.identityKey}
                    onClick={() => onOpenCustomerPerformance(idn.identityKey)}
                    className="p-3.5 space-y-2.5 active:bg-[#FFF9EC]/60 transition-colors cursor-pointer"
                  >
                    {/* Header Row */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-teal-50 text-[#0F766E] border border-teal-200 font-bold flex items-center justify-center text-xs shrink-0">
                          {initial}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5 min-w-0">
                            <span className="truncate">{idn.displayName}</span>
                            {idn.isAccount ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#0F766E] text-white shrink-0">
                                {isBn ? 'রেজিস্টার্ড' : 'Registered'}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F2A007] text-[#1E293B] shrink-0">
                                {isBn ? 'গেস্ট' : 'Guest'}
                              </span>
                            )}
                          </div>
                          {aliasList.length > 0 && (
                            <p className="text-[12px] text-[#6B7280] leading-snug mt-0.5 break-words">
                              {isBn ? 'আগের নাম:' : 'Previous names:'} {aliasList.join(', ')}
                            </p>
                          )}
                        </div>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                          idn.isBlocked
                            ? 'bg-red-50 text-[#B91C1C] border border-red-200'
                            : 'bg-emerald-50 text-[#15803D] border border-emerald-200'
                        }`}
                      >
                        {idn.isBlocked
                          ? isBn
                            ? 'ব্লক করা'
                            : 'Blocked'
                          : isBn
                          ? 'সক্রিয়'
                          : 'Active'}
                      </span>
                    </div>

                    {/* Secondary Badges Strip */}
                    {(tagMeta || isTest || isDupePhone || (idn.isAccount && regIso)) && (
                      <div className="flex flex-wrap items-center gap-1">
                        {idn.isAccount && regIso && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-50 text-slate-600 border border-slate-200 tabular-nums">
                            {isBn ? 'নিবন্ধন:' : 'Reg:'} {formatCustDate(regIso, isBn)}
                          </span>
                        )}

                        {tagMeta && (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold border ${tagMeta.badgeClass}`}
                          >
                            {isBn ? tagMeta.bn : tagMeta.en}
                          </span>
                        )}

                        {isTest && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-[#B45309] border border-amber-200">
                            {isBn ? 'টেস্ট' : 'Test'}
                          </span>
                        )}

                        {isDupePhone && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-[#B45309] border border-amber-200">
                            {isBn ? 'সম্ভাব্য ডুপ্লিকেট' : 'Duplicate'}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Masked Contact Box */}
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-800 flex items-center gap-1">
                          <Phone className="w-3 h-3 text-slate-400" />
                          <span>{maskCustomerPhone(idn.primaryPhone)}</span>
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                            completeContact
                              ? 'bg-teal-50 text-[#0F766E]'
                              : 'bg-white text-slate-500 border border-slate-200'
                          }`}
                        >
                          {isBn
                            ? completeContact
                              ? 'যোগাযোগ: সম্পূর্ণ'
                              : 'যোগাযোগ: অসম্পূর্ণ'
                            : completeContact
                            ? 'Complete'
                            : 'Incomplete'}
                        </span>
                      </div>
                      <p
                        className={`text-[11px] flex items-center gap-1 truncate ${
                          emailDisplay.isPlaceholder ? 'text-slate-400 italic' : 'text-slate-600'
                        }`}
                      >
                        <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                        <span className="truncate">{emailDisplay.text}</span>
                      </p>
                    </div>

                    {/* Metrics Grid */}
                    <div className="grid grid-cols-4 gap-2 text-center bg-[#FFF9EC]/70 rounded-xl p-2 border border-[#EAE0C8]/70">
                      <div>
                        <span className="text-[10px] text-slate-500 block">
                          {isBn ? 'অর্ডার' : 'Orders'}
                        </span>
                        <span className="font-bold text-slate-900 text-xs tabular-nums">
                          {formatCustNum(ordersCount, isBn)}
                        </span>
                        {excludedOrdersCount > 0 && (
                          <span className="block text-[9px] text-slate-400">
                            +{formatCustNum(excludedOrdersCount, isBn)}
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">
                          {isBn ? 'ক্রয়' : 'Spent'}
                        </span>
                        <span className="font-bold text-slate-900 text-xs tabular-nums">
                          {formatCustTaka(totalSpent, isBn)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">
                          {isBn ? 'উইশলিস্ট' : 'Wishlist'}
                        </span>
                        <span className="font-bold text-slate-900 text-xs tabular-nums">
                          {formatCustNum(wishlistCount, isBn)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-500 block">
                          {isBn ? 'শেষ অর্ডার' : 'Last'}
                        </span>
                        <span className="font-bold text-slate-800 text-[10.5px] tabular-nums truncate block">
                          {lastOrderIso ? formatCustDate(lastOrderIso, isBn) : '—'}
                        </span>
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div
                      className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-100"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5">
                        {waHref && (
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="WhatsApp"
                            className="p-2 rounded-lg bg-emerald-50 text-[#15803D]"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </a>
                        )}
                        {telHref && (
                          <a
                            href={telHref}
                            aria-label={isBn ? 'কল করুন' : 'Call'}
                            className="p-2 rounded-lg bg-teal-50 text-[#0F766E]"
                          >
                            <PhoneCall className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>

                      {c && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingCustomer(c)}
                            aria-label={isBn ? 'সম্পাদনা' : 'Edit'}
                            className="p-2 rounded-lg text-slate-600 bg-slate-50 cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setResetTarget(c)}
                            aria-label={isBn ? 'পাসওয়ার্ড রিসেট' : 'Reset Password'}
                            className="p-2 rounded-lg text-[#B45309] bg-amber-50 cursor-pointer"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (c.isBlocked) onToggleCustomerStatus(c.id);
                              else setBlockingTarget(c);
                            }}
                            aria-label={c.isBlocked ? 'Unblock' : 'Block'}
                            className={`p-2 rounded-lg cursor-pointer ${
                              c.isBlocked
                                ? 'text-[#15803D] bg-emerald-50'
                                : 'text-[#B91C1C] bg-red-50'
                            }`}
                          >
                            {c.isBlocked ? (
                              <ShieldCheck className="w-3.5 h-3.5" />
                            ) : (
                              <ShieldAlert className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeletingTarget({
                                record: c,
                                ordersCount,
                                totalSpent,
                              })
                            }
                            aria-label={isBn ? 'মুছুন' : 'Delete'}
                            className="p-2 rounded-lg text-[#B91C1C] bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Unified Bangla Pagination Footer */}
          <div className="px-4 py-3 bg-slate-50/90 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="tabular-nums font-medium">
                {isBn
                  ? `মোট ${formatCustNum(filteredIdentities.length, true)} জন কাস্টমারের মধ্যে ${formatCustNum(paginatedIdentities.length, true)} জন`
                  : `Showing ${paginatedIdentities.length} of ${filteredIdentities.length} customers`}
              </span>
              <div className="flex items-center gap-1.5 sm:pl-3 sm:border-l border-slate-200">
                <span>{isBn ? 'প্রতি পৃষ্ঠায়:' : 'Per page:'}</span>
                <select
                  value={customerPageSize}
                  onChange={(e) =>
                    setCustomerPageSize(Number(e.target.value) || 25)
                  }
                  aria-label={isBn ? 'প্রতি পৃষ্ঠায় কাস্টমার' : 'Per page'}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value={25}>{formatCustNum(25, isBn)}</option>
                  <option value={50}>{formatCustNum(50, isBn)}</option>
                  <option value={100}>{formatCustNum(100, isBn)}</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCustomerPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>{isBn ? 'আগে' : 'Prev'}</span>
              </button>
              <span className="px-2.5 py-1 font-bold text-slate-800 bg-white rounded-lg border border-slate-200 tabular-nums">
                {isBn
                  ? `পৃষ্ঠা ${formatCustNum(safePage, true)} / ${formatCustNum(totalPages, true)}`
                  : `Page ${safePage} / ${totalPages}`}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() =>
                  setCustomerPage((p) => Math.min(totalPages, p + 1))
                }
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed font-medium text-xs inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{isBn ? 'পরে' : 'Next'}</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Action Modals */}
      <EditCustomerModal
        customer={editingCustomer}
        isBn={isBn}
        onClose={() => setEditingCustomer(null)}
        onSave={(cid, data) => onEditCustomer?.(cid, data)}
      />

      <SafeResetPasswordModal
        customer={resetTarget}
        isBn={isBn}
        onClose={() => setResetTarget(null)}
        onConfirmReset={(cid, pwd) => onResetCustomerPassword?.(cid, pwd)}
      />

      <BlockCustomerModal
        customer={blockingTarget}
        isBn={isBn}
        onClose={() => setBlockingTarget(null)}
        onConfirm={(cid, reason) => onToggleCustomerStatus(cid, reason)}
      />

      <DeleteCustomerModal
        customer={deletingTarget?.record || null}
        ordersCount={deletingTarget?.ordersCount || 0}
        totalSpent={deletingTarget?.totalSpent || 0}
        isBn={isBn}
        onClose={() => setDeletingTarget(null)}
        onConfirm={(cid) => onDeleteCustomer?.(cid)}
      />

      <CsvExportModal
        isOpen={csvModalOpen}
        isBn={isBn}
        defaultScope={chipFilter === 'subscribers' ? 'subscribers' : 'filtered'}
        counts={{
          filtered:
            chipFilter === 'subscribers'
              ? subscribers.length
              : filteredIdentities.length,
          all: testScopedIdentities.length,
          registered: testScopedIdentities.filter((idn) => idn.isAccount).length,
          subscribers: subscribers.length,
        }}
        onClose={() => setCsvModalOpen(false)}
        onExport={handleExportByScope}
      />
    </div>
  );
};
