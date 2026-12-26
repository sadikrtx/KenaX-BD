import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Lock,
  Plus,
  Trash2,
  PowerOff,
  Sliders,
  MoreVertical,
  Plug,
  X,
  Copy,
  Check,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase.ts';
import type { Order, SiteSettings, UserRole, StaffUser } from '../../types/index.ts';
import {
  getCourierVerificationState,
  isCourierConnectedInHub,
  type CourierHubStatusMap,
} from '../../utils/deliveryZoneHelper.ts';
import {
  CATALOGUE_BY_ID,
  INTEGRATION_CATALOGUE,
  type IntegrationKind,
  type IntegrationPublicState,
  type ManualCourierEntry,
} from '../../lib/integrationCatalogue.ts';
import {
  INTEGRATIONS_UPDATED_EVENT,
  deleteCustomIntegration,
  deleteManualCourier,
  getCachedMetaCapiBadge,
  setCachedMetaCapiBadge,
} from '../../lib/integrationsApiClient.ts';
import {
  runClientIntegrationTest,
  type IntegrationTestOutcome,
} from '../../lib/integrationHealthTester.ts';
import { resolveCanonicalIntegrationsHub } from '../../lib/notificationChannelsResolver.ts';
import { IntegrationSetupModal } from './integrations/IntegrationSetupModal.tsx';
import { CustomCourierModal } from './integrations/CustomCourierModal.tsx';
import { CustomIntegrationWizardModal } from './integrations/CustomIntegrationWizardModal.tsx';
import {
  DisconnectConfirmModal,
  KeyManagementModal,
} from './integrations/IntegrationKeyModals.tsx';
import { IntegrationLogo } from './integrations/IntegrationLogo.tsx';
import { XadikAiCard } from './integrations/XadikAiCard.tsx';
import { useHistoryModal } from '../../utils/navigationHistory.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';

export interface AdminIntegrationSettingsProps {
  settings: SiteSettings;
  orders?: Order[];
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  currentUserRole?: UserRole;
  currentStaff?: StaffUser | null;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string
  ) => void;
  onNavigateToPermissions?: (sectionKey?: string) => void;
  onNavigateToTab?: (tabId: string) => void;
}

interface DisplayGroupDef {
  id: string;
  titleBn: string;
  titleEn: string;
  kinds: IntegrationKind[];
}

const DISPLAY_GROUPS: DisplayGroupDef[] = [
  { id: 'payment', titleBn: 'পেমেন্ট', titleEn: 'Payments', kinds: ['payment'] },
  { id: 'courier', titleBn: 'কুরিয়ার', titleEn: 'Couriers', kinds: ['courier'] },
  { id: 'communication', titleBn: 'যোগাযোগ', titleEn: 'Communication', kinds: ['communication'] },
  { id: 'ads', titleBn: 'বিজ্ঞাপন', titleEn: 'Advertising', kinds: ['ads'] },
  { id: 'ai', titleBn: 'AI', titleEn: 'AI', kinds: ['ai'] },
  { id: 'files_security', titleBn: 'ফাইল ও নিরাপত্তা', titleEn: 'Files & Security', kinds: ['files', 'security'] },
];

function formatIntegrationCallTime(iso?: string | null, isBn = true): string {
  if (!iso) return isBn ? 'এখনো হয়নি' : 'Not yet';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return isBn ? 'এখনো হয়নি' : 'Not yet';
  try {
    return new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

export const AdminIntegrationSettings: React.FC<AdminIntegrationSettingsProps> = ({
  settings,
  orders,
  onUpdateSettings,
  currentUserRole,
  onNavigateToPermissions,
  onNavigateToTab,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  const isSuperAdmin =
    !currentUserRole || currentUserRole === 'super_admin' || currentUserRole === 'owner';

  const [integrations, setIntegrations] = useState<IntegrationPublicState[]>([]);
  const [manualCouriers, setManualCouriers] = useState<ManualCourierEntry[]>([]);
  const [museWorkerSnippet, setMuseWorkerSnippet] = useState<string>('');
  const [musePermissionsActive, setMusePermissionsActive] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [testingId, setTestingId] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [testOutcome, setTestOutcome] = useState<IntegrationTestOutcome | null>(null);
  const [copiedWorkerUrl, setCopiedWorkerUrl] = useState<boolean>(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Modals
  const [setupTargetId, setSetupTargetId] = useState<string | null>(null);
  const [showCustomCourierModal, setShowCustomCourierModal] = useState<boolean>(false);
  const [showCustomWizardModal, setShowCustomWizardModal] = useState<boolean>(false);
  const [keyModalTarget, setKeyModalTarget] = useState<IntegrationPublicState | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<IntegrationPublicState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'integration' | 'manual_courier';
    id: string;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  useHistoryModal(Boolean(setupTargetId), () => setSetupTargetId(null), 'integrations-setup-modal');
  useHistoryModal(showCustomCourierModal, () => setShowCustomCourierModal(false), 'integrations-custom-courier-modal');
  useHistoryModal(showCustomWizardModal, () => setShowCustomWizardModal(false), 'integrations-custom-wizard-modal');
  useHistoryModal(Boolean(keyModalTarget), () => setKeyModalTarget(null), 'integrations-key-modal');
  useHistoryModal(Boolean(disconnectTarget), () => setDisconnectTarget(null), 'integrations-disconnect-modal');
  useHistoryModal(
    Boolean(deleteTarget),
    () => {
      if (!deleting) setDeleteTarget(null);
    },
    'integrations-delete-modal'
  );

  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const loadHub = useCallback(async () => {
    try {
      setLoadError(null);
      const [data, musePermSnap, museMetaSnap] = await Promise.all([
        resolveCanonicalIntegrationsHub(),
        getDoc(doc(db, 'settings', 'musePermissions')).catch(() => null),
        getDoc(doc(db, 'settings', 'musePermissionMeta')).catch(() => null),
      ]);
      setIntegrations(Array.isArray(data.integrations) ? data.integrations : []);
      setManualCouriers(Array.isArray(data.manualCouriers) ? data.manualCouriers : []);
      setMuseWorkerSnippet(data.museWorkerSnippet || '');
      const metaData = museMetaSnap?.exists() ? (museMetaSnap.data() as Record<string, any>) : null;
      const metaStatus = String(metaData?.status || '').toLowerCase();
      setMusePermissionsActive(
        Boolean(
          (musePermSnap?.exists() || museMetaSnap?.exists()) &&
            metaStatus !== 'disconnected' &&
            metaStatus !== 'error'
        )
      );
    } catch (err: any) {
      setLoadError(err?.message || t('ইন্টিগ্রেশন তালিকা লোড করা যায়নি।', 'Failed to load integrations.'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadHub();
    const handleSync = () => loadHub();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
    return () => window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
  }, [loadHub]);

  // Close ⋯ menu on outside click or Escape
  useEffect(() => {
    if (!openMenuId) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  // Reconcile courier cards with the single unified courier connection record
  // so Integrations, Delivery, Courier Ledger, Fraud Checker, and Order Details always agree.
  const reconciledIntegrations = useMemo<IntegrationPublicState[]>(() => {
    const hubMap: CourierHubStatusMap = {};
    for (const it of integrations) {
      if (it.kind === 'courier') {
        hubMap[it.id] = {
          status: it.status,
          disconnected: Boolean(it.disconnected),
          lastTestedAt: it.lastTestedAt,
          lastTestMessageBn: it.lastTestMessageBn,
        };
      }
    }

    const byId = new Map<string, IntegrationPublicState>();
    for (const it of integrations) {
      byId.set(it.id, it);
    }

    for (const cat of INTEGRATION_CATALOGUE) {
      if (cat.kind !== 'courier') continue;
      const existing = byId.get(cat.id);
      const connected = isCourierConnectedInHub(cat.id, settings, hubMap, orders);
      const ver = getCourierVerificationState(cat.id, settings, hubMap, orders);
      if (existing) {
        if (!existing.disconnected && connected && existing.status !== 'connected') {
          byId.set(cat.id, {
            ...existing,
            status: 'connected',
            lastTestMessageBn: existing.lastTestMessageBn || ver.message || 'সংযুক্ত আছে',
          });
        }
      } else if (connected) {
        byId.set(cat.id, {
          id: cat.id,
          name: cat.name,
          kind: cat.kind,
          kindLabelBn: cat.kindLabelBn,
          status: 'connected',
          disconnected: false,
          lastTestedAt: ver.checkedAt || null,
          lastTestOk: true,
          lastTestMessageBn: ver.message || 'সংযুক্ত আছে',
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: {},
          secretMeta: {},
          permissionsSectionKey: cat.permissionsSectionKey,
          gatedSidebarTab: cat.gatedSidebarTab,
        });
      }
    }

    // Reconcile Meta Pixel (Facebook Ads) from Storefront/Ads settings + masked CAPI badge cache
    const metaCat = CATALOGUE_BY_ID['meta_ads'];
    const metaCfg = settings?.advertiserSettings?.meta;
    const cachedMetaBadge = getCachedMetaCapiBadge();
    const metaExisting = byId.get('meta_ads');
    const metaPixelId = String(
      metaCfg?.pixelId || metaExisting?.publicConfig?.pixelId || ''
    ).trim();
    const hasAnyMetaCapi = Boolean(
      metaExisting?.secretMeta?.capiToken?.configured ||
        metaCfg?.hasCapiToken ||
        cachedMetaBadge?.configured ||
        (metaCfg?.capiToken && metaCfg.capiToken.trim())
    );
    const metaCapiLast4 =
      metaExisting?.secretMeta?.capiToken?.last4 ||
      cachedMetaBadge?.last4 ||
      metaCfg?.capiTokenLast4 ||
      '';
    if (metaExisting && !hasAnyMetaCapi && metaExisting.status === 'connected') {
      byId.set('meta_ads', {
        ...metaExisting,
        status: metaPixelId ? 'partial' : 'not_connected',
        lastTestOk: null,
        lastTestMessageBn: metaPixelId
          ? 'শুধু Browser Pixel সেট আছে — Server CAPI টোকেন দেওয়া হয়নি'
          : 'CAPI Access Token দেওয়া হয়নি',
      });
    } else if (metaCat && (metaPixelId || hasAnyMetaCapi) && metaCfg?.enabled !== false && !metaExisting?.disconnected) {
      const hasCapi = hasAnyMetaCapi;
      const desiredStatus = hasCapi ? 'connected' : 'partial';
      const honestMessage = hasCapi
        ? 'Facebook Pixel ও CAPI টোকেন সেট আছে'
        : 'শুধু Browser Pixel সেট আছে — Server CAPI টোকেন দেওয়া হয়নি';
      const mergedSecretMeta = hasCapi
        ? {
            ...(metaExisting?.secretMeta || {}),
            capiToken: {
              configured: true,
              last4: metaCapiLast4,
              updatedAt: metaExisting?.secretMeta?.capiToken?.updatedAt || cachedMetaBadge?.updatedAt,
            },
          }
        : metaExisting?.secretMeta || {};
      if (metaExisting) {
        if (
          metaExisting.status !== desiredStatus ||
          (!hasCapi && metaExisting.lastTestOk === true) ||
          (hasCapi && !metaExisting.secretMeta?.capiToken?.configured)
        ) {
          byId.set('meta_ads', {
            ...metaExisting,
            status: desiredStatus,
            lastTestOk: hasCapi ? metaExisting.lastTestOk ?? true : null,
            lastTestMessageBn: honestMessage,
            publicConfig: { ...metaExisting.publicConfig, ...(metaPixelId ? { pixelId: metaPixelId } : {}) },
            secretMeta: mergedSecretMeta,
          });
        }
      } else {
        byId.set('meta_ads', {
          id: metaCat.id,
          name: metaCat.name,
          kind: metaCat.kind,
          kindLabelBn: metaCat.kindLabelBn,
          status: desiredStatus,
          disconnected: false,
          lastTestedAt: null,
          lastTestOk: hasCapi ? true : null,
          lastTestMessageBn: honestMessage,
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: metaPixelId ? { pixelId: metaPixelId } : {},
          secretMeta: mergedSecretMeta,
          permissionsSectionKey: metaCat.permissionsSectionKey,
          gatedSidebarTab: metaCat.gatedSidebarTab,
        });
      }
    }

    // Reconcile Muse from settings/musePermissions
    const museCat = CATALOGUE_BY_ID['muse'];
    const museExisting = byId.get('muse');
    if (museCat && musePermissionsActive && !museExisting?.disconnected) {
      if (museExisting) {
        if (museExisting.status !== 'connected') {
          byId.set('muse', {
            ...museExisting,
            status: 'connected',
            lastTestOk: true,
            lastTestMessageBn: museExisting.lastTestMessageBn || 'Muse সংযুক্ত (পারমিশন সক্রিয়)',
          });
        }
      } else {
        byId.set('muse', {
          id: museCat.id,
          name: museCat.name,
          kind: museCat.kind,
          kindLabelBn: museCat.kindLabelBn,
          status: 'connected',
          disconnected: false,
          lastTestedAt: null,
          lastTestOk: true,
          lastTestMessageBn: 'Muse সংযুক্ত (পারমিশন সক্রিয়)',
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: {},
          secretMeta: {},
          permissionsSectionKey: museCat.permissionsSectionKey,
          gatedSidebarTab: museCat.gatedSidebarTab,
        });
      }
    }

    return Array.from(byId.values());
  }, [integrations, settings, orders, musePermissionsActive]);

  const integrationById = useMemo(() => {
    const map: Record<string, IntegrationPublicState> = {};
    for (const item of reconciledIntegrations) {
      map[item.id] = item;
    }
    return map;
  }, [reconciledIntegrations]);

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const matchesQuery = useCallback(
    (name: string, kindLabelBn: string, id: string) => {
      if (!normalizedQuery) return true;
      return (
        name.toLowerCase().includes(normalizedQuery) ||
        kindLabelBn.toLowerCase().includes(normalizedQuery) ||
        id.toLowerCase().includes(normalizedQuery)
      );
    },
    [normalizedQuery]
  );

  // Connected / Partial section items at top
  const connectedSectionItems = useMemo(() => {
    const active = reconciledIntegrations.filter(
      (item) =>
        !item.disconnected &&
        (item.status === 'connected' || item.status === 'partial') &&
        matchesQuery(item.name, item.kindLabelBn, item.id)
    );
    return [...active].sort((a, b) => {
      if (a.status !== b.status) return a.status === 'connected' ? -1 : 1;
      if (a.id === 'muse' && b.id !== 'muse') return -1;
      if (b.id === 'muse' && a.id !== 'muse') return 1;
      return a.name.localeCompare(b.name);
    });
  }, [reconciledIntegrations, matchesQuery]);

  const topConnectedIdSet = useMemo(() => {
    return new Set(
      reconciledIntegrations
        .filter(
          (item) => !item.disconnected && (item.status === 'connected' || item.status === 'partial')
        )
        .map((i) => i.id)
    );
  }, [reconciledIntegrations]);

  // Build unified card items per category group (excluding items already in top সংযুক্ত section)
  const groupedItems = useMemo(() => {
    return DISPLAY_GROUPS.map((grp) => {
      // Built-in catalogue items in this group
      const builtIns: IntegrationPublicState[] = INTEGRATION_CATALOGUE.filter(
        (cat) => grp.kinds.includes(cat.kind) && !topConnectedIdSet.has(cat.id)
      ).map((cat) => {
        const live = integrationById[cat.id];
        if (live) return live;
        return {
          id: cat.id,
          name: cat.name,
          kind: cat.kind,
          kindLabelBn: cat.kindLabelBn,
          status: 'not_connected',
          disconnected: false,
          lastTestedAt: null,
          lastTestOk: null,
          lastTestMessageBn: null,
          lastActivityAt: null,
          lastActivitySummary: null,
          publicConfig: {},
          secretMeta: {},
          permissionsSectionKey: cat.permissionsSectionKey,
          gatedSidebarTab: cat.gatedSidebarTab,
        };
      });

      // Custom integrations & custom couriers belonging to this group (not currently in top সংযুক্ত)
      const customs = reconciledIntegrations.filter(
        (it) =>
          (it.isCustom || Boolean(it.customCourierMode)) &&
          grp.kinds.includes(it.kind) &&
          !topConnectedIdSet.has(it.id)
      );

      const combined = [...builtIns, ...customs].filter((it) =>
        matchesQuery(it.name, grp.titleBn, it.id)
      );

      return {
        ...grp,
        items: combined,
      };
    });
  }, [integrationById, reconciledIntegrations, matchesQuery, topConnectedIdSet]);

  const filteredManualCouriers = useMemo(() => {
    return manualCouriers.filter((mc) => matchesQuery(mc.name, 'কুরিয়ার', mc.id));
  }, [manualCouriers, matchesQuery]);

  const handleTestNow = async (item: IntegrationPublicState) => {
    setOpenMenuId(null);
    if (testingId) return;
    setTestingId(item.id);
    setActionBanner(null);
    setTestOutcome(null);
    setCopiedWorkerUrl(false);
    try {
      const outcome = await runClientIntegrationTest(item, settings);
      setTestOutcome(outcome);
    } catch (err: any) {
      setActionBanner({
        ok: false,
        text: err?.message || `${item.name} পরীক্ষা করা যায়নি।`,
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === 'integration') {
        await deleteCustomIntegration(deleteTarget.id);
      } else {
        await deleteManualCourier(deleteTarget.id);
      }
      setActionBanner({ ok: true, text: `${deleteTarget.name} মুছে ফেলা হয়েছে।` });
      setDeleteTarget(null);
      await loadHub();
    } catch (err: any) {
      setActionBanner({ ok: false, text: err?.message || 'মুছে ফেলা যায়নি।' });
    } finally {
      setDeleting(false);
    }
  };

  const hasSecretsForConnector = (item: IntegrationPublicState): boolean => {
    if (Object.keys(item.secretMeta || {}).length > 0) return true;
    const cat = CATALOGUE_BY_ID[item.id];
    if (cat?.fields.some((f) => f.secret)) return true;
    return Boolean(item.isCustom || item.customCourierMode);
  };

  const PAYVERIFY_METHOD_LABELS: Array<{ key: 'bkash' | 'nagad' | 'rocket' | 'upay'; bn: string; en: string }> = [
    { key: 'bkash', bn: 'বিকাশ', en: 'bKash' },
    { key: 'nagad', bn: 'নগদ', en: 'Nagad' },
    { key: 'rocket', bn: 'রকেট', en: 'Rocket' },
    { key: 'upay', bn: 'উপায়', en: 'Upay' },
  ];

  const renderCard = (item: IntegrationPublicState) => {
    if (item.id === 'xadik_ai') {
      return (
        <XadikAiCard
          key={item.id}
          item={item}
          isBusyTesting={testingId === item.id}
          onTestHealth={handleTestNow}
          onNavigateToPermissions={onNavigateToPermissions}
          onFeedback={setActionBanner}
          onRefreshHub={loadHub}
        />
      );
    }

    const isConnected = item.status === 'connected' && !item.disconnected;
    const isPartial = item.status === 'partial' && !item.disconnected;
    const isMenuOpen = openMenuId === item.id;
    const showKeyOption = hasSecretsForConnector(item);
    const isDeletable = Boolean(item.isCustom || item.customCourierMode);
    const isBusyTesting = testingId === item.id;
    const payverifyMethods: Record<string, string> =
      item.id === 'payverify'
        ? (item.extraMetrics?.methods || item.publicConfig?.methods || {})
        : {};
    const payverifyMethodRows = PAYVERIFY_METHOD_LABELS.filter((m) =>
      Boolean(String(payverifyMethods[m.key] || '').trim())
    );
    const payverifyKeyLast4 = item.secretMeta?.storeKey?.last4 || '';

    return (
      <div
        key={item.id}
        data-testid={`integration-card-${item.id}`}
        className={`relative rounded-2xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 px-4 py-3.5 shadow-2xs transition-colors hover:border-[#D6C7A3] dark:hover:border-slate-700 ${
          item.id === 'payverify' && isConnected
            ? 'sm:col-span-2 lg:col-span-2 space-y-3'
            : 'flex items-center justify-between gap-3'
        }`}
      >
        <div
          className={
            item.id === 'payverify' && isConnected
              ? 'flex items-center justify-between gap-3'
              : 'contents'
          }
        >
        {/* Left: Official Logo + Full Name + Last Successful Call */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <IntegrationLogo id={item.id} size="md" />
          <div className="min-w-0">
            <span className="text-sm font-extrabold text-slate-900 dark:text-slate-100 leading-snug break-words block">
              {item.name}
            </span>
            {item.id === 'payverify' && isConnected && payverifyKeyLast4 && (
              <span className="inline-flex items-center gap-1.5 flex-wrap mt-0.5">
                <span className="text-[11px] font-mono font-bold text-[#0F766E] dark:text-teal-300">
                  সেট করা আছে ••••{payverifyKeyLast4}
                </span>
                {item.extraMetrics?.environment !== 'production' && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider leading-none bg-amber-100 text-amber-900 border border-amber-300">
                    TEST
                  </span>
                )}
              </span>
            )}
            {(isConnected || isPartial) && (
              <span
                data-testid={`integration-last-success-${item.id}`}
                className="text-[11px] font-medium text-slate-500 dark:text-slate-400 block mt-0.5 tabular-nums"
              >
                {t('সর্বশেষ সফল কল:', 'Last successful call:')}{' '}
                {formatIntegrationCallTime(
                  item.lastSuccessAt || item.lastActivityAt || (item.lastTestOk ? item.lastTestedAt : null),
                  isBn
                )}
              </span>
            )}
          </div>
        </div>

        {/* Right: Single Action Slot */}
        {isConnected ? (
          <div
            ref={isMenuOpen ? menuContainerRef : undefined}
            className="relative flex items-center gap-1.5 shrink-0"
          >
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold whitespace-nowrap">
              {isBusyTesting ? t('পরীক্ষা হচ্ছে...', 'Testing...') : t('সংযুক্ত', 'Connected')}
            </span>
            <button
              type="button"
              onClick={() => setOpenMenuId((prev) => (prev === item.id ? null : item.id))}
              aria-label={`${item.name} ${t('অপশন', 'options')}`}
              aria-expanded={isMenuOpen}
              className="w-9 h-9 rounded-xl border border-transparent hover:border-[#EAE0C8] dark:hover:border-slate-700 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-11 z-40 w-48 rounded-2xl bg-white dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700 shadow-xl py-1.5 overflow-hidden"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleTestNow(item)}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                  <span>{t('পরীক্ষা করুন', 'Test Connection')}</span>
                </button>

                {onNavigateToPermissions && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuId(null);
                      onNavigateToPermissions(item.id);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                    <span>{t('পারমিশন', 'Permissions')}</span>
                  </button>
                )}

                {showKeyOption && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuId(null);
                      setKeyModalTarget(item);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
                    <span>{t('কী বদলান', 'Replace Key')}</span>
                  </button>
                )}

                <div className="my-1 border-t border-slate-100 dark:border-slate-700" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpenMenuId(null);
                    setDisconnectTarget(item);
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2.5 cursor-pointer"
                >
                  <PowerOff className="w-3.5 h-3.5" />
                  <span>{t('বিচ্ছিন্ন করুন', 'Disconnect')}</span>
                </button>

                {isDeletable && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenMenuId(null);
                      setDeleteTarget({
                        type: 'integration',
                        id: item.id,
                        name: item.name,
                      });
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('মুছে ফেলুন', 'Delete')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        ) : isPartial ? (
          <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
            <span className="px-2 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold whitespace-nowrap">
              {t('আংশিক সেটআপ', 'Partial Setup')}
            </span>
            {showKeyOption && (
              <button
                type="button"
                data-testid={`integration-replace-key-${item.id}`}
                onClick={() => setKeyModalTarget(item)}
                className="min-h-[36px] px-3 rounded-full border border-[#EAE0C8] bg-white hover:bg-[#FFF9EC] text-slate-800 text-xs font-extrabold cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#0F766E]" />
                <span>{t('কী বদলান', 'Replace Key')}</span>
              </button>
            )}
            {CATALOGUE_BY_ID[item.id] && (
              <button
                type="button"
                onClick={() => setSetupTargetId(item.id)}
                className="min-h-[36px] px-3.5 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                {t('সম্পন্ন করুন', 'Complete Setup')}
              </button>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-1.5 shrink-0">
            {CATALOGUE_BY_ID[item.id] ? (
              <button
                type="button"
                onClick={() => setSetupTargetId(item.id)}
                className="min-h-[36px] px-4 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                {t('কানেক্ট', 'Connect')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setKeyModalTarget(item)}
                className="min-h-[36px] px-4 rounded-full bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-extrabold cursor-pointer whitespace-nowrap"
              >
                {t('কানেক্ট', 'Connect')}
              </button>
            )}
            {isDeletable && (
              <button
                type="button"
                onClick={() =>
                  setDeleteTarget({ type: 'integration', id: item.id, name: item.name })
                }
                aria-label={`${item.name} মুছুন`}
                className="w-9 h-9 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
        </div>

        {item.id === 'payverify' && isConnected && payverifyMethodRows.length > 0 && (
          <div
            data-testid="payverify-connected-methods"
            className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2.5 border-t border-[#EAE0C8]/80 dark:border-slate-800"
          >
            {payverifyMethodRows.map((m) => (
              <div
                key={m.key}
                className="flex items-center justify-between gap-2.5 rounded-xl bg-[#FFF9EC]/75 dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700/80 px-2.5 py-2 min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <IntegrationLogo id={m.key} size="sm" />
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 truncate">
                    {t(m.bn, m.en)}
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-[#0F766E] dark:text-teal-300 shrink-0">
                  {payverifyMethods[m.key]}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  if (!isSuperAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-[#EAE0C8] p-6 text-center space-y-2">
        <Lock className="w-8 h-8 text-amber-600 mx-auto" />
        <h2 className="text-base font-extrabold text-slate-900">
          {t('শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত', 'Reserved for Super Admin only')}
        </h2>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#FFF9EC] dark:bg-[#0B1120] -m-3 sm:-m-6 p-3 sm:p-6 pb-16 text-slate-900 dark:text-slate-100">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Clean Top Header — NO subtitle, NO stats strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Plug className="w-5 h-5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-slate-100 truncate">
              {t('ইন্টিগ্রেশন', 'Integrations')}
            </h1>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t('ইন্টিগ্রেশন খুঁজুন...', 'Search integrations...')}
                className="w-full min-h-[42px] pl-9 pr-3 text-sm rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-[#111827] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowCustomWizardModal(true)}
              className="min-h-[42px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{t('নিজস্ব ইন্টিগ্রেশন', 'Custom Integration')}</span>
            </button>
          </div>
        </div>

        {/* Structured Integration Test Result Card */}
        {testOutcome && (
          <div
            role="status"
            data-testid="integration-test-result"
            className={`rounded-2xl border px-4 py-3.5 shadow-2xs space-y-2.5 ${
              testOutcome.ok
                ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
                : testOutcome.status === 'not_configured'
                ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                : 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-950 dark:text-rose-100'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                {testOutcome.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      testOutcome.status === 'not_configured'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  />
                )}
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs sm:text-sm font-extrabold">
                      {testOutcome.integrationName}
                    </span>
                    {testOutcome.envBadgeLabel === 'TEST' && (
                      <span
                        data-testid="integration-test-env-badge"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider leading-none bg-[#F2A007] text-slate-950"
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-950" />
                        TEST
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm font-bold leading-snug">
                    {testOutcome.messageBn}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setTestOutcome(null)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(testOutcome.workerBaseUrl ||
              typeof testOutcome.permissionsTotalCount === 'number' ||
              testOutcome.lastUpdatedAt ||
              testOutcome.detailBn ||
              testOutcome.openMusePermissionsCta) && (
              <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-black/10 dark:border-white/10 text-[11px] sm:text-xs font-semibold">
                {testOutcome.workerBaseUrl && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 max-w-full">
                    <span className="text-slate-600 dark:text-slate-400 shrink-0">Worker URL:</span>
                    <code
                      data-testid="integration-test-worker-url"
                      className="font-mono font-bold text-[#0F766E] dark:text-teal-300 truncate"
                    >
                      {testOutcome.workerBaseUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(testOutcome.workerBaseUrl || '').catch(() => {});
                        setCopiedWorkerUrl(true);
                        setTimeout(() => setCopiedWorkerUrl(false), 1600);
                      }}
                      aria-label="Worker URL কপি করুন"
                      className="p-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                    >
                      {copiedWorkerUrl ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}

                {typeof testOutcome.permissionsTotalCount === 'number' && (
                  <span
                    data-testid="integration-test-permissions-count"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 text-slate-800 dark:text-slate-100 tabular-nums"
                  >
                    <span>পারমিশন:</span>
                    <span className="font-extrabold text-[#0F766E] dark:text-teal-300">
                      চালু {testOutcome.permissionsOnCount ?? 0}
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-extrabold text-slate-600 dark:text-slate-300">
                      বন্ধ {testOutcome.permissionsOffCount ?? 0}
                    </span>
                  </span>
                )}

                {testOutcome.lastUpdatedAt && (
                  <span
                    data-testid="integration-test-last-updated"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-200 tabular-nums"
                  >
                    <span>সর্বশেষ আপডেট:</span>
                    <span className="font-bold">
                      {formatIntegrationCallTime(testOutcome.lastUpdatedAt, true)}
                    </span>
                  </span>
                )}

                {testOutcome.detailBn && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white/85 dark:bg-slate-900/70 border border-[#EAE0C8] dark:border-slate-700 text-slate-700 dark:text-slate-200">
                    {testOutcome.detailBn}
                  </span>
                )}

                {testOutcome.openMusePermissionsCta && onNavigateToPermissions && (
                  <button
                    type="button"
                    onClick={() => onNavigateToPermissions('muse')}
                    className="px-3 py-1 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-extrabold cursor-pointer"
                  >
                    Muse Permissions খুলুন
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Inline Feedback */}
        {actionBanner && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
              actionBanner.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionBanner.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{actionBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionBanner(null)}
              aria-label={t('বন্ধ করুন', 'Close')}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loadError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs font-semibold text-rose-900">
            {loadError}
          </div>
        )}

        {/* 1. Connected Section */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className="h-16 rounded-2xl bg-white border border-[#EAE0C8] animate-pulse"
              />
            ))}
          </div>
        ) : (
          connectedSectionItems.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                {t('সংযুক্ত', 'Connected')}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {connectedSectionItems.map(renderCard)}
              </div>
            </section>
          )
        )}

        {/* 2. Categorized Groups */}
        <div className="space-y-6">
          {groupedItems.map((group) => {
            const hasManual = group.id === 'courier' && filteredManualCouriers.length > 0;
            if (group.items.length === 0 && !hasManual && group.id !== 'courier') return null;

            return (
              <section key={group.id} className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                    {t(group.titleBn, group.titleEn)}
                  </h2>
                  {group.id === 'courier' && (
                    <button
                      type="button"
                      onClick={() => setShowCustomCourierModal(true)}
                      className="min-h-[34px] px-3 rounded-xl bg-white border border-[#EAE0C8] hover:border-[#0F766E] text-xs font-extrabold text-[#0F766E] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t('নতুন কুরিয়ার', 'New Courier')}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {group.items.map(renderCard)}
                  {group.id === 'courier' &&
                    filteredManualCouriers.map((mc) => (
                      <div
                        key={mc.id}
                        className="rounded-2xl bg-white border border-[#EAE0C8] px-4 py-3.5 shadow-2xs flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <IntegrationLogo id="courier" size="md" />
                          <span className="text-sm font-extrabold text-slate-900 truncate">
                            {mc.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold">
                            {t('ম্যানুয়াল', 'Manual')}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'manual_courier',
                                id: mc.id,
                                name: mc.name,
                              })
                            }
                            aria-label={`${mc.name} ${t('মুছুন', 'Delete')}`}
                            className="w-9 h-9 rounded-xl text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              </section>
            );
          })}
        </div>

        {/* 3. Custom Integration Card */}
        <section className="pt-1">
          <button
            type="button"
            onClick={() => setShowCustomWizardModal(true)}
            className="w-full sm:w-auto min-w-[260px] rounded-2xl bg-white border border-dashed border-[#0F766E]/45 hover:border-[#0F766E] hover:bg-teal-50/30 px-4 py-3.5 flex items-center justify-between gap-4 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" />
              </div>
              <span className="text-sm font-extrabold text-slate-900">
                {t('নিজস্ব ইন্টিগ্রেশন', 'Custom Integration')}
              </span>
            </div>
            <span className="px-3.5 py-1.5 rounded-full bg-[#0F766E] text-white text-xs font-extrabold shrink-0">
              {t('যোগ করুন', 'Add')}
            </span>
          </button>
        </section>
      </div>

      {/* Connect / Setup Sheet */}
      {setupTargetId && (
        <IntegrationSetupModal
          integrationId={setupTargetId}
          currentState={integrationById[setupTargetId]}
          onClose={() => setSetupTargetId(null)}
          onConnected={loadHub}
          onOpenOwnerTab={(tabId) => onNavigateToTab?.(tabId)}
        />
      )}

      {/* Add Custom Courier Modal */}
      {showCustomCourierModal && (
        <CustomCourierModal
          onClose={() => setShowCustomCourierModal(false)}
          onAdded={loadHub}
        />
      )}

      {/* Custom Integration Wizard */}
      {showCustomWizardModal && (
        <CustomIntegrationWizardModal
          onClose={() => setShowCustomWizardModal(false)}
          onCreated={() => {
            loadHub();
          }}
        />
      )}

      {/* Key Replacement / Revoke Modal */}
      {keyModalTarget && (
        <KeyManagementModal
          integration={keyModalTarget}
          onClose={() => setKeyModalTarget(null)}
          onUpdated={loadHub}
          onTokenStateChanged={async (next) => {
            if (next.integrationId === 'meta_ads') {
              if (!next.configured) setCachedMetaCapiBadge(null);
              try {
                const prevMeta = settings?.advertiserSettings?.meta || ({} as any);
                const updatedMeta: any = {
                  ...prevMeta,
                  capiEnabled: next.configured,
                  hasCapiToken: next.configured,
                  capiTokenLast4: next.configured ? next.last4 : '',
                  status: next.configured ? 'connected' : 'not_configured',
                };
                delete updatedMeta.capiToken;
                await onUpdateSettings({
                  advertiserSettings: {
                    ...(settings?.advertiserSettings || {}),
                    meta: updatedMeta,
                  },
                });
              } catch {}
            }
          }}
        />
      )}

      {/* Disconnect Confirmation Modal */}
      {disconnectTarget && (
        <DisconnectConfirmModal
          integration={disconnectTarget}
          museWorkerSnippet={museWorkerSnippet}
          onClose={() => setDisconnectTarget(null)}
          onDisconnected={loadHub}
        />
      )}

      {/* Delete Confirmation Modal (custom integration / manual courier) */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[135] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={deleting ? undefined : () => setDeleteTarget(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl p-5 space-y-4"
          >
            <div className="sm:hidden flex justify-center">
              <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900">
              {t(`${deleteTarget.name} মুছে ফেলবেন?`, `Delete ${deleteTarget.name}?`)}
            </h3>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold cursor-pointer"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="min-h-[42px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
              >
                {deleting ? t('মুছে ফেলা হচ্ছে...', 'Deleting...') : t('মুছে ফেলুন', 'Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
