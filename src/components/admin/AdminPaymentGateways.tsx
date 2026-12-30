import React, { useState, useMemo } from 'react';
import {
  CreditCard,
  Smartphone,
  CheckCircle2,
  Save,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  RefreshCw,
  Plus,
  Trash2,
  Edit3,
  X,
  Check,
  Building,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  BarChart3,
  Clock,
  SlidersHorizontal,
  Lock,
  ExternalLink,
} from 'lucide-react';
import {
  Order,
  SiteSettings,
  PaymentGatewayConfig,
  PaymentAssignedCategory,
} from '../../types';
import { saveSettingsToDB } from '../../lib/firebase';
import { triggerWhatsAppEvent } from '../../lib/whatsappService';
import {
  fetchAdminPayVerifySyncState,
  fetchIntegrationsSummary,
  fetchPublicPayVerifyNumbers,
  setAdminPayVerifyCheckoutMode,
  saveAdminPayVerifyWebhookSecret,
  INTEGRATIONS_UPDATED_EVENT,
  syncAdminPayVerifyNow,
} from '../../lib/integrationsApiClient';
import { useHistoryModal } from '../../utils/navigationHistory';
import { useLanguage } from '../../context/LanguageContext';
import { IntegrationLogo } from './integrations/IntegrationLogo';
import {
  buildAccountTypeSplitSlices,
  computeAdvanceCollectionsByGateway,
  computeCollectionsByGateway,
  evaluateGatewayCompleteness,
  formatPgCurrency,
  formatPgDigits,
  hasNonStandardBDMobileWarning,
  isMobileMoneyGateway,
  maskGatewayAccountNumber,
  summarizeGatewayScopes,
} from '../../utils/paymentGatewaysHelpers';
import {
  formatPayVerifySyncTimestamp,
  resolveEffectivePaymentGateways,
  type EffectivePaymentGatewayConfig,
  type PayVerifyCheckoutMode,
  type PayVerifyPublicSyncState,
} from '../../utils/payverifySyncHelper';
import {
  patchMasterPaymentOptions,
  resolveMasterPaymentOptions,
} from '../../utils/paymentOptionsMaster';

interface AdminPaymentGatewaysProps {
  settings: SiteSettings;
  orders?: Order[];
  onUpdateSettings: (newSettings: Partial<SiteSettings> | SiteSettings) => Promise<void> | void;
  onRecordAudit?: (action: string, module: string, target: string, details: string) => void;
  onNavigateToIntegration?: () => void;
}

const DEFAULT_GATEWAYS: PaymentGatewayConfig[] = [
  {
    id: 'bkash',
    name: 'bKash',
    accountNumber: '01887713212',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions:
      'Send Money from your bKash App or dial *247#. Enter your bKash mobile number and Transaction ID (TrxID) below.',
    isEnabled: true,
    assignedTo: 'all',
  },
  {
    id: 'nagad',
    name: 'Nagad',
    accountNumber: '01887713212',
    accountType: 'Merchant',
    txType: 'Payment',
    instructions:
      'Make Payment or Send Money from your Nagad App or dial *167#. Enter your mobile number and Transaction ID (TrxID) below.',
    isEnabled: true,
    assignedTo: 'all',
  },
  {
    id: 'rocket',
    name: 'Rocket',
    accountNumber: '',
    accountType: 'Personal',
    txType: 'Send Money',
    instructions:
      'Send Money from your Rocket App or dial *322#. Enter your Rocket account number and Transaction ID (TrxID) below.',
    isEnabled: false,
    assignedTo: 'all',
  },
];

const PRESET_METHODS = [
  {
    name: 'Visa Card',
    accountNumber: '4111-XXXX-XXXX-1111',
    accountType: 'Card',
    txType: 'Card Payment',
    instructions: 'Enter cardholder name, last 4 digits of card, and approval/reference code.',
    assignedTo: 'full' as PaymentAssignedCategory,
  },
  {
    name: 'Mastercard',
    accountNumber: '5200-XXXX-XXXX-2222',
    accountType: 'Card',
    txType: 'Card Payment',
    instructions: 'Submit online transaction reference code and last 4 digits of your Mastercard.',
    assignedTo: 'full' as PaymentAssignedCategory,
  },
  {
    name: 'Upay',
    accountNumber: '01512-345678',
    accountType: 'Merchant',
    txType: 'Payment',
    instructions: 'Make Payment or Send Money from Upay app or dial *268# and provide TrxID.',
    assignedTo: 'all' as PaymentAssignedCategory,
  },
  {
    name: 'Cellfin / Bank Transfer',
    accountNumber: '2050XXXXXXXXX',
    accountType: 'Bank',
    txType: 'Bank Transfer',
    instructions: 'Transfer funds via Cellfin, IBAN or mCash and enter deposit slip/transaction number.',
    assignedTo: 'full' as PaymentAssignedCategory,
  },
  {
    name: 'POS Card on Delivery',
    accountNumber: 'POS Machine with Delivery Rider',
    accountType: 'Card',
    txType: 'Payment',
    instructions: 'Swipe or tap card using courier POS device upon parcel handover.',
    assignedTo: 'cod' as PaymentAssignedCategory,
  },
];

const DEFAULT_PAYMENT_NOTICE_EN =
  'Please verify all transaction details and send correct amount to avoid order delays.';
const DEFAULT_PAYMENT_NOTICE_BN =
  'অর্ডার প্রসেসিংয়ে দেরি এড়াতে অনুগ্রহ করে সঠিক পরিমাণ ও লেনদেনের তথ্য যাচাই করে পাঠান।';

function resolveLocalizedDefaultPaymentNotice(
  raw: string | undefined,
  isBn: boolean
): string {
  const trimmed = String(raw || '').trim();
  if (
    !trimmed ||
    trimmed === DEFAULT_PAYMENT_NOTICE_EN ||
    trimmed === DEFAULT_PAYMENT_NOTICE_BN
  ) {
    return isBn ? DEFAULT_PAYMENT_NOTICE_BN : DEFAULT_PAYMENT_NOTICE_EN;
  }
  return raw as string;
}

function formatSavedTimestamp(iso: string | undefined, isBn: boolean): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  try {
    const formatted = new Intl.DateTimeFormat(isBn ? 'bn-BD' : 'en-GB', {
      timeZone: 'Asia/Dhaka',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(dt);
    return isBn ? formatPgDigits(formatted, true) : formatted;
  } catch {
    return formatPgDigits(dt.toLocaleString(), isBn);
  }
}

export const AdminPaymentGateways: React.FC<AdminPaymentGatewaysProps> = ({
  settings,
  orders = [],
  onUpdateSettings,
  onRecordAudit,
  onNavigateToIntegration,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';

  const [gateways, setGateways] = useState<PaymentGatewayConfig[]>(() => {
    if (Array.isArray(settings.paymentGateways) && settings.paymentGateways.length > 0) {
      return settings.paymentGateways.map((g) => ({ ...g }));
    }
    return DEFAULT_GATEWAYS.map((g) => ({ ...g }));
  });

  const initialMasterOptions = resolveMasterPaymentOptions(settings);
  const [enableCod, setEnableCod] = useState<boolean>(initialMasterOptions.enableCod);
  const [enableFullPayment, setEnableFullPayment] = useState<boolean>(
    initialMasterOptions.enableFullPayment
  );
  const [enableDeliveryOnlyPayment, setEnableDeliveryOnlyPayment] = useState<boolean>(
    initialMasterOptions.enableDeliveryOnlyPayment
  );
  const [paymentNotice, setPaymentNotice] = useState<string>(() =>
    resolveLocalizedDefaultPaymentNotice(settings.paymentInstructionsNotice, isBn)
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | undefined>(
    settings.paymentGatewaysUpdatedAt
  );

  React.useEffect(() => {
    if (Array.isArray(settings.paymentGateways) && settings.paymentGateways.length > 0) {
      setGateways(settings.paymentGateways.map((g) => ({ ...g })));
    }
    const resolvedMaster = resolveMasterPaymentOptions(settings);
    setEnableCod(resolvedMaster.enableCod);
    setEnableFullPayment(resolvedMaster.enableFullPayment);
    setEnableDeliveryOnlyPayment(resolvedMaster.enableDeliveryOnlyPayment);
    setPaymentNotice(
      resolveLocalizedDefaultPaymentNotice(settings.paymentInstructionsNotice, isBn)
    );
    if (settings.paymentGatewaysUpdatedAt !== undefined) {
      setLastSavedAt(settings.paymentGatewaysUpdatedAt);
    }
  }, [
    isBn,
    settings.paymentGateways,
    settings.enableCod,
    settings.enableCOD,
    settings.enableFullPayment,
    settings.enableDeliveryOnlyPayment,
    settings.paymentInstructionsNotice,
    settings.paymentGatewaysUpdatedAt,
  ]);

  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [hoveredDonutIdx, setHoveredDonutIdx] = useState<number | null>(null);
  const [onlineHubGateways, setOnlineHubGateways] = useState<
    Array<{ id: string; name: string; status: string; disconnected: boolean; environment: string }>
  >([]);
  const [payverifyState, setPayverifyState] = useState<PayVerifyPublicSyncState | null>(null);
  const [payverifyStatusLoading, setPayverifyStatusLoading] = useState(true);
  const [isSyncingPayverify, setIsSyncingPayverify] = useState(false);
  const [payverifySyncFeedback, setPayverifySyncFeedback] = useState<string | null>(null);
  const [isSavingPayverifyMode, setIsSavingPayverifyMode] = useState(false);
  const [payverifyWebhookSecret, setPayverifyWebhookSecret] = useState('');
  const [isSavingPayverifyWebhook, setIsSavingPayverifyWebhook] = useState(false);

  React.useEffect(() => {
    let active = true;
    const paymentIds = new Set(['bkash', 'nagad', 'rocket', 'sslcommerz', 'shurjopay', 'aamarpay', 'payverify']);
    const load = async () => {
      try {
        const res = await fetchIntegrationsSummary();
        if (active && Array.isArray(res?.integrations)) {
          const rows = res.integrations
            .filter((item) => paymentIds.has(item.id))
            .map((item) => ({
              id: item.id,
              name: item.name,
              status: item.status,
              disconnected: item.disconnected,
              environment: String(item.publicConfig?.environment || 'sandbox'),
            }));
          setOnlineHubGateways((prev) =>
            rows.map((row) => {
              const before = prev.find((r) => r.id === row.id);
              // Sticky-connected: a transient summary read must not downgrade
              // a gateway already known Connected (matches Integrations).
              if (before && before.status === 'connected' && !before.disconnected && row.status !== 'connected') return before;
              return row;
            })
          );
        }
      } catch {
        // Silent if non-super-admin or offline
      }

      try {
        // Admin sync-state needs a staff bearer token; when that token is
        // missing/expired the call 401s even though PayVerify is connected
        // (Integrations then still shows Connected from its snapshot, so
        // this card contradicted it). The public numbers endpoint reads
        // the SAME Worker meta without auth — use it as the fallback
        // source so the badge can never disagree with Integrations.
        let pv: PayVerifyPublicSyncState | null = null;
        try {
          pv = await fetchAdminPayVerifySyncState(true);
        } catch {
          pv = null;
        }
        if (!pv?.connected) {
          const pub = await fetchPublicPayVerifyNumbers(true).catch(() => null);
          if (pub?.connected) pv = { ...pub, accountUrl: pv?.accountUrl || pub.accountUrl, checkoutMode: pv?.checkoutMode || pub.checkoutMode };
          else if (pub?.checkoutMode && pv && !pv.checkoutMode) pv = { ...pv, checkoutMode: pub.checkoutMode };
          else if (!pv && pub) pv = pub;
        }
        if (active && pv) {
          const next = pv;
          setPayverifyState((prev) =>
            prev?.connected && !next.connected ? { ...prev, stale: true } : next
          );
        }
      } catch {
        const pub = await fetchPublicPayVerifyNumbers(true).catch(() => null);
        if (active && pub) setPayverifyState((prev) => (prev?.connected && !pub.connected ? prev : pub));
        // Silent fallback — keep any known-connected state, never flash
        // Not Connected on a transient fetch failure.
      } finally {
        if (active) setPayverifyStatusLoading(false);
      }
    };
    load();
    const handler = () => load();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, handler);
    return () => {
      active = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, handler);
    };
  }, []);

  const handleManualPayverifySync = async () => {
    if (isSyncingPayverify) return;
    setIsSyncingPayverify(true);
    setPayverifySyncFeedback(null);
    try {
      const pv = await syncAdminPayVerifyNow();
      setPayverifyState(pv);
      if (pv.stale && pv.errorMessageBn) {
        setPayverifySyncFeedback(pv.errorMessageBn);
      } else if (pv.connected) {
        setPayverifySyncFeedback(
          t('PayVerify থেকে সর্বশেষ নম্বর সিঙ্ক হয়েছে।', 'Synced latest receiving numbers from PayVerify.')
        );
      }
      setTimeout(() => setPayverifySyncFeedback(null), 4000);
    } catch {
      setPayverifySyncFeedback(
        t('PayVerify সিঙ্ক করা যায়নি — আগের সংরক্ষিত নম্বর দেখানো হচ্ছে।', 'Unable to reach PayVerify — showing last synced numbers.')
      );
    } finally {
      setIsSyncingPayverify(false);
    }
  };

  const handlePayverifyModeChange = async (mode: PayVerifyCheckoutMode) => {
    if (isSavingPayverifyMode || (payverifyState?.checkoutMode || 'onsite') === mode) return;
    setIsSavingPayverifyMode(true);
    setPayverifySyncFeedback(null);
    try {
      const pv = await setAdminPayVerifyCheckoutMode(mode);
      setPayverifyState((prev) => ({ ...(prev || pv), ...pv, connected: Boolean(prev?.connected || pv.connected), methods: Object.keys(pv.methods || {}).length ? pv.methods : prev?.methods || {}, checkoutMode: mode }));
      setPayverifySyncFeedback(mode === 'hosted' ? t('PayVerify পেজে পেমেন্ট সেশন যাবে — সেভ হয়েছে।', 'Payment session will open on the PayVerify page — saved.') : t('নিজের সাইটেই পেমেন্ট ডায়ালগ আসবে — সেভ হয়েছে।', 'Payment dialog will stay on this site — saved.'));
    } catch {
      setPayverifySyncFeedback(t('Mode সেভ করা যায়নি — আবার চেষ্টা করুন।', 'Could not save mode — try again.'));
    } finally { setIsSavingPayverifyMode(false); }
  };

  const handleSavePayverifyWebhook = async () => {
    if (isSavingPayverifyWebhook || payverifyWebhookSecret.trim().length < 16) return;
    setIsSavingPayverifyWebhook(true);
    try {
      const pv = await saveAdminPayVerifyWebhookSecret(payverifyWebhookSecret.trim());
      setPayverifyState((prev) => ({ ...(prev || pv), ...pv, connected: Boolean(prev?.connected || pv.connected), methods: Object.keys(pv.methods || {}).length ? pv.methods : prev?.methods || {}, webhookConfigured: true }));
      setPayverifyWebhookSecret('');
      setPayverifySyncFeedback(t('Webhook secret সেভ হয়েছে — PayVerify store-এ একই secret আর এই URL বসান।', 'Webhook secret saved — set the same secret and this URL in the PayVerify store.'));
    } catch {
      setPayverifySyncFeedback(t('Webhook secret সেভ করা যায়নি — আবার চেষ্টা করুন।', 'Could not save webhook secret — try again.'));
    } finally { setIsSavingPayverifyWebhook(false); }
  };

  // Add / Edit Modal states
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingGatewayId, setEditingGatewayId] = useState<string | null>(null);
  const [pendingDeleteGateway, setPendingDeleteGateway] = useState<{ id: string; name: string } | null>(
    null
  );

  useHistoryModal(isModalOpen, () => setIsModalOpen(false), 'payment-gateways-modal');
  useHistoryModal(
    Boolean(pendingDeleteGateway),
    () => setPendingDeleteGateway(null),
    'payment-gateways-delete-modal'
  );

  // Form states
  const [formName, setFormName] = useState('');
  const [formAccountNumber, setFormAccountNumber] = useState('');
  const [formAccountHolderName, setFormAccountHolderName] = useState('');
  const [formAccountType, setFormAccountType] = useState<string>('Personal');
  const [formTxType, setFormTxType] = useState<string>('Send Money');
  const [formAssignedTo, setFormAssignedTo] = useState<PaymentAssignedCategory>('all');
  const [formInstructions, setFormInstructions] = useState('');
  const [formIsEnabled, setFormIsEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [formPayverifyLocked, setFormPayverifyLocked] = useState(false);

  const persistSettings = async (
    customGateways: PaymentGatewayConfig[],
    customEnableCod = enableCod,
    customEnableFull = enableFullPayment,
    customEnableDeliveryOnly = enableDeliveryOnlyPayment,
    customNotice = paymentNotice
  ) => {
    setIsSaving(true);
    setSaveError(null);
    const savedAtIso = new Date().toISOString();
    try {
      const bkashItem = customGateways.find(
        (g) => g.id === 'bkash' || g.name.toLowerCase().includes('bkash')
      );
      const nagadItem = customGateways.find(
        (g) => g.id === 'nagad' || g.name.toLowerCase().includes('nagad')
      );
      const rocketItem = customGateways.find(
        (g) => g.id === 'rocket' || g.name.toLowerCase().includes('rocket')
      );

      const gatewayPatch = patchMasterPaymentOptions(
        {
          paymentGateways: customGateways,
          paymentGatewaysUpdatedAt: savedAtIso,
          paymentInstructionsNotice: customNotice,
          bkashNumber: bkashItem?.accountNumber || settings.bkashNumber,
          bkashType: (bkashItem?.accountType as any) || settings.bkashType,
          nagadNumber: nagadItem?.accountNumber || settings.nagadNumber,
          nagadType: (nagadItem?.accountType as any) || settings.nagadType,
          rocketNumber: rocketItem?.accountNumber || settings.rocketNumber,
        },
        {
          enableCod: customEnableCod,
          enableFullPayment: customEnableFull,
          enableDeliveryOnlyPayment: customEnableDeliveryOnly,
        }
      );

      // Single authoritative persistence call — no racing duplicate saveSettingsToDB call
      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(gatewayPatch));
      } else {
        await saveSettingsToDB({ ...settings, ...gatewayPatch });
      }

      setLastSavedAt(savedAtIso);

      if (onRecordAudit) {
        onRecordAudit(
          'Payment Gateways Updated',
          'settings',
          'payment-gateways',
          `Staff updated payment methods: ${customGateways
            .map((g) => `${g.name}: ${maskGatewayAccountNumber(g.accountNumber)} (${g.accountType})`)
            .join(', ')}.`
        );
      }

      triggerWhatsAppEvent({
        event: 'payment_number_updated',
        paymentUpdate: {
          gateway: customGateways.map((g) => `${g.name} (${g.accountType})`).join(', '),
          newNumber: customGateways.map((g) => `${g.name}: ${g.accountNumber}`).join(' | '),
          instructions: customNotice || 'Payment accounts updated by staff',
        },
      }).catch((waErr) => {
        console.warn('[WhatsApp Payment Gateway Security Alert Warning]:', waErr);
      });

      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err) {
      console.error('Failed to save payment gateways:', err);
      setSaveSuccess(false);
      setSaveError(
        t(
          'পেমেন্ট গেটওয়ে সেটিংস সেভ করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।',
          'Failed to save payment gateway settings. Please try again.'
        )
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenAddModal = (preset?: (typeof PRESET_METHODS)[0]) => {
    setEditingGatewayId(null);
    setFormPayverifyLocked(false);
    if (preset) {
      setFormName(preset.name);
      setFormAccountNumber(preset.accountNumber);
      setFormAccountHolderName('');
      setFormAccountType(preset.accountType);
      setFormTxType(preset.txType);
      setFormAssignedTo(preset.assignedTo);
      setFormInstructions(preset.instructions);
    } else {
      setFormName('');
      setFormAccountNumber('');
      setFormAccountHolderName('');
      setFormAccountType('Personal');
      setFormTxType('Send Money');
      setFormAssignedTo('all');
      setFormInstructions(
        'Complete payment using details above and enter your Transaction ID (TrxID) below.'
      );
    }
    setFormIsEnabled(true);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (gw: EffectivePaymentGatewayConfig) => {
    setEditingGatewayId(gw.id);
    setFormPayverifyLocked(Boolean(gw.payverifyLocked));
    setFormName(gw.name);
    setFormAccountNumber(gw.accountNumber);
    setFormAccountHolderName(gw.accountHolderName || '');
    setFormAccountType(gw.accountType);
    setFormTxType(gw.txType);
    setFormAssignedTo(gw.assignedTo || 'all');
    setFormInstructions(gw.instructions);
    setFormIsEnabled(gw.isEnabled);
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) {
      setFormError(t('পেমেন্ট মেথডের নাম আবশ্যক', 'Payment Method Name is required'));
      return;
    }
    if (!formPayverifyLocked && !formAccountNumber.trim()) {
      setFormError(t('অ্যাকাউন্ট নম্বর আবশ্যক', 'Account Number is required'));
      return;
    }

    const trimmedHolder = formAccountHolderName.trim();
    let nextGateways: PaymentGatewayConfig[];
    if (editingGatewayId) {
      const existsInManual = gateways.some((g) => g.id === editingGatewayId);
      if (existsInManual) {
        nextGateways = gateways.map((g) => {
          if (g.id !== editingGatewayId) return g;
          const updated: PaymentGatewayConfig = {
            ...g,
            name: formName.trim(),
            // Never overwrite stored manual accountNumber with PayVerify synced number while locked
            accountNumber: formPayverifyLocked ? g.accountNumber : formAccountNumber.trim(),
            accountType: formAccountType,
            txType: formTxType,
            assignedTo: formAssignedTo,
            instructions: formInstructions.trim(),
            isEnabled: formIsEnabled,
          };
          if (trimmedHolder) {
            updated.accountHolderName = trimmedHolder;
          } else {
            delete updated.accountHolderName;
          }
          return updated;
        });
      } else {
        // Gateway was auto-added from PayVerify; store non-number preferences cleanly without overwriting manual copy
        const prefEntry: PaymentGatewayConfig = {
          id: editingGatewayId,
          name: formName.trim(),
          accountNumber: '',
          accountType: formAccountType,
          txType: formTxType,
          assignedTo: formAssignedTo,
          instructions: formInstructions.trim(),
          isEnabled: formIsEnabled,
          ...(trimmedHolder ? { accountHolderName: trimmedHolder } : {}),
        };
        nextGateways = [...gateways, prefEntry];
      }
    } else {
      const newId =
        formName.toLowerCase().replace(/[^a-z0-9]/g, '-') + '-' + Date.now().toString().slice(-4);
      const newGateway: PaymentGatewayConfig = {
        id: newId,
        name: formName.trim(),
        accountNumber: formAccountNumber.trim(),
        accountType: formAccountType,
        txType: formTxType,
        assignedTo: formAssignedTo,
        instructions: formInstructions.trim(),
        isEnabled: formIsEnabled,
        isCustom: true,
        ...(trimmedHolder ? { accountHolderName: trimmedHolder } : {}),
      };
      nextGateways = [...gateways, newGateway];
    }

    setGateways(nextGateways);
    setIsModalOpen(false);
    await persistSettings(nextGateways);
  };

  const confirmDeleteGateway = async () => {
    if (!pendingDeleteGateway) return;
    const { id } = pendingDeleteGateway;
    setPendingDeleteGateway(null);
    const nextGateways = gateways.filter((g) => g.id !== id);
    setGateways(nextGateways);
    await persistSettings(nextGateways);
  };

  const handleToggleGateway = async (id: string) => {
    const exists = gateways.some((g) => g.id === id);
    const nextGateways = exists
      ? gateways.map((g) => (g.id === id ? { ...g, isEnabled: !g.isEnabled } : g))
      : gateways;
    setGateways(nextGateways);
    await persistSettings(nextGateways);
  };

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await persistSettings(gateways);
  };

  const toggleRevealNumber = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  // Brand identity stays small: thin top brand strip + small icon chip ONLY
  const getProviderBrand = (id: string, name: string) => {
    const lower = (id + ' ' + name).toLowerCase();
    if (lower.includes('bkash')) {
      return {
        stripColor: '#E2136E',
        chipBg: 'bg-pink-50 dark:bg-pink-950/50 border-pink-200 dark:border-pink-800/60',
        iconColor: 'text-[#E2136E] dark:text-pink-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('nagad')) {
      return {
        stripColor: '#F97316',
        chipBg: 'bg-orange-50 dark:bg-orange-950/50 border-orange-200 dark:border-orange-800/60',
        iconColor: 'text-[#F97316] dark:text-orange-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('rocket')) {
      return {
        stripColor: '#7C3AED',
        chipBg: 'bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800/60',
        iconColor: 'text-[#7C3AED] dark:text-purple-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('upay')) {
      return {
        stripColor: '#D97706',
        chipBg: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60',
        iconColor: 'text-amber-600 dark:text-amber-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('visa') || lower.includes('master') || lower.includes('card')) {
      return {
        stripColor: '#2563EB',
        chipBg: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/60',
        iconColor: 'text-blue-600 dark:text-blue-400',
        icon: CreditCard,
      };
    }
    if (lower.includes('bank') || lower.includes('cellfin') || lower.includes('islamic')) {
      return {
        stripColor: '#0F766E',
        chipBg: 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800/60',
        iconColor: 'text-[#0F766E] dark:text-teal-400',
        icon: Building,
      };
    }
    return {
      stripColor: '#0F766E',
      chipBg: 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800/60',
      iconColor: 'text-[#0F766E] dark:text-teal-400',
      icon: CreditCard,
    };
  };

  const getAssignedLabel = (assigned?: PaymentAssignedCategory) => {
    switch (assigned) {
      case 'full':
        return {
          label: t('শুধু সম্পূর্ণ অগ্রিম', 'Full Payment Only'),
          bg: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
        };
      case 'delivery_only':
        return {
          label: t('শুধু ডেলিভারি চার্জ', 'Delivery Charge Only'),
          bg: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800',
        };
      case 'cod':
        return {
          label: t('শুধু ক্যাশ অন ডেলিভারি', 'COD Only'),
          bg: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700',
        };
      case 'all':
      default:
        return {
          label: t('সব চেকআউটে দৃশ্যমান', 'All Checkouts'),
          bg: 'bg-teal-50 dark:bg-teal-950/40 text-[#0F766E] dark:text-teal-300 border-teal-200 dark:border-teal-800',
        };
    }
  };

  const getAccountNumberFieldLabel = (accountType: string) => {
    const lower = String(accountType || '').toLowerCase();
    if (lower === 'card') return t('কার্ড নম্বর', 'Card Number');
    if (lower === 'bank') return t('অ্যাকাউন্ট / IBAN নম্বর', 'Account / IBAN Number');
    return t('অ্যাকাউন্ট নম্বর', 'Account Number');
  };

  const getAccountTypeDisplayLabel = (accountType: string) => {
    const lower = String(accountType || '').toLowerCase();
    if (!isBn) return accountType;
    if (lower === 'personal') return 'পার্সোনাল';
    if (lower === 'merchant') return 'মার্চেন্ট';
    if (lower === 'agent') return 'এজেন্ট';
    if (lower === 'card') return 'কার্ড';
    if (lower === 'bank') return 'ব্যাংক';
    return accountType;
  };

  const getTxTypeDisplayLabel = (txType: string) => {
    const lower = String(txType || '').toLowerCase();
    if (!isBn) return txType;
    if (lower === 'send money') return 'সেন্ড মানি';
    if (lower === 'payment') return 'পেমেন্ট';
    if (lower === 'cash out') return 'ক্যাশ আউট';
    if (lower === 'card payment') return 'কার্ড পেমেন্ট';
    if (lower === 'bank transfer') return 'ব্যাংক ট্রান্সফার';
    return txType;
  };

  const effectiveGateways = useMemo(
    () => resolveEffectivePaymentGateways(gateways, payverifyState),
    [gateways, payverifyState]
  );

  const activeGateways = useMemo(
    () => effectiveGateways.filter((g) => g.isEnabled !== false && (!g.payverifySynced || g.payverifyHasNumber)),
    [effectiveGateways]
  );
  const disabledGateways = useMemo(
    () => effectiveGateways.filter((g) => g.isEnabled === false || (g.payverifySynced && !g.payverifyHasNumber)),
    [effectiveGateways]
  );

  const accountTypeSlices = useMemo(() => buildAccountTypeSplitSlices(effectiveGateways), [effectiveGateways]);
  const scopeSummary = useMemo(() => summarizeGatewayScopes(effectiveGateways), [effectiveGateways]);
  const collectionsSummary = useMemo(
    () => computeCollectionsByGateway(effectiveGateways, orders, enableCod),
    [effectiveGateways, orders, enableCod]
  );
  const advanceSummary = useMemo(
    () => computeAdvanceCollectionsByGateway(effectiveGateways, orders),
    [effectiveGateways, orders]
  );

  // Configured gateway names for Full Advance Payment description (lists ONLY configured methods)
  const configuredGatewayNames = useMemo(() => {
    const list = (activeGateways.length > 0 ? activeGateways : effectiveGateways)
      .map((g) => g.name.trim())
      .filter(Boolean);
    return list.length > 0 ? list.join(', ') : 'bKash, Nagad, Rocket';
  }, [activeGateways, effectiveGateways]);

  const formattedSavedAt = useMemo(() => formatSavedTimestamp(lastSavedAt, isBn), [lastSavedAt, isBn]);
  const formattedPvSyncedAt = useMemo(
    () => formatPayVerifySyncTimestamp(payverifyState?.lastSyncedAt, isBn),
    [payverifyState?.lastSyncedAt, isBn]
  );

  // ONE source of truth for the PayVerify badge: admin sync-state, the
  // public numbers endpoint and the Integrations summary all read the same
  // Worker meta. If any says Connected, this card says Connected — never
  // contradict Integrations.
  const payverifySummaryRow = onlineHubGateways.find((g) => g.id === 'payverify');
  const payverifyConnected = Boolean(
    payverifyState?.connected ||
      (payverifySummaryRow && payverifySummaryRow.status === 'connected' && !payverifySummaryRow.disconnected)
  );
  const payverifyChecking = payverifyStatusLoading && !payverifyConnected && !payverifyState;

  // Donut SVG geometry (C2)
  const donutSize = 152;
  const strokeWidth = 20;
  const radius = (donutSize - strokeWidth * 2) / 2 + 4;
  const center = donutSize / 2;
  const circumference = 2 * Math.PI * radius;
  const totalGatewaysCount = effectiveGateways.length;

  let cumulativeOffset = 0;
  const donutSegments = accountTypeSlices.map((slice, idx) => {
    const ratio = totalGatewaysCount > 0 ? slice.value / totalGatewaysCount : 0;
    const dashLen = Math.max(0, ratio * circumference);
    const offset = cumulativeOffset;
    cumulativeOffset += dashLen;
    return {
      ...slice,
      idx,
      dashArray: `${Math.max(dashLen - 1.5, 0)} ${circumference}`,
      dashOffset: -offset,
    };
  });
  const hoveredSlice = hoveredDonutIdx !== null ? donutSegments[hoveredDonutIdx] : null;

  const renderGatewayCard = (gw: EffectivePaymentGatewayConfig) => {
    const brand = getProviderBrand(gw.id, gw.name);
    const IconComponent = brand.icon;
    const assignedInfo = getAssignedLabel(gw.assignedTo);
    const isRevealed = Boolean(revealedIds[gw.id]);
    const hasPvMissingNumber = Boolean(gw.payverifySynced && gw.payverifyHasNumber === false);
    const hasSavedNumber = !hasPvMissingNumber && Boolean(String(gw.accountNumber || '').trim());
    const displayNumber = hasPvMissingNumber
      ? ''
      : isRevealed
        ? gw.accountNumber || '—'
        : maskGatewayAccountNumber(gw.accountNumber);
    const showMobileWarning = !hasPvMissingNumber && hasNonStandardBDMobileWarning(gw);
    const completeness = evaluateGatewayCompleteness(gw);

    return (
      <div
        key={gw.id}
        data-testid={`pg-card-${gw.id}`}
        className={`bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 shadow-xs overflow-hidden flex flex-col justify-between transition-all hover:shadow-sm min-w-0 ${
          !gw.isEnabled ? 'opacity-90' : ''
        }`}
      >
        {/* Thin Brand Strip */}
        <div className="h-1 w-full" style={{ backgroundColor: brand.stripColor }} />

        {/* Card Header */}
        <div className="px-4 py-3 bg-slate-50/70 dark:bg-slate-800/50 border-b border-[#EAE0C8]/70 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {gw.payverifyMethodKey ? (
              <IntegrationLogo id={gw.payverifyMethodKey} size="sm" />
            ) : (
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${brand.chipBg}`}
              >
                <IconComponent className={`w-4 h-4 ${brand.iconColor}`} />
              </div>
            )}
            <div className="min-w-0">
              <span className="text-sm font-bold text-slate-900 dark:text-white truncate block">
                {gw.name}
              </span>
              {gw.payverifySynced && (
                <span className="text-[10px] font-bold text-[#0F766E] dark:text-teal-300 flex items-center gap-1">
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>{t('PayVerify থেকে নেওয়া', 'Synced from PayVerify')}</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!hasPvMissingNumber && (
              <button
                type="button"
                onClick={() => handleToggleGateway(gw.id)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
                  gw.isEnabled
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                    : 'bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800 hover:bg-rose-100'
                }`}
              >
                {gw.isEnabled ? t('সক্রিয়', 'Enabled') : t('নিষ্ক্রিয়', 'Disabled')}
              </button>
            )}

            <button
              type="button"
              data-testid={`pg-edit-${gw.id}`}
              onClick={() => handleOpenEditModal(gw)}
              className="px-2 py-1 text-slate-700 dark:text-slate-200 hover:text-[#0F766E] dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1 text-[11px] font-bold"
              aria-label={t('মেথড এডিট করুন', 'Edit payment method')}
              title={t('মেথড এডিট করুন', 'Edit payment method')}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{t('এডিট', 'Edit')}</span>
            </button>

            {!gw.payverifySynced && (
              <button
                type="button"
                onClick={() => setPendingDeleteGateway({ id: gw.id, name: gw.name })}
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                aria-label={t('মেথড মুছুন', 'Delete payment method')}
                title={t('মেথড মুছুন', 'Delete payment method')}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Card Body */}
        <div className="p-4 space-y-3 flex-1 text-xs min-w-0">
          {/* Status Badges Row: Visibility + Completeness */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('চেকআউট দৃশ্যমানতা', 'Checkout Visibility')}
              </span>
              <span
                className={`inline-block px-2.5 py-0.5 rounded-lg text-[11px] font-bold border ${assignedInfo.bg}`}
              >
                {hasPvMissingNumber
                  ? t('চেকআউটে বন্ধ আছে', 'Hidden at Checkout')
                  : assignedInfo.label}
              </span>
            </div>

            <div className="text-right">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('সেটআপ অবস্থা', 'Setup')}
              </span>
              <span
                data-testid={`pg-status-${gw.id}`}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold border ${
                  hasPvMissingNumber
                    ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    : hasSavedNumber && completeness.isComplete
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                }`}
              >
                {hasPvMissingNumber ? (
                  t('নম্বর নেই', 'No Number')
                ) : hasSavedNumber ? (
                  <>
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{t('সেট করা আছে', 'Configured')}</span>
                  </>
                ) : (
                  t('অসম্পূর্ণ', 'Incomplete')
                )}
              </span>
            </div>
          </div>

          {/* Account Number (Locked & Masked by default with Reveal/Hide and Edit) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                {getAccountNumberFieldLabel(gw.accountType)}
              </span>
              {gw.payverifySynced && (
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  {t('সর্বশেষ সিঙ্ক:', 'Synced:')} {formattedPvSyncedAt}
                </span>
              )}
            </div>

            {hasPvMissingNumber ? (
              <div className="px-3 py-2 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 text-xs font-semibold flex items-center justify-between gap-2">
                <span>{t('PayVerify-তে নম্বর সেট করা হয়নি', 'No number set in PayVerify')}</span>
                {payverifyState?.accountUrl && (
                  <a
                    href={payverifyState.accountUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F766E] dark:text-teal-300 hover:underline shrink-0"
                  >
                    <span>PayVerify</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800/80 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <p
                    data-testid={`pg-number-${gw.id}`}
                    className="font-mono font-bold text-slate-900 dark:text-slate-100 text-sm tracking-wide truncate"
                  >
                    {displayNumber}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    data-testid={`pg-reveal-${gw.id}`}
                    onClick={() => toggleRevealNumber(gw.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[#0F766E] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/60 transition-colors cursor-pointer shrink-0"
                    aria-label={isRevealed ? t('নম্বর লুকান', 'Hide number') : t('নম্বর দেখুন', 'Reveal number')}
                  >
                    {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{isRevealed ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}</span>
                  </button>
                  {gw.payverifyLocked && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border border-teal-200 dark:border-teal-800 shrink-0">
                      <Lock className="w-3 h-3" />
                      <span>PayVerify</span>
                    </span>
                  )}
                </div>
              </div>
            )}

            {gw.payverifyLocked && !hasPvMissingNumber && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                <span>{t('নম্বর বদলাতে PayVerify-তে যান', 'Change this number in PayVerify')}</span>
                {payverifyState?.accountUrl && (
                  <a
                    href={payverifyState.accountUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-[#0F766E] dark:text-teal-300 hover:underline shrink-0"
                  >
                    <span>PayVerify</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}

            {showMobileWarning && (
              <div className="mt-1.5 flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-medium leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {t(
                    'নম্বরটি যাচাই করুন — সাধারণ ১১-সংখ্যার মোবাইল নম্বর নয়',
                    'Verify number — not a standard 11-digit mobile number'
                  )}
                </span>
              </div>
            )}
          </div>

          {/* Optional Account Holder Name (omitted when empty) */}
          {gw.accountHolderName && gw.accountHolderName.trim() !== '' && (
            <div>
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-0.5">
                {t('অ্যাকাউন্ট হোল্ডার', 'Account Holder')}
              </span>
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 break-words">
                {gw.accountHolderName}
              </p>
            </div>
          )}

          {/* Account Type & Transaction Type Tags */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
              {t('লেনদেনের ধরন:', 'Transaction:')} {getTxTypeDisplayLabel(gw.txType)}
            </span>
            <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
              {t('অ্যাকাউন্ট:', 'Account:')} {getAccountTypeDisplayLabel(gw.accountType)}
            </span>
          </div>

          {/* Advance Collected on Gateway Card */}
          <div
            data-testid={`pg-advance-${gw.id}`}
            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#FFF9EC] dark:bg-slate-800/70 border border-[#EAE0C8] dark:border-slate-700"
          >
            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              {t('অগ্রিম পাওয়া:', 'Advance Collected:')}
            </span>
            <span className="text-[11px] font-extrabold text-[#0F766E] dark:text-teal-300 tabular-nums">
              {formatPgCurrency(advanceSummary[gw.id]?.advanceAmount || 0, isBn)}
              {' · '}
              {isBn
                ? `${formatPgDigits(advanceSummary[gw.id]?.ordersCount || 0, true)}টি`
                : `${advanceSummary[gw.id]?.ordersCount || 0}`}
            </span>
          </div>

          {/* Customer Instructions */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 block mb-1">
              {t(
                'ক্রেতার জন্য নির্দেশনা — চেকআউট পেজে দেখানো হয়',
                'Customer instructions — shown on the checkout page'
              )}
            </span>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3 break-words">
              {gw.instructions || '—'}
            </p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="bg-[#FFF9EC] dark:bg-slate-950/60 rounded-3xl border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 space-y-5 min-w-0 max-w-full overflow-x-hidden">
      {/* Header Card (Single Deep Teal Save Button, Clean Header) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-[#EAE0C8] dark:border-slate-800 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
              {t('পেমেন্ট গেটওয়ে ও মেথড সেটিংস', 'Payment Gateways & Methods Settings')}
            </h2>
          </div>

          {formattedSavedAt && (
            <div
              data-testid="pg-last-saved-line"
              className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400"
            >
              <Clock className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>
                {t('সর্বশেষ সেভ:', 'Last saved:')} {formattedSavedAt}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0 w-full lg:w-auto">
          <button
            type="button"
            onClick={() => handleOpenAddModal()}
            className="px-3.5 py-2.5 rounded-xl border border-[#0F766E] dark:border-teal-500 bg-white dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{t('পেমেন্ট মেথড যোগ করুন', 'Add Payment Method')}</span>
          </button>

          <button
            type="button"
            data-testid="pg-save-all-btn"
            onClick={() => handleSave()}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] active:bg-[#0B554F] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {isSaving ? (
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Save className="w-4 h-4 shrink-0" />
            )}
            <span>{t('সব পেমেন্ট সেটিংস সেভ করুন', 'Save All Payment Settings')}</span>
          </button>
        </div>
      </div>

      {saveSuccess && (
        <div
          data-testid="pg-save-success-banner"
          className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-center gap-3 text-xs font-bold text-emerald-800 dark:text-emerald-300 shadow-xs"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <p className="text-xs sm:text-sm font-bold text-emerald-900 dark:text-emerald-200">
            {t('পেমেন্ট গেটওয়ে সেটিংস সফলভাবে সেভ হয়েছে।', 'Payment gateway settings saved successfully.')}
          </p>
        </div>
      )}

      {saveError && (
        <div
          data-testid="pg-save-error-banner"
          className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-2xl flex items-center gap-3 text-xs font-bold text-rose-800 dark:text-rose-300 shadow-xs"
        >
          <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <p className="text-xs sm:text-sm font-bold text-rose-900 dark:text-rose-200">
            {saveError}
          </p>
        </div>
      )}

      {/* PayVerify Single Source of Truth Sync Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-[#EAE0C8] dark:border-slate-800 shadow-xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id="payverify" size="sm" />
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  PayVerify
                </h3>
                <span
                  data-testid="payverify-connection-badge"
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    payverifyConnected
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {payverifyConnected
                    ? t('সংযুক্ত', 'Connected')
                    : payverifyChecking
                      ? t('যাচাই হচ্ছে...', 'Checking...')
                      : t('বিচ্ছিন্ন', 'Not Connected')}
                </span>
                {payverifyConnected && payverifyState?.storeName && (
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">
                    · {payverifyState.storeName}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {payverifyConnected
                  ? `${t('সর্বশেষ সিঙ্ক:', 'Last synced:')} ${formattedPvSyncedAt}`
                  : t(
                      'PayVerify সংযুক্ত করলে রিসিভিং নম্বর স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।',
                      'Connect PayVerify in Integrations to sync receiving numbers automatically.'
                    )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {payverifyConnected && (
              <button
                type="button"
                onClick={handleManualPayverifySync}
                disabled={isSyncingPayverify}
                className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPayverify ? 'animate-spin' : ''}`} />
                <span>{t('এখনই সিঙ্ক করুন', 'Sync Now')}</span>
              </button>
            )}

            {payverifyConnected && payverifyState?.accountUrl && (
              <a
                href={payverifyState.accountUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <span>{t('PayVerify-তে যান', 'Open PayVerify')}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}

            {onNavigateToIntegration && (
              <button
                type="button"
                onClick={onNavigateToIntegration}
                className="px-3 py-2 rounded-xl border border-[#0F766E]/30 dark:border-teal-700 bg-teal-50/60 dark:bg-teal-950/30 hover:bg-teal-100/70 text-[#0F766E] dark:text-teal-300 text-xs font-bold cursor-pointer transition-colors"
              >
                {t('ইন্টিগ্রেশন ট্যাব', 'Integrations Tab')}
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{t('পেমেন্ট সেশন কোথায় খুলবে?', 'Where should the payment session open?')}</p>
          <div className="grid sm:grid-cols-2 gap-2">
            {([
              { mode: 'onsite' as PayVerifyCheckoutMode, title: t('নিজের সাইটে', 'On this site'), desc: t('Checkout-এর ভিতরেই PayVerify ডায়ালগ আসবে', 'PayVerify dialog inside checkout') },
              { mode: 'hosted' as PayVerifyCheckoutMode, title: t('PayVerify পেজে', 'PayVerify page'), desc: t('PayVerify payment page-এ যাবে — শুধু PayVerify store-এ configured methods দেখাবে', 'Goes to the PayVerify payment page — only methods configured in the PayVerify store will show') },
            ]).map((opt) => {
              const selected = (payverifyState?.checkoutMode || 'onsite') === opt.mode;
              return (
                <button key={opt.mode} type="button" disabled={isSavingPayverifyMode} onClick={() => handlePayverifyModeChange(opt.mode)} className={`text-left p-3 rounded-xl border transition-colors cursor-pointer disabled:opacity-60 ${selected ? 'border-[#0F766E] bg-teal-50 dark:bg-teal-950/40 ring-1 ring-[#0F766E]' : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-[#0F766E]/50'}`}>
                  <span className="flex items-center justify-between gap-2 text-xs font-bold text-slate-900 dark:text-white">{opt.title}{selected && <CheckCircle2 className="w-4 h-4 text-[#0F766E]" />}</span>
                  <span className="block mt-1 text-[11px] leading-snug text-slate-600 dark:text-slate-400">{opt.desc}</span>
                </button>
              );
            })}
          </div>
          {!payverifyConnected && <p className="text-[11px] text-slate-500">{t('PayVerify connected না থাকলে default bKash/Nagad নম্বরই দেখাবে; mode connected হলেই কার্যকর হবে।', 'While PayVerify is disconnected the default bKash/Nagad numbers show; this mode applies once connected.')}</p>}
        </div>


        <div className="space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{t('Webhook (পেমেন্টের খবর)', 'Webhook (payment notification)')} {payverifyState?.webhookConfigured ? <span className="text-emerald-600">· {t('সেট করা আছে', 'Configured')}</span> : <span className="text-amber-600">· {t('সেট করা হয়নি', 'Not set')}</span>}</p>
          {payverifyState?.webhookUrl && (
            <div className="flex gap-2">
              <input readOnly value={payverifyState.webhookUrl} className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-300" />
              <button type="button" onClick={() => { navigator.clipboard?.writeText(payverifyState.webhookUrl || ''); setPayverifySyncFeedback(t('Webhook URL কপি হয়েছে।', 'Webhook URL copied.')); }} className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer">{t('কপি', 'Copy')}</button>
            </div>
          )}
          <div className="flex gap-2">
            <input type="password" autoComplete="new-password" value={payverifyWebhookSecret} onChange={(e) => setPayverifyWebhookSecret(e.target.value)} placeholder={t('PayVerify store-এর Webhook Secret বসান', 'Paste the PayVerify store Webhook Secret')} className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100" />
            <button type="button" disabled={isSavingPayverifyWebhook || payverifyWebhookSecret.trim().length < 16} onClick={handleSavePayverifyWebhook} className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-50">{t('সেভ', 'Save')}</button>
          </div>
          <p className="text-[11px] text-slate-500">{t('PayVerify store-এ এই URL আর একই secret বসালে পেমেন্টের খবর সরাসরি এখানে আসবে।', 'Set this URL and the same secret in the PayVerify store so payment notifications arrive here directly.')}</p>
        </div>

        {payverifyConnected && payverifyState?.stale && (
          <div className="p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              {payverifyState.errorMessageBn ||
                t(
                  `PayVerify সার্ভারের সাথে সংযোগ নেই — সর্বশেষ সিঙ্ক: ${formattedPvSyncedAt}`,
                  `PayVerify unreachable — showing last sync: ${formattedPvSyncedAt}`
                )}
            </span>
          </div>
        )}

        {payverifySyncFeedback && !payverifyState?.stale && (
          <div className="p-2.5 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{payverifySyncFeedback}</span>
          </div>
        )}
      </div>

      {/* Online Payment Gateways API Status (from Integration Hub) */}
      {(onlineHubGateways.length > 0 || onNavigateToIntegration) && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-[#EAE0C8] dark:border-slate-800 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('অনলাইন পেমেন্ট গেটওয়ে সংযোগ', 'Online Payment Gateways API Connection')}
              </h3>
            </div>
            {onNavigateToIntegration && (
              <button
                type="button"
                onClick={onNavigateToIntegration}
                className="px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer transition-colors"
              >
                {t('ইন্টিগ্রেশনে ম্যানেজ করুন', 'Manage in SYSTEM Integrations')}
              </button>
            )}
          </div>
          {onlineHubGateways.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {onlineHubGateways.map((gw) => {
                const isConnected =
                  (gw.status === 'connected' && !gw.disconnected) ||
                  (gw.id === 'payverify' && payverifyConnected);
                const isPartial = gw.status === 'partial' && !gw.disconnected;
                return (
                  <div
                    key={gw.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-2.5 space-y-1 min-w-0"
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      {gw.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                          gw.disconnected && !isConnected
                            ? 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-600'
                            : isConnected
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : isPartial
                                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {gw.disconnected && !isConnected
                          ? t('বিচ্ছিন্ন', 'Disconnected')
                          : isConnected
                            ? t('সংযুক্ত', 'Connected')
                            : isPartial
                              ? t('আংশিক', 'Partial')
                              : t('সংযুক্ত নয়', 'Not Connected')}
                      </span>
                      {isConnected && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 dark:bg-teal-950/50 text-[#0F766E] dark:text-teal-300 border border-teal-200 dark:border-teal-800">
                          {gw.environment === 'live' ? t('লাইভ', 'Live') : t('স্যান্ডবক্স', 'Sandbox')}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Overview & Health Analytics (C1 Status Summary, C2 Account Type Split Donut, C4 Collections by Gateway) */}
      <div className="bg-white/75 dark:bg-slate-900/70 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 overflow-hidden">
        <button
          type="button"
          onClick={() => setAnalyticsOpen((prev) => !prev)}
          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 text-left hover:bg-[#FFF9EC]/60 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <BarChart3 className="w-4 h-4 text-[#0F766E] dark:text-teal-400 shrink-0" />
            <span>{t('পেমেন্ট গেটওয়ে ওভারভিউ', 'Payment Gateways Overview')}</span>
          </span>
          {analyticsOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
          )}
        </button>

        {analyticsOpen && (
          <div className="p-4 sm:p-5 pt-1 space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* C1: Gateway Status Summary Strip/Card + Single Scope Line (Fix 3 / C3) */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between gap-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('গেটওয়ে স্ট্যাটাস সারসংক্ষেপ', 'Gateway Status Summary')}
                </h3>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 p-3">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block">
                      {t('মোট গেটওয়ে', 'Total')}
                    </span>
                    <span className="text-xl font-bold text-slate-900 dark:text-white tabular-nums mt-1 block">
                      {formatPgDigits(gateways.length, isBn)}
                    </span>
                  </div>

                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3">
                    <span className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 block">
                      {t('সক্রিয়', 'Enabled')}
                    </span>
                    <span className="text-xl font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-1 block">
                      {formatPgDigits(activeGateways.length, isBn)}
                    </span>
                  </div>

                  <div className="rounded-xl border border-rose-200/80 dark:border-rose-800/60 bg-rose-50/50 dark:bg-rose-950/30 p-3">
                    <span className="text-[11px] font-semibold text-rose-800 dark:text-rose-300 block">
                      {t('নিষ্ক্রিয়', 'Disabled')}
                    </span>
                    <span className="text-xl font-bold text-rose-700 dark:text-rose-300 tabular-nums mt-1 block">
                      {formatPgDigits(disabledGateways.length, isBn)}
                    </span>
                  </div>
                </div>

                {/* Single Scope Line (C3) */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                  <span>
                    {scopeSummary.allVisibleEverywhere
                      ? t('সব গেটওয়ে সব চেকআউটে দৃশ্যমান', 'All gateways are visible on all checkouts')
                      : isBn
                        ? `সব চেকআউটে ${formatPgDigits(scopeSummary.counts.all, true)}টি · শুধু সম্পূর্ণ অগ্রিমে ${formatPgDigits(scopeSummary.counts.full, true)}টি · শুধু ডেলিভারি চার্জে ${formatPgDigits(scopeSummary.counts.delivery_only, true)}টি · শুধু ক্যাশ অন ডেলিভারিতে ${formatPgDigits(scopeSummary.counts.cod, true)}টি`
                        : `All checkouts: ${scopeSummary.counts.all} · Full Payment: ${scopeSummary.counts.full} · Delivery Fee: ${scopeSummary.counts.delivery_only} · COD Only: ${scopeSummary.counts.cod}`}
                  </span>
                </div>
              </div>

              {/* C2: Improved Account Type Split Donut (Palette-only Deep Teal + Slate, no duplicate badge) */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                  {t('অ্যাকাউন্ট ধরন বিভাজন', 'Account Type Split')}
                </h3>

                {totalGatewaysCount === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {t('কোনো গেটওয়ে যুক্ত নেই', 'No gateways configured')}
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row items-center gap-4">
                    <div className="relative shrink-0" style={{ width: donutSize, height: donutSize }}>
                      <svg
                        width={donutSize}
                        height={donutSize}
                        viewBox={`0 0 ${donutSize} ${donutSize}`}
                        className="-rotate-90"
                      >
                        <circle
                          cx={center}
                          cy={center}
                          r={radius}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={strokeWidth}
                          className="text-slate-100 dark:text-slate-800"
                        />
                        {donutSegments.map((seg) => {
                          const isHovered = hoveredDonutIdx === seg.idx;
                          return (
                            <circle
                              key={seg.id}
                              cx={center}
                              cy={center}
                              r={radius}
                              fill="none"
                              stroke={seg.color}
                              strokeWidth={isHovered ? strokeWidth + 3 : strokeWidth}
                              strokeDasharray={seg.dashArray}
                              strokeDashoffset={seg.dashOffset}
                              strokeLinecap="butt"
                              onMouseEnter={() => setHoveredDonutIdx(seg.idx)}
                              onMouseLeave={() => setHoveredDonutIdx(null)}
                              className="transition-all duration-150"
                              style={{
                                opacity: hoveredDonutIdx !== null && !isHovered ? 0.55 : 1,
                              }}
                            />
                          );
                        })}
                      </svg>

                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
                        {hoveredSlice ? (
                          <>
                            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 truncate max-w-[92px]">
                              {getAccountTypeDisplayLabel(hoveredSlice.label)}
                            </span>
                            <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                              {formatPgDigits(hoveredSlice.value, isBn)} ({formatPgDigits(hoveredSlice.pct, isBn)}%)
                            </span>
                          </>
                        ) : (
                          <span className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                            {isBn
                              ? `${formatPgDigits(totalGatewaysCount, true)}টি অ্যাকাউন্ট`
                              : `${totalGatewaysCount} Accounts`}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="w-full flex-1 space-y-2">
                      {donutSegments.map((seg) => {
                        const isHovered = hoveredDonutIdx === seg.idx;
                        return (
                          <div
                            key={seg.id}
                            onMouseEnter={() => setHoveredDonutIdx(seg.idx)}
                            onMouseLeave={() => setHoveredDonutIdx(null)}
                            className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                              isHovered
                                ? 'bg-slate-100 dark:bg-slate-800'
                                : 'bg-slate-50/70 dark:bg-slate-800/40'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: seg.color }}
                              />
                              <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                                {getAccountTypeDisplayLabel(seg.label)}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 tabular-nums">
                              <span className="font-bold text-slate-900 dark:text-white">
                                {formatPgDigits(seg.value, isBn)}
                              </span>
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                ({formatPgDigits(seg.pct, isBn)}%)
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* C4: Compact Collections by Gateway Health Summary (COD listed separately) */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('গেটওয়ে অনুযায়ী সংগ্রহ সারসংক্ষেপ', 'Collections by Gateway')}
              </h3>

              {/* Desktop / Tablet Table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-2 pr-3 font-bold">{t('গেটওয়ে', 'Gateway')}</th>
                      <th className="py-2 px-3 font-bold">{t('অবস্থা', 'Status')}</th>
                      <th className="py-2 px-3 font-bold text-right">{t('অর্ডার সংখ্যা', 'Orders')}</th>
                      <th className="py-2 px-3 font-bold text-right">{t('অগ্রিম পাওয়া', 'Advance')}</th>
                      <th className="py-2 pl-3 font-bold text-right">{t('সংগৃহীত পরিমাণ', 'Amount Collected')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {collectionsSummary.rows.map((row) => (
                      <tr key={row.gatewayId}>
                        <td className="py-2.5 pr-3 font-bold text-slate-900 dark:text-white">
                          {row.name}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                              row.isEnabled
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                            }`}
                          >
                            {row.isEnabled ? t('সক্রিয়', 'Enabled') : t('নিষ্ক্রিয়', 'Disabled')}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          {formatPgDigits(row.ordersCount, isBn)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-[#0F766E] dark:text-teal-300 tabular-nums">
                          {formatPgCurrency(advanceSummary[row.gatewayId]?.advanceAmount || 0, isBn)}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                          {formatPgCurrency(row.amountCollected, isBn)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40">
                      <td className="py-2.5 pr-3 pl-2 font-bold text-slate-900 dark:text-white">
                        <span>{t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery (COD)')}</span>
                        <span className="ml-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                          {t('নন-গেটওয়ে মেথড', 'Non-gateway method')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                            collectionsSummary.codRow.isEnabled
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                              : 'bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                          }`}
                        >
                          {collectionsSummary.codRow.isEnabled
                            ? t('সক্রিয়', 'Enabled')
                            : t('নিষ্ক্রিয়', 'Disabled')}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                        {formatPgDigits(collectionsSummary.codRow.ordersCount, isBn)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        —
                      </td>
                      <td className="py-2.5 pl-3 pr-2 text-right font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatPgCurrency(collectionsSummary.codRow.amountCollected, isBn)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Mobile (<640px) Stacked Rows */}
              <div className="sm:hidden space-y-2">
                {collectionsSummary.rows.map((row) => (
                  <div
                    key={row.gatewayId}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/50 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 dark:text-white block truncate">
                        {row.name}
                      </span>
                      <span
                        className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          row.isEnabled
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                        }`}
                      >
                        {row.isEnabled ? t('সক্রিয়', 'Enabled') : t('নিষ্ক্রিয়', 'Disabled')}
                      </span>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <span className="text-xs font-bold text-slate-900 dark:text-white block">
                        {formatPgCurrency(row.amountCollected, isBn)}
                      </span>
                      <span className="text-[11px] font-semibold text-[#0F766E] dark:text-teal-300 block">
                        {t('অগ্রিম:', 'Adv:')}{' '}
                        {formatPgCurrency(advanceSummary[row.gatewayId]?.advanceAmount || 0, isBn)}
                      </span>
                      <span className="text-[11px] text-slate-600 dark:text-slate-400">
                        {isBn
                          ? `${formatPgDigits(row.ordersCount, true)}টি অর্ডার`
                          : `${row.ordersCount} orders`}
                      </span>
                    </div>
                  </div>
                ))}

                <div className="p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100/70 dark:bg-slate-800/80 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      {t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery (COD)')}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                        {t('নন-গেটওয়ে মেথড', 'Non-gateway method')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          collectionsSummary.codRow.isEnabled
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-rose-50/70 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                        }`}
                      >
                        {collectionsSummary.codRow.isEnabled
                          ? t('সক্রিয়', 'Enabled')
                          : t('নিষ্ক্রিয়', 'Disabled')}
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <span className="text-xs font-bold text-slate-900 dark:text-white block">
                      {formatPgCurrency(collectionsSummary.codRow.amountCollected, isBn)}
                    </span>
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      {isBn
                        ? `${formatPgDigits(collectionsSummary.codRow.ordersCount, true)}টি অর্ডার`
                        : `${collectionsSummary.codRow.ordersCount} orders`}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Quick Add Presets Row (Shows Added or Not Configured cleanly) */}
      <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 shadow-xs space-y-2.5">
        <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
          {t('দ্রুত প্রিসেট মেথড যোগ করুন', 'Quick Add Preset Methods')}
        </span>
        <div className="flex flex-wrap gap-2">
          {PRESET_METHODS.map((preset) => {
            const alreadyExists = gateways.some(
              (g) => g.name.toLowerCase() === preset.name.toLowerCase()
            );
            return (
              <button
                key={preset.name}
                type="button"
                onClick={() => handleOpenAddModal(preset)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 hover:border-[#0F766E] dark:hover:border-teal-500 hover:bg-teal-50/50 dark:hover:bg-teal-950/40 text-xs font-semibold text-slate-800 dark:text-slate-200 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 shrink-0" />
                <span>{preset.name}</span>
                {alreadyExists ? (
                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-50 dark:bg-emerald-950/70 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded">
                    {t('যুক্ত আছে', 'Added')}
                  </span>
                ) : (
                  <span className="text-[10px] text-slate-600 dark:text-slate-300 font-semibold bg-slate-200/70 dark:bg-slate-700 px-1.5 py-0.5 rounded">
                    {t('কনফিগার করা হয়নি', 'Not Configured')}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Checkout Payment Options Toggles */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 sm:p-5 border border-[#EAE0C8] dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t('পেমেন্ট অপশন (চেকআউট ও ল্যান্ডিং পেজ)', 'Payment Options (Checkout & Landing Pages)')}
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {/* 1. Cash on Delivery */}
          <label
            className={`p-4 rounded-xl border transition-colors cursor-pointer block ${
              enableCod
                ? 'bg-teal-50/45 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {t('১. ক্যাশ অন ডেলিভারি', '1. Cash on Delivery (COD)')}
              </span>
              <input
                type="checkbox"
                checked={enableCod}
                onChange={(e) => {
                  const val = e.target.checked;
                  setEnableCod(val);
                  persistSettings(
                    gateways,
                    val,
                    enableFullPayment,
                    enableDeliveryOnlyPayment,
                    paymentNotice
                  );
                }}
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
              />
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {t(
                'ক্রেতা পার্সেল হাতে পেয়ে ডেলিভারি রাইডারের কাছে সম্পূর্ণ টাকা পরিশোধ করবেন।',
                'Customer pays 100% of the order amount upon doorstep parcel delivery.'
              )}
            </p>
          </label>

          {/* 2. Delivery Charge Advance Only */}
          <label
            className={`p-4 rounded-xl border transition-colors cursor-pointer block ${
              enableDeliveryOnlyPayment
                ? 'bg-teal-50/45 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {t('২. শুধু ডেলিভারি চার্জ অগ্রিম', '2. Delivery Charge Advance Only')}
              </span>
              <input
                type="checkbox"
                checked={enableDeliveryOnlyPayment}
                onChange={(e) => {
                  const val = e.target.checked;
                  setEnableDeliveryOnlyPayment(val);
                  persistSettings(
                    gateways,
                    enableCod,
                    enableFullPayment,
                    val,
                    paymentNotice
                  );
                }}
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
              />
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {t(
                'ক্রেতা শুধু ডেলিভারি চার্জ অগ্রিম পরিশোধ করবেন এবং পণ্যের মূল্য ডেলিভারির সময় দেবেন।',
                'Customer pays only the delivery fee in advance, with product cost due upon delivery.'
              )}
            </p>
          </label>

          {/* 3. Full Advance Payment (lists ONLY configured methods) */}
          <label
            className={`p-4 rounded-xl border transition-colors cursor-pointer block ${
              enableFullPayment
                ? 'bg-teal-50/45 dark:bg-teal-950/30 border-teal-200 dark:border-teal-800'
                : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {t('৩. সম্পূর্ণ অগ্রিম পেমেন্ট', '3. Full Advance Payment')}
              </span>
              <input
                type="checkbox"
                checked={enableFullPayment}
                onChange={(e) => {
                  const val = e.target.checked;
                  setEnableFullPayment(val);
                  persistSettings(
                    gateways,
                    enableCod,
                    val,
                    enableDeliveryOnlyPayment,
                    paymentNotice
                  );
                }}
                className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer shrink-0"
              />
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              {isBn
                ? `ক্রেতা ${configuredGatewayNames}-এর মাধ্যমে মোট টাকার ১০০% অগ্রিম পরিশোধ করবেন।`
                : `Customer pays 100% total amount in advance using ${configuredGatewayNames}.`}
            </p>
          </label>
        </div>

        {/* Global checkout notice (Fix 8: dark slate readable contrast) */}
        <div className="pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <label
              htmlFor="general-payment-notice-input"
              className="block text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              {t(
                'ক্রেতাদের চেকআউট পেমেন্ট নোটিশ ও নির্দেশনা ব্যানার',
                'Customer Checkout Payment Notice / Instructions Banner'
              )}
            </label>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t(
                'চেকআউট পেজে ক্রেতাদের দেখানো হয়',
                'Shown to buyers on checkout page'
              )}
            </span>
          </div>
          <input
            id="general-payment-notice-input"
            type="text"
            value={paymentNotice}
            onChange={(e) => setPaymentNotice(e.target.value)}
            placeholder={t(
              'যেমন: অর্ডার বিলম্ব এড়াতে সঠিক TrxID ও প্রেরকের নম্বর দিন।',
              'e.g. Enter correct transaction ID and sender number to avoid order delays.'
            )}
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 focus:outline-hidden focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Active Payment Gateways Grid */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {isBn
            ? `সক্রিয় পেমেন্ট গেটওয়ে (${formatPgDigits(activeGateways.length, true)})`
            : `Active Payment Gateways (${activeGateways.length})`}
        </h3>

        {activeGateways.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 p-6 text-center text-xs text-slate-600 dark:text-slate-400">
            {t('কোনো সক্রিয় পেমেন্ট গেটওয়ে নেই।', 'No active payment gateways configured.')}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {activeGateways.map(renderGatewayCard)}
          </div>
        )}
      </div>

      {/* Disabled / Inactive Gateways Section — rendered ONLY when disabled gateways exist */}
      {disabledGateways.length > 0 && (
        <div className="space-y-3 pt-1">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {isBn
              ? `নিষ্ক্রিয় পেমেন্ট গেটওয়ে (${formatPgDigits(disabledGateways.length, true)})`
              : `Inactive Payment Gateways (${disabledGateways.length})`}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {disabledGateways.map(renderGatewayCard)}
          </div>
        </div>
      )}

      {/* ADD / EDIT PAYMENT METHOD MODAL */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsModalOpen(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl max-w-md sm:max-w-lg w-full max-h-[92vh] sm:max-h-[88vh] flex flex-col p-4 sm:p-5 shadow-2xl border border-[#EAE0C8] dark:border-slate-800 my-0 sm:my-auto">
            {/* Modal Header (No subtitle) */}
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                  {editingGatewayId
                    ? t('পেমেন্ট মেথড এডিট করুন', 'Edit Payment Method')
                    : t('পেমেন্ট মেথড যোগ করুন', 'Add Payment Method')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label={t('বন্ধ করুন', 'Close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-2.5 p-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-bold flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {/* Quick Auto-Fill Chips */}
            <div className="py-2.5 overflow-x-auto no-scrollbar flex items-center gap-1.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400 shrink-0 mr-1">
                {t('দ্রুত নির্বাচন:', 'Quick Fill:')}
              </span>
              {[
                { name: 'bKash Personal', type: 'Personal', tx: 'Send Money' },
                { name: 'Nagad Personal', type: 'Personal', tx: 'Send Money' },
                { name: 'Rocket Personal', type: 'Personal', tx: 'Send Money' },
                { name: 'Upay Personal', type: 'Personal', tx: 'Send Money' },
                { name: 'Visa / Mastercard', type: 'Card', tx: 'Card Payment' },
                { name: 'Bank Account', type: 'Bank', tx: 'Bank Transfer' },
              ].map((chip) => (
                <button
                  key={chip.name}
                  type="button"
                  onClick={() => {
                    setFormName(chip.name);
                    setFormAccountType(chip.type);
                    setFormTxType(chip.tx);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 hover:text-[#0F766E] dark:hover:text-teal-300 text-slate-700 dark:text-slate-200 text-[11px] font-semibold shrink-0 transition-colors cursor-pointer"
                >
                  {chip.name}
                </button>
              ))}
            </div>

            <form
              onSubmit={handleSaveModal}
              className="mt-3 space-y-3 text-xs overflow-y-auto flex-1 pr-0.5"
            >
              {/* Name & Account Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                    {t('পেমেন্ট মেথডের নাম', 'Payment Method Name')} *
                  </label>
                  <input
                    type="text"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={t('যেমন: bKash, Nagad', 'e.g. bKash, Nagad')}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-[#0F766E] bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                    {getAccountNumberFieldLabel(formAccountType)} {!formPayverifyLocked && '*'}
                  </label>
                  <input
                    type="text"
                    value={formAccountNumber}
                    onChange={(e) => {
                      if (!formPayverifyLocked) setFormAccountNumber(e.target.value);
                    }}
                    readOnly={formPayverifyLocked}
                    disabled={formPayverifyLocked}
                    placeholder={formPayverifyLocked ? t('PayVerify-তে সেট করা নেই', 'Not set in PayVerify') : '017XXXXXXXX'}
                    className={`w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden font-bold ${
                      formPayverifyLocked
                        ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 cursor-not-allowed'
                        : 'focus:border-[#0F766E] bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                    }`}
                    required={!formPayverifyLocked}
                  />
                  {formPayverifyLocked && (
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#0F766E] dark:text-teal-300 font-semibold">
                      <span>{t('নম্বর বদলাতে PayVerify-তে যান', 'Change this number in PayVerify')}</span>
                      {payverifyState?.accountUrl && (
                        <a
                          href={payverifyState.accountUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 hover:underline shrink-0"
                        >
                          <span>PayVerify</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Non-blocking mobile format warning inside modal when applicable */}
              {formAccountNumber.trim() !== '' &&
                isMobileMoneyGateway({
                  id: editingGatewayId || formName,
                  name: formName,
                  accountType: formAccountType,
                }) &&
                hasNonStandardBDMobileWarning({
                  id: editingGatewayId || formName,
                  name: formName,
                  accountType: formAccountType,
                  accountNumber: formAccountNumber,
                }) && (
                  <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>
                      {t(
                        'নম্বরটি যাচাই করুন — সাধারণ ১১-সংখ্যার মোবাইল নম্বর নয়',
                        'Verify number — not a standard 11-digit mobile number'
                      )}
                    </span>
                  </div>
                )}

              {/* Optional Account Holder Name */}
              <div>
                <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {t('অ্যাকাউন্ট হোল্ডারের নাম (ঐচ্ছিক)', 'Account Holder Name (Optional)')}
                </label>
                <input
                  type="text"
                  value={formAccountHolderName}
                  onChange={(e) => setFormAccountHolderName(e.target.value)}
                  placeholder={t('যেমন: KenaX BD Enterprise', 'e.g. KenaX BD Enterprise')}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-[#0F766E] bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium"
                />
              </div>

              {/* Where to Show on Checkout */}
              <div className="p-3 bg-teal-50/50 dark:bg-teal-950/25 rounded-xl border border-teal-200/70 dark:border-teal-800/60 space-y-2">
                <label className="block text-[11px] font-bold text-slate-900 dark:text-white">
                  {t('চেকআউটে কোথায় দেখাবে?', 'Where to Show on Checkout?')} *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: 'all' as PaymentAssignedCategory, label: t('সব চেকআউটে', 'All Checkouts') },
                    { value: 'full' as PaymentAssignedCategory, label: t('শুধু সম্পূর্ণ অগ্রিম', 'Full Payment Only') },
                    {
                      value: 'delivery_only' as PaymentAssignedCategory,
                      label: t('শুধু ডেলিভারি চার্জ', 'Delivery Charge Only'),
                    },
                    { value: 'cod' as PaymentAssignedCategory, label: t('শুধু ক্যাশ অন ডেলিভারি', 'COD Only') },
                  ].map((opt) => (
                    <label
                      key={opt.value}
                      className="flex items-center gap-2 p-2 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer hover:border-[#0F766E]"
                    >
                      <input
                        type="radio"
                        name="assignedTo"
                        value={opt.value}
                        checked={formAssignedTo === opt.value}
                        onChange={() => setFormAssignedTo(opt.value)}
                        className="accent-[#0F766E] w-3.5 h-3.5"
                      />
                      <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                        {opt.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Account Type & Transaction Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                    {t('অ্যাকাউন্টের ধরন', 'Account Type')}
                  </label>
                  <select
                    value={formAccountType}
                    onChange={(e) => setFormAccountType(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold focus:outline-hidden focus:border-[#0F766E]"
                  >
                    <option value="Personal">{t('পার্সোনাল', 'Personal')}</option>
                    <option value="Merchant">{t('মার্চেন্ট', 'Merchant')}</option>
                    <option value="Agent">{t('এজেন্ট', 'Agent')}</option>
                    <option value="Card">{t('কার্ড', 'Card')}</option>
                    <option value="Bank">{t('ব্যাংক অ্যাকাউন্ট', 'Bank Account')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                    {t('লেনদেনের ধরন', 'Transaction Type')}
                  </label>
                  <input
                    type="text"
                    value={formTxType}
                    onChange={(e) => setFormTxType(e.target.value)}
                    placeholder="Send Money"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold focus:outline-hidden focus:border-[#0F766E]"
                  />
                </div>
              </div>

              {/* Quick Transaction Type Tags */}
              <div className="flex flex-wrap gap-1.5">
                {['Send Money', 'Payment', 'Card Payment', 'Bank Transfer'].map((txOpt) => (
                  <button
                    key={txOpt}
                    type="button"
                    onClick={() => setFormTxType(txOpt)}
                    className={`px-2 py-1 text-[10px] rounded-lg font-bold transition-colors cursor-pointer ${
                      formTxType === txOpt
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {getTxTypeDisplayLabel(txOpt)}
                  </button>
                ))}
              </div>

              {/* Customer Instructions (Fix 7: clear admin help text) */}
              <div>
                <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {t(
                    'ক্রেতার জন্য নির্দেশনা — চেকআউট পেজে দেখানো হয়',
                    'Customer instructions — shown on the checkout page'
                  )}
                </label>
                <textarea
                  rows={2}
                  value={formInstructions}
                  onChange={(e) => setFormInstructions(e.target.value)}
                  placeholder={t(
                    'যেমন: এই নম্বরে টাকা পাঠিয়ে ট্রানজেকশন আইডি দিন।',
                    'e.g. Send Money to this account and provide your Transaction ID.'
                  )}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-[#0F766E] bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              {/* Status Toggle */}
              <label className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100 block">
                    {t('সক্রিয় অবস্থা', 'Active Status')}
                  </span>
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    {t('চেকআউটে প্রদর্শনের জন্য চালু রাখুন', 'Enable for checkout visibility')}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={formIsEnabled}
                  onChange={(e) => setFormIsEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                />
              </label>

              {/* Modal Action Buttons */}
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold text-white bg-[#0F766E] hover:bg-[#0D655E] rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {editingGatewayId
                      ? t('আপডেট করুন', 'Update Method')
                      : t('যোগ করুন', 'Add Method')}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IN-APP DELETE CONFIRMATION MODAL (replaces window.confirm) */}
      {pendingDeleteGateway && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteGateway(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-[#EAE0C8] dark:border-slate-800 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 flex items-center justify-center shrink-0">
                <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('পেমেন্ট মেথড মুছবেন?', 'Delete Payment Method?')}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 break-words">
                  {isBn
                    ? `আপনি কি "${pendingDeleteGateway.name}" পেমেন্ট মেথডটি মুছে ফেলতে চান?`
                    : `Are you sure you want to delete "${pendingDeleteGateway.name}"?`}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPendingDeleteGateway(null)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                onClick={confirmDeleteGateway}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 cursor-pointer"
              >
                {t('মুছে ফেলুন', 'Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
