import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  CreditCard,
  Smartphone,
  CheckCircle2,
  Save,
  AlertCircle,
  AlertTriangle,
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
  Lock,
  ExternalLink,
  MoreVertical,
  Copy,
  Link2,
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
  formatPgDigits,
  hasNonStandardBDMobileWarning,
  isMobileMoneyGateway,
  maskGatewayAccountNumber,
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
  onUpdateSettings,
  onRecordAudit,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';

  const [gateways, setGateways] = useState<PaymentGatewayConfig[]>(() => {
    if (Array.isArray(settings.paymentGateways) && settings.paymentGateways.length > 0) {
      return settings.paymentGateways.map((g) => ({ ...g }));
    }
    return DEFAULT_GATEWAYS.map((g) => ({ ...g }));
  });

  const savedMasterOptions = useMemo(
    () => resolveMasterPaymentOptions(settings),
    [
      settings.enableCod,
      settings.enableCOD,
      settings.enableFullPayment,
      settings.enableDeliveryOnlyPayment,
    ]
  );
  const savedNotice = useMemo(
    () => resolveLocalizedDefaultPaymentNotice(settings.paymentInstructionsNotice, isBn),
    [settings.paymentInstructionsNotice, isBn]
  );

  const [enableCod, setEnableCod] = useState<boolean>(savedMasterOptions.enableCod);
  const [enableFullPayment, setEnableFullPayment] = useState<boolean>(
    savedMasterOptions.enableFullPayment
  );
  const [enableDeliveryOnlyPayment, setEnableDeliveryOnlyPayment] = useState<boolean>(
    savedMasterOptions.enableDeliveryOnlyPayment
  );
  const [paymentNotice, setPaymentNotice] = useState<string>(savedNotice);
  const [lastSavedAt, setLastSavedAt] = useState<string | undefined>(
    settings.paymentGatewaysUpdatedAt
  );

  const savedOptionsKey = `${savedMasterOptions.enableCod}|${savedMasterOptions.enableFullPayment}|${savedMasterOptions.enableDeliveryOnlyPayment}|${String(
    settings.paymentInstructionsNotice ?? ''
  )}`;
  const prevSavedOptionsKeyRef = useRef<string>(savedOptionsKey);

  useEffect(() => {
    if (Array.isArray(settings.paymentGateways) && settings.paymentGateways.length > 0) {
      setGateways(settings.paymentGateways.map((g) => ({ ...g })));
    }
    if (settings.paymentGatewaysUpdatedAt !== undefined) {
      setLastSavedAt(settings.paymentGatewaysUpdatedAt);
    }
  }, [settings.paymentGateways, settings.paymentGatewaysUpdatedAt]);

  useEffect(() => {
    if (prevSavedOptionsKeyRef.current !== savedOptionsKey) {
      prevSavedOptionsKeyRef.current = savedOptionsKey;
      setEnableCod(savedMasterOptions.enableCod);
      setEnableFullPayment(savedMasterOptions.enableFullPayment);
      setEnableDeliveryOnlyPayment(savedMasterOptions.enableDeliveryOnlyPayment);
      setPaymentNotice(savedNotice);
    }
  }, [savedOptionsKey, savedMasterOptions, savedNotice]);

  // Also keep default notice localized when language changes and user hasn't edited it
  useEffect(() => {
    setPaymentNotice((curr) => {
      const trimmed = String(curr || '').trim();
      if (
        !trimmed ||
        trimmed === DEFAULT_PAYMENT_NOTICE_EN ||
        trimmed === DEFAULT_PAYMENT_NOTICE_BN
      ) {
        return savedNotice;
      }
      return curr;
    });
  }, [isBn, savedNotice]);

  const isPaymentOptionsDirty = useMemo(() => {
    return (
      enableCod !== savedMasterOptions.enableCod ||
      enableFullPayment !== savedMasterOptions.enableFullPayment ||
      enableDeliveryOnlyPayment !== savedMasterOptions.enableDeliveryOnlyPayment ||
      paymentNotice.trim() !== savedNotice.trim()
    );
  }, [
    enableCod,
    enableFullPayment,
    enableDeliveryOnlyPayment,
    paymentNotice,
    savedMasterOptions,
    savedNotice,
  ]);

  const handleResetPaymentOptions = () => {
    setEnableCod(savedMasterOptions.enableCod);
    setEnableFullPayment(savedMasterOptions.enableFullPayment);
    setEnableDeliveryOnlyPayment(savedMasterOptions.enableDeliveryOnlyPayment);
    setPaymentNotice(savedNotice);
  };

  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [expandedInstructionIds, setExpandedInstructionIds] = useState<Record<string, boolean>>({});
  const [webhookOpen, setWebhookOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const [webhookCopied, setWebhookCopied] = useState(false);

  // Silent summary read solely to keep PayVerify badge 100% consistent with Integrations
  const [payverifySummaryConnected, setPayverifySummaryConnected] = useState(false);
  const [payverifyState, setPayverifyState] = useState<PayVerifyPublicSyncState | null>(null);
  const [payverifyStatusLoading, setPayverifyStatusLoading] = useState(true);
  const [isSyncingPayverify, setIsSyncingPayverify] = useState(false);
  const [payverifySyncFeedback, setPayverifySyncFeedback] = useState<string | null>(null);
  const [isSavingPayverifyMode, setIsSavingPayverifyMode] = useState(false);
  const [payverifyWebhookSecret, setPayverifyWebhookSecret] = useState('');
  const [isSavingPayverifyWebhook, setIsSavingPayverifyWebhook] = useState(false);

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [moreMenuOpen]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetchIntegrationsSummary();
        if (active && Array.isArray(res?.integrations)) {
          const pvRow = res.integrations.find((item) => item.id === 'payverify');
          if (pvRow && pvRow.status === 'connected' && !pvRow.disconnected) {
            setPayverifySummaryConnected(true);
          } else if (pvRow && pvRow.disconnected) {
            setPayverifySummaryConnected(false);
          }
        }
      } catch {
        // Silent if non-super-admin or offline
      }

      try {
        let pv: PayVerifyPublicSyncState | null = null;
        try {
          pv = await fetchAdminPayVerifySyncState(true);
        } catch {
          pv = null;
        }
        if (!pv?.connected) {
          const pub = await fetchPublicPayVerifyNumbers(true).catch(() => null);
          if (pub?.connected) {
            pv = {
              ...pub,
              accountUrl: pv?.accountUrl || pub.accountUrl,
              checkoutMode: pv?.checkoutMode || pub.checkoutMode,
            };
          } else if (pub?.checkoutMode && pv && !pv.checkoutMode) {
            pv = { ...pv, checkoutMode: pub.checkoutMode };
          } else if (!pv && pub) {
            pv = pub;
          }
        }
        if (active && pv) {
          const next = pv;
          setPayverifyState((prev) =>
            prev?.connected && !next.connected ? { ...prev, stale: true } : next
          );
        }
      } catch {
        const pub = await fetchPublicPayVerifyNumbers(true).catch(() => null);
        if (active && pub) {
          setPayverifyState((prev) => (prev?.connected && !pub.connected ? prev : pub));
        }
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
          t('PayVerify থেকে সর্বশেষ নম্বর সিঙ্ক হয়েছে।', 'Synced latest numbers from PayVerify.')
        );
      }
      setTimeout(() => setPayverifySyncFeedback(null), 4000);
    } catch {
      setPayverifySyncFeedback(
        t('PayVerify সিঙ্ক করা যায়নি — আগের নম্বর দেখানো হচ্ছে।', 'Sync failed — showing saved numbers.')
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
      setPayverifyState((prev) => ({
        ...(prev || pv),
        ...pv,
        connected: Boolean(prev?.connected || pv.connected),
        methods: Object.keys(pv.methods || {}).length ? pv.methods : prev?.methods || {},
        checkoutMode: mode,
      }));
      setPayverifySyncFeedback(
        mode === 'hosted'
          ? t('PayVerify পেজ মোড সেভ হয়েছে।', 'PayVerify page mode saved.')
          : t('নিজের সাইট মোড সেভ হয়েছে।', 'On-site mode saved.')
      );
      setTimeout(() => setPayverifySyncFeedback(null), 3500);
    } catch {
      setPayverifySyncFeedback(t('মোড সেভ করা যায়নি।', 'Could not save mode.'));
    } finally {
      setIsSavingPayverifyMode(false);
    }
  };

  const handleSavePayverifyWebhook = async () => {
    if (isSavingPayverifyWebhook || payverifyWebhookSecret.trim().length < 16) return;
    setIsSavingPayverifyWebhook(true);
    setPayverifySyncFeedback(null);
    try {
      const pv = await saveAdminPayVerifyWebhookSecret(payverifyWebhookSecret.trim());
      setPayverifyState((prev) => ({
        ...(prev || pv),
        ...pv,
        connected: Boolean(prev?.connected || pv.connected),
        methods: Object.keys(pv.methods || {}).length ? pv.methods : prev?.methods || {},
        webhookConfigured: true,
      }));
      setPayverifyWebhookSecret('');
      setPayverifySyncFeedback(t('ওয়েবহুক সিক্রেট সেভ হয়েছে।', 'Webhook secret saved.'));
      setTimeout(() => setPayverifySyncFeedback(null), 4000);
    } catch {
      setPayverifySyncFeedback(t('ওয়েবহুক সিক্রেট সেভ করা যায়নি।', 'Could not save webhook secret.'));
    } finally {
      setIsSavingPayverifyWebhook(false);
    }
  };

  const handleCopyWebhookUrl = () => {
    const url = payverifyState?.webhookUrl || '';
    if (!url) return;
    navigator.clipboard?.writeText(url);
    setWebhookCopied(true);
    setTimeout(() => setWebhookCopied(false), 2000);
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

      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(gatewayPatch));
      } else {
        await saveSettingsToDB({ ...settings, ...gatewayPatch });
      }

      setLastSavedAt(savedAtIso);
      prevSavedOptionsKeyRef.current = `${customEnableCod}|${customEnableFull}|${customEnableDeliveryOnly}|${String(
        customNotice ?? ''
      )}`;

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
      setTimeout(() => setSaveSuccess(false), 3500);
    } catch (err) {
      console.error('Failed to save payment gateways:', err);
      setSaveSuccess(false);
      setSaveError(
        t(
          'সেটিংস সেভ করা যায়নি। আবার চেষ্টা করুন।',
          'Failed to save settings. Please try again.'
        )
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleOpenAddModal = () => {
    setMoreMenuOpen(false);
    setEditingGatewayId(null);
    setFormPayverifyLocked(false);
    setFormName('');
    setFormAccountNumber('');
    setFormAccountHolderName('');
    setFormAccountType('Personal');
    setFormTxType('Send Money');
    setFormAssignedTo('all');
    setFormInstructions(
      t(
        'উপরের নম্বরে টাকা পাঠিয়ে নিচে আপনার TrxID দিন।',
        'Complete payment using details above and enter your Transaction ID (TrxID) below.'
      )
    );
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

  const handleSavePaymentOptions = async () => {
    await persistSettings(
      gateways,
      enableCod,
      enableFullPayment,
      enableDeliveryOnlyPayment,
      paymentNotice
    );
  };

  const toggleRevealNumber = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleInstructions = (id: string) => {
    setExpandedInstructionIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const getProviderBrand = (id: string, name: string) => {
    const lower = (id + ' ' + name).toLowerCase();
    if (lower.includes('bkash')) {
      return {
        chipBg: 'bg-pink-50 dark:bg-pink-950/50 border-pink-200 dark:border-pink-800/60',
        iconColor: 'text-[#E2136E] dark:text-pink-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('nagad')) {
      return {
        chipBg: 'bg-orange-50 dark:bg-orange-950/50 border-orange-200 dark:border-orange-800/60',
        iconColor: 'text-[#F97316] dark:text-orange-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('rocket')) {
      return {
        chipBg: 'bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800/60',
        iconColor: 'text-[#7C3AED] dark:text-purple-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('upay')) {
      return {
        chipBg: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60',
        iconColor: 'text-amber-600 dark:text-amber-400',
        icon: Smartphone,
      };
    }
    if (lower.includes('visa') || lower.includes('master') || lower.includes('card')) {
      return {
        chipBg: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800/60',
        iconColor: 'text-blue-600 dark:text-blue-400',
        icon: CreditCard,
      };
    }
    if (lower.includes('bank') || lower.includes('cellfin') || lower.includes('islamic')) {
      return {
        chipBg: 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800/60',
        iconColor: 'text-[#0F766E] dark:text-teal-400',
        icon: Building,
      };
    }
    return {
      chipBg: 'bg-teal-50 dark:bg-teal-950/50 border-teal-200 dark:border-teal-800/60',
      iconColor: 'text-[#0F766E] dark:text-teal-400',
      icon: CreditCard,
    };
  };

  const getRestrictedAssignedLabel = (assigned?: PaymentAssignedCategory) => {
    switch (assigned) {
      case 'full':
        return t('শুধু সম্পূর্ণ অগ্রিম', 'Full only');
      case 'delivery_only':
        return t('শুধু ডেলিভারি চার্জ', 'Delivery only');
      case 'cod':
        return t('শুধু COD', 'COD only');
      default:
        return null;
    }
  };

  const getAccountNumberFieldLabel = (accountType: string) => {
    const lower = String(accountType || '').toLowerCase();
    if (lower === 'card') return t('কার্ড নম্বর', 'Card Number');
    if (lower === 'bank') return t('অ্যাকাউন্ট / IBAN', 'Account / IBAN');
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
    () =>
      effectiveGateways.filter(
        (g) => g.isEnabled !== false && (!g.payverifySynced || g.payverifyHasNumber)
      ),
    [effectiveGateways]
  );
  const inactiveGateways = useMemo(
    () =>
      effectiveGateways.filter(
        (g) => g.isEnabled === false || (g.payverifySynced && !g.payverifyHasNumber)
      ),
    [effectiveGateways]
  );

  const formattedSavedAt = useMemo(() => formatSavedTimestamp(lastSavedAt, isBn), [lastSavedAt, isBn]);
  const formattedPvSyncedAt = useMemo(
    () => formatPayVerifySyncTimestamp(payverifyState?.lastSyncedAt, isBn),
    [payverifyState?.lastSyncedAt, isBn]
  );

  const payverifyConnected = Boolean(payverifyState?.connected || payverifySummaryConnected);
  const payverifyChecking = payverifyStatusLoading && !payverifyConnected && !payverifyState;

  const renderSwitch = (
    checked: boolean,
    onChange: () => void,
    disabled?: boolean,
    label?: string,
    testId?: string
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-hidden focus:ring-2 focus:ring-[#0F766E]/30 ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      } ${
        checked
          ? 'bg-[#0F766E] border-[#0F766E]'
          : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );

  const renderMethodRow = (gw: EffectivePaymentGatewayConfig, isInactiveGroup = false) => {
    const brand = getProviderBrand(gw.id, gw.name);
    const IconComponent = brand.icon;
    const restrictedLabel = getRestrictedAssignedLabel(gw.assignedTo);
    const isRevealed = Boolean(revealedIds[gw.id]);
    const hasPvMissingNumber = Boolean(gw.payverifySynced && gw.payverifyHasNumber === false);
    const hasNumber = !hasPvMissingNumber && Boolean(String(gw.accountNumber || '').trim());
    const displayNumber = !hasNumber
      ? ''
      : isRevealed
        ? gw.accountNumber
        : maskGatewayAccountNumber(gw.accountNumber);
    const showMobileWarning = hasNumber && hasNonStandardBDMobileWarning(gw);
    const isRowActive = Boolean(gw.isEnabled && hasNumber);
    const hasInstructions = Boolean(String(gw.instructions || '').trim());
    const showInstructionsToggle = !isInactiveGroup && hasNumber && hasInstructions;
    const instructionsExpanded = Boolean(expandedInstructionIds[gw.id]);

    return (
      <div
        key={gw.id}
        data-testid={`pg-card-${gw.id}`}
        className={`px-4 py-3.5 transition-colors ${
          isInactiveGroup ? 'bg-slate-50/40 dark:bg-slate-900/50' : 'bg-white dark:bg-slate-900'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
          {/* Left: Logo + Name + Chips */}
          <div className="flex items-center gap-3 min-w-0 sm:w-[220px] shrink-0">
            {gw.payverifyMethodKey ? (
              <IntegrationLogo id={gw.payverifyMethodKey} size="sm" />
            ) : (
              <div
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${brand.chipBg}`}
              >
                <IconComponent className={`w-4 h-4 ${brand.iconColor}`} />
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {gw.name}
                </span>
                {gw.payverifyLocked && (
                  <Lock
                    className="w-3 h-3 text-[#0F766E] dark:text-teal-400 shrink-0"
                    aria-label="PayVerify"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                  {getAccountTypeDisplayLabel(gw.accountType)}
                </span>
                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/80 dark:border-slate-700">
                  {getTxTypeDisplayLabel(gw.txType)}
                </span>
                {restrictedLabel && (
                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                    {restrictedLabel}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Middle: Masked Number OR quiet "নম্বর নেই" */}
          <div className="flex-1 min-w-0">
            {hasNumber ? (
              <div className="space-y-1">
                <div className="inline-flex items-center gap-2 max-w-full">
                  <span
                    data-testid={`pg-number-${gw.id}`}
                    className="font-mono text-sm font-bold text-slate-800 dark:text-slate-100 tracking-wide truncate"
                  >
                    {displayNumber}
                  </span>
                  <button
                    type="button"
                    data-testid={`pg-reveal-${gw.id}`}
                    onClick={() => toggleRevealNumber(gw.id)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold text-[#0F766E] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition-colors cursor-pointer shrink-0"
                    aria-label={isRevealed ? t('নম্বর লুকান', 'Hide number') : t('নম্বর দেখুন', 'Show number')}
                  >
                    {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    <span>{isRevealed ? t('লুকান', 'Hide') : t('দেখুন', 'Show')}</span>
                  </button>
                </div>
                {showMobileWarning && (
                  <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>{t('১১-সংখ্যার নম্বর যাচাই করুন', 'Check 11-digit number')}</span>
                  </p>
                )}
              </div>
            ) : (
              <span
                data-testid={`pg-status-${gw.id}`}
                className="text-xs font-medium text-slate-500 dark:text-slate-400"
              >
                {t('নম্বর নেই', 'No number')}
              </span>
            )}
          </div>

          {/* Right: Enable Switch + Edit + Delete (custom only) */}
          <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pt-1 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center gap-2">
              {renderSwitch(
                isRowActive,
                () => handleToggleGateway(gw.id),
                hasPvMissingNumber || !hasNumber,
                `${gw.name} ${isRowActive ? t('বন্ধ করুন', 'Disable') : t('চালু করুন', 'Enable')}`,
                `pg-toggle-${gw.id}`
              )}
              <span
                className={`text-[11px] font-bold w-8 ${
                  isRowActive
                    ? 'text-[#0F766E] dark:text-teal-300'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {isRowActive ? t('চালু', 'On') : t('বন্ধ', 'Off')}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid={`pg-edit-${gw.id}`}
                onClick={() => handleOpenEditModal(gw)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300 text-slate-700 dark:text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
                aria-label={t('এডিট করুন', 'Edit')}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{t('এডিট', 'Edit')}</span>
              </button>

              {!gw.payverifySynced && (
                <button
                  type="button"
                  onClick={() => setPendingDeleteGateway({ id: gw.id, name: gw.name })}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                  aria-label={t('মুছুন', 'Delete')}
                  title={t('মুছুন', 'Delete')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Collapsible Customer Instructions (Closed by default; hidden for inactive/no-number rows) */}
        {showInstructionsToggle && (
          <div className="mt-2.5 pl-0 sm:pl-12">
            <button
              type="button"
              onClick={() => toggleInstructions(gw.id)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-[#0F766E] dark:hover:text-teal-300 transition-colors cursor-pointer"
            >
              <span>{t('নির্দেশনা', 'Instructions')}</span>
              {instructionsExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
            {instructionsExpanded && (
              <p className="mt-1.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                {gw.instructions}
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  const paymentOptionItems = [
    {
      key: 'cod',
      title: t('ক্যাশ অন ডেলিভারি', 'Cash on Delivery'),
      checked: enableCod,
      onToggle: () => setEnableCod((v) => !v),
    },
    {
      key: 'delivery',
      title: t('শুধু ডেলিভারি চার্জ অগ্রিম', 'Delivery Charge Advance'),
      checked: enableDeliveryOnlyPayment,
      onToggle: () => setEnableDeliveryOnlyPayment((v) => !v),
    },
    {
      key: 'full',
      title: t('সম্পূর্ণ অগ্রিম পেমেন্ট', 'Full Advance Payment'),
      checked: enableFullPayment,
      onToggle: () => setEnableFullPayment((v) => !v),
    },
  ];

  return (
    <div
      className={`bg-[#FFF9EC] dark:bg-slate-950/60 rounded-3xl border border-[#EAE0C8] dark:border-slate-800 p-3 sm:p-5 space-y-4 min-w-0 max-w-full ${
        isPaymentOptionsDirty ? 'pb-24 sm:pb-24' : ''
      }`}
    >
      {/* Minimal Clean Header */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
            {t('পেমেন্ট গেটওয়ে', 'Payment Gateways')}
          </h2>
          {formattedSavedAt && !isPaymentOptionsDirty && (
            <p
              data-testid="pg-last-saved-line"
              className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate"
            >
              {t('সর্বশেষ সেভ:', 'Last saved:')} {formattedSavedAt}
            </p>
          )}
        </div>

        {/* Single quiet "আরও" menu holding manual Add Payment Method */}
        <div className="relative shrink-0" ref={moreMenuRef}>
          <button
            type="button"
            data-testid="pg-more-menu-btn"
            onClick={() => setMoreMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            aria-expanded={moreMenuOpen}
            aria-haspopup="menu"
          >
            <span>{t('আরও', 'More')}</span>
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {moreMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-1.5 w-52 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1 z-30"
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleOpenAddModal}
                className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-teal-50 dark:hover:bg-teal-950/40 hover:text-[#0F766E] dark:hover:text-teal-300 flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{t('পেমেন্ট মেথড যোগ করুন', 'Add Payment Method')}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Feedback Banners */}
      {saveSuccess && (
        <div
          data-testid="pg-save-success-banner"
          className="px-3.5 py-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-200"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>{t('সেটিংস সেভ হয়েছে।', 'Settings saved.')}</span>
        </div>
      )}

      {saveError && (
        <div
          data-testid="pg-save-error-banner"
          className="px-3.5 py-2.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2.5 text-xs font-bold text-rose-800 dark:text-rose-200"
        >
          <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{saveError}</span>
        </div>
      )}

      {/* PayVerify Card (Single source of status, timestamp, Sync, and single external link) */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="p-4 sm:p-5 space-y-4">
          {/* Status Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <IntegrationLogo id="payverify" size="sm" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">PayVerify</h3>
                  <span
                    data-testid="payverify-connection-badge"
                    className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                      payverifyConnected
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                        : payverifyChecking
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {payverifyConnected
                      ? t('সংযুক্ত', 'Connected')
                      : payverifyChecking
                        ? t('যাচাই হচ্ছে…', 'Checking…')
                        : t('বিচ্ছিন্ন', 'Not Connected')}
                  </span>
                  {payverifyConnected && payverifyState?.storeName && (
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">
                      {payverifyState.storeName}
                    </span>
                  )}
                </div>
                {payverifyConnected && formattedPvSyncedAt && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('সিঙ্ক:', 'Synced:')} {formattedPvSyncedAt}
                  </p>
                )}
              </div>
            </div>

            {payverifyConnected && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleManualPayverifySync}
                  disabled={isSyncingPayverify}
                  className="px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPayverify ? 'animate-spin' : ''}`} />
                  <span>{t('সিঙ্ক করুন', 'Sync')}</span>
                </button>

                {payverifyState?.accountUrl && (
                  <a
                    href={payverifyState.accountUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>{t('PayVerify খুলুন', 'Open PayVerify')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Session Mode Choice */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {t('পেমেন্ট সেশন', 'Payment Session')}
            </span>
            <div className="grid grid-cols-2 sm:inline-flex gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700">
              {(
                [
                  { mode: 'onsite' as PayVerifyCheckoutMode, label: t('নিজের সাইটে', 'On this site') },
                  { mode: 'hosted' as PayVerifyCheckoutMode, label: t('PayVerify পেজে', 'PayVerify page') },
                ] as const
              ).map((opt) => {
                const selected = (payverifyState?.checkoutMode || 'onsite') === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    disabled={isSavingPayverifyMode}
                    onClick={() => handlePayverifyModeChange(opt.mode)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                      selected
                        ? 'bg-[#0F766E] text-white shadow-xs'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-700/60'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Stale / Sync Feedback */}
          {payverifyConnected && payverifyState?.stale && (
            <div className="px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {payverifyState.errorMessageBn ||
                  t('PayVerify সংযোগ অস্থায়ীভাবে বন্ধ — আগের নম্বর দেখানো হচ্ছে।', 'PayVerify unreachable — showing last synced numbers.')}
              </span>
            </div>
          )}

          {payverifySyncFeedback && !payverifyState?.stale && (
            <div className="px-3 py-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{payverifySyncFeedback}</span>
            </div>
          )}
        </div>

        {/* Webhook Collapsed Accordion (closed by default) */}
        <div className="border-t border-[#EAE0C8]/80 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setWebhookOpen((v) => !v)}
            className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
            aria-expanded={webhookOpen}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Link2 className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t('ওয়েবহুক', 'Webhook')}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  payverifyState?.webhookConfigured
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                }`}
              >
                {payverifyState?.webhookConfigured
                  ? t('সেট করা আছে', 'Configured')
                  : t('সেট করা হয়নি', 'Not set')}
              </span>
            </div>
            {webhookOpen ? (
              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
            )}
          </button>

          {webhookOpen && (
            <div className="px-4 sm:px-5 pb-4 pt-1 space-y-2.5 bg-slate-50/40 dark:bg-slate-900/40">
              {payverifyState?.webhookUrl && (
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    {t('ওয়েবহুক URL', 'Webhook URL')}
                  </label>
                  <div className="flex gap-2">
                    <input
                      readOnly
                      value={payverifyState.webhookUrl}
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                    />
                    <button
                      type="button"
                      onClick={handleCopyWebhookUrl}
                      className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {webhookCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{webhookCopied ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  {t('ওয়েবহুক সিক্রেট', 'Webhook Secret')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={payverifyWebhookSecret}
                    onChange={(e) => setPayverifyWebhookSecret(e.target.value)}
                    placeholder={
                      payverifyState?.webhookConfigured
                        ? t('নতুন সিক্রেট বসালে আপডেট হবে', 'Paste new secret to replace')
                        : t('সিক্রেট পেস্ট করুন (কমপক্ষে ১৬ অক্ষর)', 'Paste secret (min 16 chars)')
                    }
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-100 focus:outline-hidden focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    disabled={isSavingPayverifyWebhook || payverifyWebhookSecret.trim().length < 16}
                    onClick={handleSavePayverifyWebhook}
                    className="px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {t('সেভ', 'Save')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Payment Options Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 shadow-xs overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-[#F2A007] shrink-0" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {t('পেমেন্ট অপশন', 'Payment Options')}
          </h3>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {paymentOptionItems.map((item) => (
            <div
              key={item.key}
              className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
            >
              <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100">
                {item.title}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {renderSwitch(item.checked, item.onToggle, false, item.title, `pg-opt-${item.key}`)}
                <span
                  className={`text-[11px] font-bold w-8 ${
                    item.checked
                      ? 'text-[#0F766E] dark:text-teal-300'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.checked ? t('চালু', 'On') : t('বন্ধ', 'Off')}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
          <label
            htmlFor="general-payment-notice-input"
            className="block text-xs font-bold text-slate-700 dark:text-slate-300"
          >
            {t('চেকআউট নোটিশ', 'Checkout Notice')}
          </label>
          <input
            id="general-payment-notice-input"
            type="text"
            value={paymentNotice}
            onChange={(e) => setPaymentNotice(e.target.value)}
            placeholder={t(
              'সঠিক TrxID ও নম্বর দিয়ে অর্ডার নিশ্চিত করুন।',
              'Enter valid TrxID and sender number.'
            )}
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
          />
        </div>
      </div>

      {/* Methods List Card (Compact Rows) */}
      <div className="space-y-3">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#EAE0C8] dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('পেমেন্ট মেথড', 'Payment Methods')}
            </h3>
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
              {isBn
                ? `${formatPgDigits(activeGateways.length, true)}টি চালু`
                : `${activeGateways.length} active`}
            </span>
          </div>

          {activeGateways.length === 0 ? (
            <div className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('কোনো সক্রিয় মেথড নেই।', 'No active payment methods.')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeGateways.map((gw) => renderMethodRow(gw, false))}
            </div>
          )}

          {inactiveGateways.length > 0 && (
            <>
              <div className="px-4 sm:px-5 py-2 bg-slate-50 dark:bg-slate-800/60 border-y border-slate-100 dark:border-slate-800">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {t('নিষ্ক্রিয়', 'Inactive')}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {inactiveGateways.map((gw) => renderMethodRow(gw, true))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Sticky Bottom Save Bar (shown ONLY when Payment Options or Notice have unsaved changes) */}
      {isPaymentOptionsDirty && (
        <div
          data-testid="pg-sticky-save-bar"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-xl bg-slate-900 dark:bg-slate-800 text-white rounded-2xl shadow-xl border border-slate-700/80 px-4 py-3 flex items-center justify-between gap-3"
        >
          <span className="text-xs font-semibold text-slate-100 truncate">
            {t('অসংরক্ষিত পরিবর্তন আছে', 'Unsaved changes')}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isSaving}
              onClick={handleResetPaymentOptions}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-800 dark:hover:bg-slate-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              {t('বাতিল', 'Discard')}
            </button>
            <button
              type="button"
              data-testid="pg-save-all-btn"
              disabled={isSaving}
              onClick={handleSavePaymentOptions}
              className="px-4 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              {isSaving ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Save className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{t('সেভ করুন', 'Save')}</span>
            </button>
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
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl max-w-md sm:max-w-lg w-full max-h-[92vh] sm:max-h-[88vh] flex flex-col p-4 sm:p-5 shadow-2xl border border-[#EAE0C8] dark:border-slate-800">
            <div className="flex justify-between items-center pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {editingGatewayId
                  ? t('পেমেন্ট মেথড এডিট', 'Edit Payment Method')
                  : t('পেমেন্ট মেথড যোগ করুন', 'Add Payment Method')}
              </h4>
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

            <form
              onSubmit={handleSaveModal}
              className="mt-3 space-y-3 text-xs overflow-y-auto flex-1 pr-0.5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                    {t('মেথডের নাম', 'Method Name')} *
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
                    placeholder={formPayverifyLocked ? t('নম্বর নেই', 'No number') : '017XXXXXXXX'}
                    className={`w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden font-bold ${
                      formPayverifyLocked
                        ? 'bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 cursor-not-allowed'
                        : 'focus:border-[#0F766E] bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                    }`}
                    required={!formPayverifyLocked}
                  />
                  {formPayverifyLocked && (
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                      <Lock className="w-3 h-3 shrink-0" />
                      <span>{t('নম্বর PayVerify থেকে নিয়ন্ত্রিত', 'Managed in PayVerify')}</span>
                    </p>
                  )}
                </div>
              </div>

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
                    <span>{t('১১-সংখ্যার মোবাইল নম্বর যাচাই করুন', 'Check 11-digit mobile number')}</span>
                  </div>
                )}

              <div>
                <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {t('অ্যাকাউন্ট হোল্ডার (ঐচ্ছিক)', 'Account Holder (Optional)')}
                </label>
                <input
                  type="text"
                  value={formAccountHolderName}
                  onChange={(e) => setFormAccountHolderName(e.target.value)}
                  placeholder={t('যেমন: KenaX BD', 'e.g. KenaX BD')}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-[#0F766E] bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium"
                />
              </div>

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
                    <option value="Bank">{t('ব্যাংক', 'Bank')}</option>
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

              <div>
                <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1.5">
                  {t('চেকআউটে দৃশ্যমানতা', 'Checkout Visibility')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { value: 'all' as PaymentAssignedCategory, label: t('সব চেকআউট', 'All Checkouts') },
                    { value: 'full' as PaymentAssignedCategory, label: t('সম্পূর্ণ অগ্রিম', 'Full Only') },
                    { value: 'delivery_only' as PaymentAssignedCategory, label: t('ডেলিভারি চার্জ', 'Delivery Only') },
                    { value: 'cod' as PaymentAssignedCategory, label: t('শুধু COD', 'COD Only') },
                  ].map((opt) => (
                    <label
                      key={opt.value}
                      className={`flex items-center gap-2 p-2 rounded-xl border cursor-pointer transition-colors ${
                        formAssignedTo === opt.value
                          ? 'bg-teal-50/70 dark:bg-teal-950/35 border-[#0F766E]'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 hover:border-[#0F766E]/50'
                      }`}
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

              <div>
                <label className="block text-[11px] font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {t('ক্রেতার নির্দেশনা', 'Customer Instructions')}
                </label>
                <textarea
                  rows={2}
                  value={formInstructions}
                  onChange={(e) => setFormInstructions(e.target.value)}
                  placeholder={t(
                    'টাকা পাঠিয়ে TrxID দিন।',
                    'Send payment and provide TrxID.'
                  )}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 focus:outline-hidden focus:border-[#0F766E] bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex items-center justify-between px-3 py-2.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {t('চালু রাখুন', 'Enabled')}
                </span>
                {renderSwitch(formIsEnabled, () => setFormIsEnabled((v) => !v), false, t('চালু রাখুন', 'Enabled'))}
              </div>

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
                  <span>{editingGatewayId ? t('আপডেট', 'Update') : t('যোগ করুন', 'Add')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IN-APP DELETE CONFIRMATION MODAL */}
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
                  {t('মেথড মুছবেন?', 'Delete Method?')}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 break-words">
                  {isBn
                    ? `"${pendingDeleteGateway.name}" মুছে ফেলতে চান?`
                    : `Delete "${pendingDeleteGateway.name}"?`}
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
