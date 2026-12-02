import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Edit3,
  PhoneOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { Order, StaffUser, UserRole } from '../../types';
import { useLanguage } from '../../context/LanguageContext';
import {
  ACTION_LABELS_BN,
  DEFAULT_ORDER_PROTECTION_TEXTS,
  STRIKE_EVENT_LABELS_BN,
  type FlaggedCustomerRow,
  type OrderProtectionAction,
  type OrderProtectionRule,
  type OrderProtectionStrikeEvent,
  isValidBangladeshPhone,
  normalizeProtectionPhone,
} from '../../utils/orderProtectionEngine';
import {
  type AdminOrderProtectionPayload,
  deleteOrderProtectionRuleApi,
  fetchAdminOrderProtectionState,
  forgiveCustomerPhoneApi,
  saveOrderProtectionRuleApi,
  setCustomerWhitelistApi,
  setManualCustomerRestrictionApi,
  syncOrdersForOrderProtection,
  updateOrderProtectionSettingsApi,
} from '../../lib/orderProtectionClient';

interface AdminOrderProtectionProps {
  orders: Order[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  embedded?: boolean;
  onRecordAudit?: (
    action: string,
    module: string,
    targetId?: string,
    details?: string
  ) => void;
}

const ALL_ACTIONS: OrderProtectionAction[] = [
  'warning_popup',
  'advance_delivery',
  'advance_full',
  'block_order',
];

const ALL_STRIKE_EVENTS: OrderProtectionStrikeEvent[] = [
  'failed_order',
  'invalid_attempts',
  'fraud_history',
  'same_ip_velocity',
  'same_phone_velocity',
  'gibberish_pattern',
];

const ACTION_LABELS_EN: Record<OrderProtectionAction, string> = {
  warning_popup: 'Warning Popup / Flag',
  advance_delivery: 'No COD, Advance Delivery Fee',
  advance_full: 'No COD, Full Advance Payment',
  block_order: 'Block Order',
};

const STRIKE_EVENT_LABELS_EN: Record<OrderProtectionStrikeEvent, string> = {
  failed_order: 'Fake / Cancelled / Returned Order',
  invalid_attempts: 'Repeated Invalid Phone or Incomplete Address',
  fraud_history: 'High Return History in Fraud Checker',
  same_ip_velocity: 'Multiple Orders from Same IP in Short Window',
  same_phone_velocity: 'Multiple Orders from Same Phone in Short Window',
  gibberish_pattern: 'Gibberish / Nonsense Name or Address Pattern',
};

function getActionBadgeStyle(action: OrderProtectionAction): string {
  switch (action) {
    case 'block_order':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'advance_full':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'advance_delivery':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    default:
      return 'bg-sky-50 text-sky-700 border-sky-200';
  }
}

function formatDateLocalized(iso: string | null | undefined, isBn: boolean): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return d.toLocaleDateString(isBn ? 'bn-BD' : 'en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

interface RuleFormState {
  id?: string;
  name: string;
  enabled: boolean;
  strikeEvents: OrderProtectionStrikeEvent[];
  strikeThreshold: number;
  windowDays: number;
  windowHours?: number;
  fraudReturnRateThreshold: number;
  action: OrderProtectionAction;
  popupTitle: string;
  popupMessage: string;
  touchedPopupText: boolean;
}

function buildEmptyRuleForm(): RuleFormState {
  const defaultAction: OrderProtectionAction = 'advance_delivery';
  return {
    name: '',
    enabled: true,
    strikeEvents: ['failed_order'],
    strikeThreshold: 2,
    windowDays: 30,
    windowHours: undefined,
    fraudReturnRateThreshold: 40,
    action: defaultAction,
    popupTitle: DEFAULT_ORDER_PROTECTION_TEXTS[defaultAction].title,
    popupMessage: DEFAULT_ORDER_PROTECTION_TEXTS[defaultAction].message,
    touchedPopupText: false,
  };
}

export const AdminOrderProtection: React.FC<AdminOrderProtectionProps> = ({
  orders,
  embedded = false,
  onRecordAudit,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const getActionLabel = (action: OrderProtectionAction) =>
    isBn ? ACTION_LABELS_BN[action] : ACTION_LABELS_EN[action];
  const getStrikeEventLabel = (ev: OrderProtectionStrikeEvent) =>
    isBn ? STRIKE_EVENT_LABELS_BN[ev] : STRIKE_EVENT_LABELS_EN[ev];
  const [payload, setPayload] = useState<AdminOrderProtectionPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Strike expiry setting input
  const [expiryDaysInput, setExpiryDaysInput] = useState<string>('90');

  // Rule modal state
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [ruleForm, setRuleForm] = useState<RuleFormState>(buildEmptyRuleForm);
  const [ruleFormError, setRuleFormError] = useState('');

  // Delete confirmation state
  const [confirmDeleteRule, setConfirmDeleteRule] = useState<OrderProtectionRule | null>(null);

  // Flagged / Whitelist tab
  const [customerSubTab, setCustomerSubTab] = useState<'flagged' | 'whitelist'>('flagged');
  const [searchQuery, setSearchQuery] = useState('');

  // Manual restrict modal / panel
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualPhone, setManualPhone] = useState('');
  const [manualAction, setManualAction] = useState<OrderProtectionAction>('advance_delivery');
  const [manualReason, setManualReason] = useState('');
  const [manualError, setManualError] = useState('');

  // Whitelist add input
  const [whitelistPhoneInput, setWhitelistPhoneInput] = useState('');
  const [whitelistError, setWhitelistError] = useState('');

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? '' : prev));
    }, 3200);
  }, []);

  const loadData = useCallback(
    async (withSync = false) => {
      setLoading(true);
      setErrorMsg('');
      try {
        if (withSync && Array.isArray(orders) && orders.length > 0) {
          await syncOrdersForOrderProtection(orders);
        }
        const data = await fetchAdminOrderProtectionState();
        setPayload(data);
        setExpiryDaysInput(String(data?.state?.settings?.strikeExpiryDays ?? 90));
      } catch (err: any) {
        setErrorMsg(err?.message || 'তথ্য লোড করা যায়নি');
      } finally {
        setLoading(false);
      }
    },
    [orders]
  );

  useEffect(() => {
    loadData(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders.length]);

  const rules = payload?.state?.rules || [];
  const flaggedCustomers = payload?.flaggedCustomers || [];
  const whitelistedCustomers = payload?.whitelistedCustomers || [];
  const stats = payload?.stats || {
    totalRules: 0,
    activeRules: 0,
    flaggedCount: 0,
    whitelistedCount: 0,
    manualRestrictedCount: 0,
  };

  const filteredFlagged = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return flaggedCustomers;
    return flaggedCustomers.filter(
      (c) =>
        c.phone.includes(q) ||
        c.ruleName.toLowerCase().includes(q) ||
        ACTION_LABELS_BN[c.action].toLowerCase().includes(q)
    );
  }, [flaggedCustomers, searchQuery]);

  const filteredWhitelist = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return whitelistedCustomers;
    return whitelistedCustomers.filter((w) => w.phone.includes(q));
  }, [whitelistedCustomers, searchQuery]);

  const handleOpenAddRule = () => {
    setRuleForm(buildEmptyRuleForm());
    setRuleFormError('');
    setRuleModalOpen(true);
  };

  const handleOpenEditRule = (rule: OrderProtectionRule) => {
    setRuleForm({
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      strikeEvents:
        rule.strikeEvents && rule.strikeEvents.length > 0
          ? [...rule.strikeEvents]
          : ['failed_order'],
      strikeThreshold: rule.strikeThreshold || 1,
      windowDays: rule.windowDays || 30,
      windowHours: rule.windowHours,
      fraudReturnRateThreshold: rule.fraudReturnRateThreshold ?? 40,
      action: rule.action,
      popupTitle: rule.popupTitle || DEFAULT_ORDER_PROTECTION_TEXTS[rule.action].title,
      popupMessage: rule.popupMessage || DEFAULT_ORDER_PROTECTION_TEXTS[rule.action].message,
      touchedPopupText: true,
    });
    setRuleFormError('');
    setRuleModalOpen(true);
  };

  const handleToggleStrikeEvent = (ev: OrderProtectionStrikeEvent) => {
    setRuleForm((prev) => {
      const exists = prev.strikeEvents.includes(ev);
      const nextEvents = exists
        ? prev.strikeEvents.filter((e) => e !== ev)
        : [...prev.strikeEvents, ev];
      return { ...prev, strikeEvents: nextEvents };
    });
  };

  const handleSelectRuleAction = (action: OrderProtectionAction) => {
    setRuleForm((prev) => {
      const shouldUpdateDefaultText = !prev.touchedPopupText;
      return {
        ...prev,
        action,
        ...(shouldUpdateDefaultText
          ? {
              popupTitle: DEFAULT_ORDER_PROTECTION_TEXTS[action].title,
              popupMessage: DEFAULT_ORDER_PROTECTION_TEXTS[action].message,
            }
          : {}),
      };
    });
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleForm.name.trim()) {
      setRuleFormError('নিয়মের একটি নাম লিখুন।');
      return;
    }
    if (ruleForm.strikeEvents.length === 0) {
      setRuleFormError('কমপক্ষে একটি স্ট্রাইক ধরন নির্বাচন করুন।');
      return;
    }
    if (!Number.isFinite(ruleForm.strikeThreshold) || ruleForm.strikeThreshold < 1) {
      setRuleFormError('স্ট্রাইক সীমা কমপক্ষে ১ হতে হবে।');
      return;
    }
    if (!Number.isFinite(ruleForm.windowDays) || ruleForm.windowDays < 1) {
      setRuleFormError('সময়সীমা কমপক্ষে ১ দিন হতে হবে।');
      return;
    }

    setBusyKey('save-rule');
    setRuleFormError('');
    try {
      const next = await saveOrderProtectionRuleApi({
        id: ruleForm.id,
        name: ruleForm.name.trim(),
        enabled: ruleForm.enabled,
        strikeEvents: ruleForm.strikeEvents,
        strikeThreshold: ruleForm.strikeThreshold,
        windowDays: ruleForm.windowDays,
        ...(ruleForm.windowHours ? { windowHours: ruleForm.windowHours } : {}),
        fraudReturnRateThreshold: ruleForm.fraudReturnRateThreshold,
        action: ruleForm.action,
        popupTitle: ruleForm.popupTitle.trim(),
        popupMessage: ruleForm.popupMessage.trim(),
      });
      setPayload(next);
      setRuleModalOpen(false);
      onRecordAudit?.(
        ruleForm.id ? 'অর্ডার সুরক্ষা নিয়ম আপডেট' : 'অর্ডার সুরক্ষা নিয়ম তৈরি',
        'Order Protection',
        ruleForm.id || ruleForm.name.trim(),
        `${ruleForm.name.trim()} — ${ACTION_LABELS_BN[ruleForm.action]}`
      );
      showToast(ruleForm.id ? 'নিয়ম আপডেট হয়েছে' : 'নতুন নিয়ম সংরক্ষিত হয়েছে');
    } catch (err: any) {
      setRuleFormError(err?.message || 'নিয়ম সংরক্ষণ করা যায়নি');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleRuleEnabled = async (rule: OrderProtectionRule) => {
    setBusyKey(`toggle-${rule.id}`);
    try {
      const next = await saveOrderProtectionRuleApi({
        ...rule,
        enabled: !rule.enabled,
      });
      setPayload(next);
      onRecordAudit?.(
        !rule.enabled ? 'অর্ডার সুরক্ষা নিয়ম চালু' : 'অর্ডার সুরক্ষা নিয়ম বন্ধ',
        'Order Protection',
        rule.id,
        `${rule.name} (${!rule.enabled ? 'চালু' : 'বন্ধ'})`
      );
      showToast(!rule.enabled ? 'নিয়ম চালু করা হয়েছে' : 'নিয়ম বন্ধ করা হয়েছে');
    } catch (err: any) {
      setErrorMsg(err?.message || 'অবস্থা পরিবর্তন করা যায়নি');
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmDeleteRule = async () => {
    if (!confirmDeleteRule) return;
    setBusyKey(`delete-${confirmDeleteRule.id}`);
    try {
      const next = await deleteOrderProtectionRuleApi(confirmDeleteRule.id);
      setPayload(next);
      onRecordAudit?.(
        'অর্ডার সুরক্ষা নিয়ম মুছে ফেলা',
        'Order Protection',
        confirmDeleteRule.id,
        confirmDeleteRule.name
      );
      setConfirmDeleteRule(null);
      showToast('নিয়ম মুছে ফেলা হয়েছে');
    } catch (err: any) {
      setErrorMsg(err?.message || 'নিয়ম মুছে ফেলা যায়নি');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveExpiry = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(expiryDaysInput, 10);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 365) {
      setErrorMsg('স্ট্রাইক মেয়াদ ১ থেকে ৩৬৫ দিনের মধ্যে দিন।');
      return;
    }
    setBusyKey('save-expiry');
    setErrorMsg('');
    try {
      const next = await updateOrderProtectionSettingsApi({ strikeExpiryDays: parsed });
      setPayload(next);
      onRecordAudit?.(
        'স্ট্রাইক মেয়াদ আপডেট',
        'Order Protection',
        'settings',
        `স্ট্রাইক মেয়াদ ${parsed} দিন নির্ধারণ করা হয়েছে`
      );
      showToast('স্ট্রাইক মেয়াদ সংরক্ষিত হয়েছে');
    } catch (err: any) {
      setErrorMsg(err?.message || 'সেটিংস সংরক্ষণ করা যায়নি');
    } finally {
      setBusyKey(null);
    }
  };

  const handleForgive = async (row: FlaggedCustomerRow) => {
    setBusyKey(`forgive-${row.phone}`);
    try {
      const next = await forgiveCustomerPhoneApi(row.phone);
      setPayload(next);
      onRecordAudit?.(
        'গ্রাহক মাফ করা হয়েছে',
        'Order Protection',
        row.phone,
        `${row.phone} নম্বরের স্ট্রাইক ও সীমাবদ্ধতা তুলে নেওয়া হয়েছে`
      );
      showToast(`${row.phone} মাফ করা হয়েছে`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'সীমাবদ্ধতা তোলা যায়নি');
    } finally {
      setBusyKey(null);
    }
  };

  const handleWhitelistToggle = async (phone: string, whitelisted: boolean) => {
    setBusyKey(`wl-${phone}`);
    try {
      const next = await setCustomerWhitelistApi(phone, whitelisted);
      setPayload(next);
      onRecordAudit?.(
        whitelisted ? 'হোয়াইটলিস্টে যোগ' : 'হোয়াইটলিস্ট থেকে বাদ',
        'Order Protection',
        phone,
        whitelisted
          ? `${phone} হোয়াইটলিস্টে যোগ করা হয়েছে`
          : `${phone} হোয়াইটলিস্ট থেকে সরানো হয়েছে`
      );
      showToast(whitelisted ? `${phone} হোয়াইটলিস্টে যোগ হয়েছে` : `${phone} হোয়াইটলিস্ট থেকে সরানো হয়েছে`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'হোয়াইটলিস্ট আপডেট ব্যর্থ হয়েছে');
    } finally {
      setBusyKey(null);
    }
  };

  const handleManualRestrictSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeProtectionPhone(manualPhone);
    if (!isValidBangladeshPhone(norm)) {
      setManualError('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (01XXXXXXXXX)।');
      return;
    }
    setBusyKey('manual-restrict');
    setManualError('');
    try {
      const next = await setManualCustomerRestrictionApi(norm, manualAction, manualReason.trim());
      setPayload(next);
      setManualModalOpen(false);
      setManualPhone('');
      setManualReason('');
      onRecordAudit?.(
        'ম্যানুয়াল সীমাবদ্ধতা আরোপ',
        'Order Protection',
        norm,
        `${norm} — ${ACTION_LABELS_BN[manualAction]}${manualReason.trim() ? ` (${manualReason.trim()})` : ''}`
      );
      showToast(`${norm} সীমাবদ্ধ করা হয়েছে`);
    } catch (err: any) {
      setManualError(err?.message || 'সীমাবদ্ধ করা যায়নি');
    } finally {
      setBusyKey(null);
    }
  };

  const handleLiftManual = async (phone: string) => {
    setBusyKey(`lift-${phone}`);
    try {
      const next = await setManualCustomerRestrictionApi(phone, null, '');
      setPayload(next);
      onRecordAudit?.(
        'ম্যানুয়াল সীমাবদ্ধতা প্রত্যাহার',
        'Order Protection',
        phone,
        `${phone} এর ম্যানুয়াল সীমাবদ্ধতা তুলে নেওয়া হয়েছে`
      );
      showToast(`${phone} এর সীমাবদ্ধতা তুলে নেওয়া হয়েছে`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'সীমাবদ্ধতা তোলা যায়নি');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddWhitelistSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const norm = normalizeProtectionPhone(whitelistPhoneInput);
    if (!isValidBangladeshPhone(norm)) {
      setWhitelistError('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।');
      return;
    }
    setWhitelistError('');
    await handleWhitelistToggle(norm, true);
    setWhitelistPhoneInput('');
  };

  return (
    <div className={embedded ? 'space-y-5' : 'space-y-5 max-w-6xl mx-auto pb-8'}>
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-[#8B0000]/10 text-[#8B0000] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {isBn ? 'সুরক্ষা নিয়ম' : 'Protection Rules'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={loading}
            className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{isBn ? 'রিফ্রেশ' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={handleOpenAddRule}
            className="h-10 px-4 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{isBn ? 'নতুন নিয়ম' : 'New Rule'}</span>
          </button>
        </div>
      </div>

      {/* Feedback banners */}
      {toastMsg && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toastMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="p-1 hover:bg-red-100 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">
            {isBn ? 'সক্রিয় নিয়ম' : 'Active Rules'}
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {stats.activeRules}
            <span className="text-sm font-medium text-slate-400"> / {stats.totalRules}</span>
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">
            {isBn ? 'সীমাবদ্ধ গ্রাহক' : 'Restricted Customers'}
          </div>
          <div className="mt-1.5 text-2xl font-bold text-[#8B0000] tabular-nums">{stats.flaggedCount}</div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">
            {isBn ? 'ম্যানুয়াল সীমাবদ্ধতা' : 'Manual Restrictions'}
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {stats.manualRestrictedCount}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">
            {isBn ? 'হোয়াইটলিস্ট' : 'Whitelist'}
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700 tabular-nums">{stats.whitelistedCount}</div>
        </div>
      </div>

      {/* Global Strike Expiry Card */}
      <form
        onSubmit={handleSaveExpiry}
        className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5">
          <Shield className="w-5 h-5 text-slate-600 shrink-0" />
          <label
            htmlFor="strike-expiry-days"
            className="text-sm font-bold text-slate-800"
          >
            {isBn ? 'স্ট্রাইক মেয়াদ (দিন)' : 'Strike Expiry (Days)'}
          </label>
        </div>

        <div className="flex items-center gap-2.5">
          <input
            id="strike-expiry-days"
            type="number"
            min={1}
            max={365}
            value={expiryDaysInput}
            onChange={(e) => setExpiryDaysInput(e.target.value)}
            className="w-24 h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
          />
          <span className="text-sm text-slate-600 font-medium">{isBn ? 'দিন' : 'days'}</span>
          <button
            type="submit"
            disabled={busyKey === 'save-expiry'}
            className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
          >
            {busyKey === 'save-expiry'
              ? isBn
                ? 'সংরক্ষণ হচ্ছে...'
                : 'Saving...'
              : isBn
                ? 'সংরক্ষণ'
                : 'Save'}
          </button>
        </div>
      </form>

      {/* SECTION 1: RULE BUILDER */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <h3 className="text-base font-bold text-slate-900">
            {isBn ? 'সুরক্ষা নিয়মসমূহ' : 'Protection Rules'}
          </h3>
          <button
            type="button"
            onClick={handleOpenAddRule}
            className="h-9 px-3 rounded-xl bg-[#8B0000]/10 hover:bg-[#8B0000]/15 text-[#8B0000] text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isBn ? 'নিয়ম যোগ করুন' : 'Add Rule'}</span>
          </button>
        </div>

        <div className="p-4 sm:p-5">
          {loading && !payload ? (
            <div className="py-10 text-center text-sm text-slate-500">
              {isBn ? 'লোড হচ্ছে...' : 'Loading...'}
            </div>
          ) : rules.length === 0 ? (
            <div className="py-10 px-4 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 space-y-3">
              <div className="w-11 h-11 rounded-2xl bg-white border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-slate-700">
                {isBn ? 'এখনো কোনো সুরক্ষা নিয়ম তৈরি করা হয়নি' : 'No protection rules created yet'}
              </div>
              <button
                type="button"
                onClick={handleOpenAddRule}
                className="h-10 px-4 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isBn ? 'প্রথম নিয়ম তৈরি করুন' : 'Create First Rule'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {rules.map((rule) => (
                <div
                  key={rule.id}
                  className={`rounded-xl border p-4 transition-colors ${
                    rule.enabled
                      ? 'border-slate-200 bg-white'
                      : 'border-slate-200/80 bg-slate-50/70 opacity-80'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm sm:text-base font-bold text-slate-900">
                          {rule.name}
                        </span>
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold border ${getActionBadgeStyle(
                            rule.action
                          )}`}
                        >
                          {getActionLabel(rule.action)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-slate-600 tabular-nums">
                        <span>
                          {isBn ? `সীমা: ${rule.strikeThreshold} স্ট্রাইক` : `Limit: ${rule.strikeThreshold} strikes`}
                        </span>
                        <span>•</span>
                        <span>
                          {rule.windowHours
                            ? isBn
                              ? `সময়: ${rule.windowHours} ঘণ্টা`
                              : `Window: ${rule.windowHours} hrs`
                            : isBn
                              ? `সময়: ${rule.windowDays} দিন`
                              : `Window: ${rule.windowDays} days`}
                        </span>
                        {rule.strikeEvents.includes('fraud_history') && (
                          <>
                            <span>•</span>
                            <span>
                              {isBn
                                ? `রিটার্ন হার ≥ ${rule.fraudReturnRateThreshold ?? 40}%`
                                : `Return rate ≥ ${rule.fraudReturnRateThreshold ?? 40}%`}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {rule.strikeEvents.map((ev) => (
                          <span
                            key={ev}
                            className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium"
                          >
                            {getStrikeEventLabel(ev)}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-end sm:self-start">
                      {/* ON / OFF Switch */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        disabled={busyKey === `toggle-${rule.id}`}
                        onClick={() => handleToggleRuleEnabled(rule)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer ${
                          rule.enabled ? 'bg-emerald-600' : 'bg-slate-300'
                        }`}
                        title={rule.enabled ? 'বন্ধ করুন' : 'চালু করুন'}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            rule.enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleOpenEditRule(rule)}
                        className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{isBn ? 'সম্পাদনা' : 'Edit'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfirmDeleteRule(rule)}
                        className="h-9 w-9 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-600 inline-flex items-center justify-center cursor-pointer"
                        aria-label={isBn ? 'মুছে ফেলুন' : 'Delete'}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* SECTION 2: FLAGGED CUSTOMERS & WHITELIST */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setCustomerSubTab('flagged')}
              className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                customerSubTab === 'flagged'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn
                ? `সীমাবদ্ধ তালিকা (${flaggedCustomers.length})`
                : `Restricted List (${flaggedCustomers.length})`}
            </button>
            <button
              type="button"
              onClick={() => setCustomerSubTab('whitelist')}
              className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                customerSubTab === 'whitelist'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isBn
                ? `হোয়াইটলিস্ট (${whitelistedCustomers.length})`
                : `Whitelist (${whitelistedCustomers.length})`}
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isBn ? 'ফোন নম্বর খুঁজুন' : 'Search phone number'}
                className="w-full h-10 pl-9 pr-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#8B0000]"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setManualError('');
                setManualModalOpen(true);
              }}
              className="h-10 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              <ShieldOff className="w-4 h-4" />
              <span>{isBn ? 'ম্যানুয়াল সীমাবদ্ধতা' : 'Manual Restriction'}</span>
            </button>
          </div>
        </div>

        {/* FLAGGED CUSTOMERS TAB */}
        {customerSubTab === 'flagged' && (
          <div className="p-4 sm:p-5">
            {filteredFlagged.length === 0 ? (
              <div className="py-10 text-center text-sm text-slate-500 rounded-xl border border-dashed border-slate-200 bg-slate-50/50">
                {isBn ? 'বর্তমানে কোনো সীমাবদ্ধ গ্রাহক নেই' : 'No restricted customers at the moment'}
              </div>
            ) : (
              <>
                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-bold text-slate-500">
                        <th className="py-3 pr-4">{isBn ? 'ফোন নম্বর' : 'Phone Number'}</th>
                        <th className="py-3 px-4">{isBn ? 'স্ট্রাইক' : 'Strikes'}</th>
                        <th className="py-3 px-4">{isBn ? 'সক্রিয় নিয়ম ও অ্যাকশন' : 'Active Rule & Action'}</th>
                        <th className="py-3 px-4">{isBn ? 'সর্বশেষ ঘটনা' : 'Last Event'}</th>
                        <th className="py-3 pl-4 text-right">{isBn ? 'পদক্ষেপ' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredFlagged.map((row) => (
                        <tr key={row.phone} className="hover:bg-slate-50/70">
                          <td className="py-3.5 pr-4 font-bold text-slate-900 whitespace-nowrap tabular-nums">
                            {row.phone}
                          </td>
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-bold text-xs tabular-nums">
                              {row.strikeCount}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="font-semibold text-slate-800 text-xs mb-1">
                              {row.ruleName}
                            </div>
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold border ${getActionBadgeStyle(
                                row.action
                              )}`}
                            >
                              {getActionLabel(row.action)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                            {formatDateLocalized(row.lastEventAt, isBn)}
                          </td>
                          <td className="py-3.5 pl-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              {row.source === 'manual' ? (
                                <button
                                  type="button"
                                  disabled={busyKey === `lift-${row.phone}`}
                                  onClick={() => handleLiftManual(row.phone)}
                                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                >
                                  {isBn ? 'মাফ করুন' : 'Forgive'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyKey === `forgive-${row.phone}`}
                                  onClick={() => handleForgive(row)}
                                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                >
                                  {isBn ? 'মাফ করুন' : 'Forgive'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyKey === `wl-${row.phone}`}
                                onClick={() => handleWhitelistToggle(row.phone, true)}
                                className="h-8 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-60"
                              >
                                {isBn ? 'হোয়াইটলিস্ট' : 'Whitelist'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Stacked Cards (360px friendly) */}
                <div className="md:hidden space-y-3">
                  {filteredFlagged.map((row) => (
                    <div
                      key={row.phone}
                      className="rounded-xl border border-slate-200 p-3.5 space-y-3 bg-white"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 text-sm tabular-nums">{row.phone}</span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 text-xs font-bold tabular-nums">
                          {isBn ? `স্ট্রাইক: ${row.strikeCount}` : `Strikes: ${row.strikeCount}`}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-slate-700">{row.ruleName}</div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold border ${getActionBadgeStyle(
                              row.action
                            )}`}
                          >
                            {getActionLabel(row.action)}
                          </span>
                          <span className="text-xs text-slate-500">
                            {formatDateLocalized(row.lastEventAt, isBn)}
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          disabled={
                            busyKey === `forgive-${row.phone}` ||
                            busyKey === `lift-${row.phone}`
                          }
                          onClick={() =>
                            row.source === 'manual'
                              ? handleLiftManual(row.phone)
                              : handleForgive(row)
                          }
                          className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {isBn ? 'মাফ করুন' : 'Forgive'}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `wl-${row.phone}`}
                          onClick={() => handleWhitelistToggle(row.phone, true)}
                          className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {isBn ? 'হোয়াইটলিস্ট' : 'Whitelist'}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* WHITELIST TAB */}
        {customerSubTab === 'whitelist' && (
          <div className="p-4 sm:p-5 space-y-4">
            <form
              onSubmit={handleAddWhitelistSubmit}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="tel"
                inputMode="numeric"
                value={whitelistPhoneInput}
                onChange={(e) => {
                  setWhitelistPhoneInput(e.target.value);
                  if (whitelistError) setWhitelistError('');
                }}
                placeholder={isBn ? 'হোয়াইটলিস্ট নম্বর লিখুন (01XXXXXXXXX)' : 'Enter phone to whitelist (01XXXXXXXXX)'}
                className="flex-1 h-10 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#8B0000]"
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <UserCheck className="w-4 h-4" />
                <span>{isBn ? 'হোয়াইটলিস্টে যোগ করুন' : 'Add to Whitelist'}</span>
              </button>
            </form>
            {whitelistError && (
              <div className="text-xs font-semibold text-red-600">{whitelistError}</div>
            )}

            {filteredWhitelist.length === 0 ? (
              <div className="py-8 text-center text-sm text-slate-500 rounded-xl border border-dashed border-slate-200 bg-slate-50/50">
                {isBn ? 'হোয়াইটলিস্টে কোনো নম্বর নেই' : 'No whitelisted numbers'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {filteredWhitelist.map((item) => (
                  <div
                    key={item.phone}
                    className="p-3.5 flex items-center justify-between gap-3 bg-white"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-sm tabular-nums">{item.phone}</div>
                      <div className="text-xs text-slate-500">
                        {formatDateLocalized(item.whitelistedAt, isBn)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === `wl-${item.phone}`}
                      onClick={() => handleWhitelistToggle(item.phone, false)}
                      className="h-8 px-3 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer shrink-0"
                    >
                      {isBn ? 'সরিয়ে ফেলুন' : 'Remove'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ADD / EDIT RULE MODAL — 5 numbered steps, sticky footer, mobile bottom sheet */}
      {ruleModalOpen && (
        <div
          data-testid="protection-rule-modal-backdrop"
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div
            data-testid="protection-rule-modal"
            className="w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-2xl border-t sm:border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh] sm:max-h-[90vh]"
          >
            {/* Mobile bottom-sheet handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
            </div>

            {/* Sticky Modal Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0 bg-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#8B0000]/10 text-[#8B0000] flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </span>
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {ruleForm.id
                    ? isBn
                      ? 'নিয়ম সম্পাদনা'
                      : 'Edit Rule'
                    : isBn
                      ? 'নতুন সুরক্ষা নিয়ম'
                      : 'New Protection Rule'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRuleModalOpen(false)}
                aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
                className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 inline-flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Body + Sticky Action Bar */}
            <form
              onSubmit={handleSaveRule}
              className="flex flex-col flex-1 min-h-0 overflow-hidden"
            >
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                {/* STEP 1: নিয়মের নাম + চালু রাখুন toggle */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#8B0000]/10 text-[#8B0000] text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {isBn ? '১' : '1'}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {isBn ? 'নিয়মের নাম' : 'Rule Name'}
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <input
                      type="text"
                      value={ruleForm.name}
                      onChange={(e) => setRuleForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder={
                        isBn
                          ? 'যেমন: ২টি রিটার্নে ডেলিভারি চার্জ অগ্রিম'
                          : 'e.g. Advance delivery fee after 2 returns'
                      }
                      className="flex-1 h-10 px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#8B0000]"
                    />
                    <div className="flex items-center justify-between sm:justify-start gap-2.5 h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 shrink-0">
                      <span className="text-xs font-bold text-slate-700 whitespace-nowrap">
                        {isBn ? 'চালু রাখুন' : 'Keep Active'}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={ruleForm.enabled}
                        aria-label={isBn ? 'চালু রাখুন' : 'Keep Active'}
                        onClick={() => setRuleForm((p) => ({ ...p, enabled: !p.enabled }))}
                        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer shrink-0 ${
                          ruleForm.enabled ? 'bg-[#8B0000]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                            ruleForm.enabled ? 'translate-x-[18px]' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </div>

                {/* STEP 2: কোন ঘটনায় স্ট্রাইক পড়বে */}
                <div className="space-y-2.5 pt-4 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#8B0000]/10 text-[#8B0000] text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {isBn ? '২' : '2'}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {isBn ? 'কোন ঘটনায় স্ট্রাইক পড়বে' : 'Events That Trigger a Strike'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {ALL_STRIKE_EVENTS.map((ev) => {
                      const checked = ruleForm.strikeEvents.includes(ev);
                      const EventIcon =
                        ev === 'failed_order'
                          ? Ban
                          : ev === 'invalid_attempts'
                            ? PhoneOff
                            : AlertTriangle;
                      return (
                        <label
                          key={ev}
                          className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                            checked
                              ? 'border-[#8B0000] bg-[#8B0000]/[0.04]'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => handleToggleStrikeEvent(ev)}
                            className="w-4 h-4 accent-[#8B0000] shrink-0"
                          />
                          <span
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#8B0000]/10 text-[#8B0000]'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            <EventIcon className="w-3.5 h-3.5" />
                          </span>
                          <span
                            className={`text-xs sm:text-sm font-semibold leading-snug ${
                              checked ? 'text-slate-900' : 'text-slate-700'
                            }`}
                          >
                            {getStrikeEventLabel(ev)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* STEP 3: স্ট্রাইক সীমা ও সময়সীমা */}
                <div className="space-y-2.5 pt-4 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#8B0000]/10 text-[#8B0000] text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {isBn ? '৩' : '3'}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {isBn ? 'স্ট্রাইক সীমা ও সময়সীমা' : 'Strike Limit & Time Window'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        {isBn ? 'স্ট্রাইক সীমা' : 'Strike Limit'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={ruleForm.strikeThreshold}
                        onChange={(e) =>
                          setRuleForm((p) => ({
                            ...p,
                            strikeThreshold: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                          }))
                        }
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                      />
                    </div>
                    {ruleForm.strikeEvents.some(
                      (e) => e === 'same_ip_velocity' || e === 'same_phone_velocity'
                    ) ? (
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          {isBn ? 'সময়সীমা (ঘণ্টা)' : 'Time Window (Hours)'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={720}
                          value={ruleForm.windowHours ?? 24}
                          onChange={(e) =>
                            setRuleForm((p) => ({
                              ...p,
                              windowHours: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                            }))
                          }
                          className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                          {isBn ? 'সময়সীমা (দিন)' : 'Time Window (Days)'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={ruleForm.windowDays}
                          onChange={(e) =>
                            setRuleForm((p) => ({
                              ...p,
                              windowDays: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                            }))
                          }
                          className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                        />
                      </div>
                    )}
                  </div>

                  {/* Optional Fraud Return Rate Threshold */}
                  {ruleForm.strikeEvents.includes('fraud_history') && (
                    <div className="pt-1">
                      <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                        {isBn ? 'ফ্রড চেকার রিটার্ন হার সীমা (%)' : 'Fraud Checker Return Rate Limit (%)'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={ruleForm.fraudReturnRateThreshold}
                        onChange={(e) =>
                          setRuleForm((p) => ({
                            ...p,
                            fraudReturnRateThreshold: Math.max(
                              1,
                              Math.min(100, parseInt(e.target.value || '40', 10) || 40)
                            ),
                          }))
                        }
                        className="w-full sm:w-44 h-10 px-3 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000]"
                      />
                    </div>
                  )}
                </div>

                {/* STEP 4: সীমা ছাড়ালে যা হবে (2×2 grid) */}
                <div className="space-y-2.5 pt-4 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#8B0000]/10 text-[#8B0000] text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                      {isBn ? '৪' : '4'}
                    </span>
                    <span className="text-xs font-bold text-slate-800">
                      {isBn ? 'সীমা ছাড়ালে যা হবে' : 'Action When Limit Reached'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {ALL_ACTIONS.map((act) => {
                      const selected = ruleForm.action === act;
                      return (
                        <button
                          key={act}
                          type="button"
                          onClick={() => handleSelectRuleAction(act)}
                          className={`p-3 rounded-xl border text-left text-xs sm:text-sm font-semibold flex items-start justify-between gap-2 transition-colors cursor-pointer min-h-[52px] ${
                            selected
                              ? 'border-[#8B0000] bg-[#8B0000]/[0.05] text-[#8B0000]'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="leading-snug">{getActionLabel(act)}</span>
                          <span
                            className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 mt-0.5 border ${
                              selected
                                ? 'bg-[#8B0000] border-[#8B0000] text-white'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {selected && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* STEP 5: কাস্টমারকে দেখানো বার্তা */}
                <div className="space-y-3 pt-4 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-[#8B0000]/10 text-[#8B0000] text-[11px] font-bold inline-flex items-center justify-center shrink-0">
                        {isBn ? '৫' : '5'}
                      </span>
                      <span className="text-xs font-bold text-slate-800">
                        {isBn ? 'কাস্টমারকে দেখানো বার্তা' : 'Customer Popup Message'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setRuleForm((p) => ({
                          ...p,
                          popupTitle: DEFAULT_ORDER_PROTECTION_TEXTS[p.action].title,
                          popupMessage: DEFAULT_ORDER_PROTECTION_TEXTS[p.action].message,
                          touchedPopupText: false,
                        }))
                      }
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B0000] hover:underline cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{isBn ? 'ডিফল্ট বার্তা' : 'Restore Default'}</span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {isBn ? 'শিরোনাম' : 'Title'}
                    </label>
                    <input
                      type="text"
                      value={ruleForm.popupTitle}
                      onChange={(e) =>
                        setRuleForm((p) => ({
                          ...p,
                          popupTitle: e.target.value,
                          touchedPopupText: true,
                        }))
                      }
                      className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-[#8B0000]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      {isBn ? 'বার্তা' : 'Message'}
                    </label>
                    <textarea
                      rows={3}
                      value={ruleForm.popupMessage}
                      onChange={(e) =>
                        setRuleForm((p) => ({
                          ...p,
                          popupMessage: e.target.value,
                          touchedPopupText: true,
                        }))
                      }
                      className="w-full p-3 rounded-xl border border-slate-300 text-sm text-slate-900 leading-relaxed focus:outline-none focus:border-[#8B0000]"
                    />
                  </div>
                </div>

                {ruleFormError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                    {ruleFormError}
                  </div>
                )}
              </div>

              {/* Sticky Bottom Action Bar */}
              <div
                data-testid="protection-rule-modal-footer"
                className="shrink-0 px-4 sm:px-5 py-3.5 border-t border-slate-200 bg-white flex items-center justify-end gap-2.5"
              >
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(false)}
                  className="flex-1 sm:flex-none h-10 px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'save-rule'}
                  className="flex-1 sm:flex-none h-10 px-5 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {busyKey === 'save-rule'
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving...'
                    : isBn
                      ? 'সংরক্ষণ করুন'
                      : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MANUAL RESTRICTION MODAL */}
      {manualModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {isBn ? 'ম্যানুয়াল সীমাবদ্ধতা' : 'Manual Restriction'}
              </h3>
              <button
                type="button"
                onClick={() => setManualModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleManualRestrictSubmit} className="p-4 sm:p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {isBn ? 'ফোন নম্বর *' : 'Phone Number *'}
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={manualPhone}
                  onChange={(e) => {
                    setManualPhone(e.target.value);
                    if (manualError) setManualError('');
                  }}
                  placeholder="01XXXXXXXXX"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#8B0000]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {isBn ? 'অ্যাকশন *' : 'Action *'}
                </label>
                <select
                  value={manualAction}
                  onChange={(e) => setManualAction(e.target.value as OrderProtectionAction)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-[#8B0000]"
                >
                  {ALL_ACTIONS.map((act) => (
                    <option key={act} value={act}>
                      {getActionLabel(act)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  {isBn ? 'কারণ (ঐচ্ছিক)' : 'Reason (optional)'}
                </label>
                <input
                  type="text"
                  value={manualReason}
                  onChange={(e) => setManualReason(e.target.value)}
                  placeholder={isBn ? 'যেমন: বারবার ফোন বন্ধ রাখা' : 'e.g. Repeatedly unreachable'}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-[#8B0000]"
                />
              </div>

              {manualError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                  {manualError}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(false)}
                  className="h-10 px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  {isBn ? 'বাতিল' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={busyKey === 'manual-restrict'}
                  className="h-10 px-5 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {busyKey === 'manual-restrict'
                    ? isBn
                      ? 'সংরক্ষণ হচ্ছে...'
                      : 'Saving...'
                    : isBn
                      ? 'সীমাবদ্ধ করুন'
                      : 'Restrict'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE RULE CONFIRMATION MODAL */}
      {confirmDeleteRule && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              {isBn ? 'নিয়ম মুছে ফেলবেন?' : 'Delete rule?'}
            </h3>
            <p className="text-sm text-slate-600">
              {isBn
                ? `"${confirmDeleteRule.name}" নিয়মটি স্থায়ীভাবে মুছে ফেলা হবে।`
                : `The rule "${confirmDeleteRule.name}" will be permanently deleted.`}
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteRule(null)}
                className="h-9 px-4 rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={busyKey === `delete-${confirmDeleteRule.id}`}
                onClick={handleConfirmDeleteRule}
                className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {isBn ? 'মুছে ফেলুন' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminOrderProtection;
