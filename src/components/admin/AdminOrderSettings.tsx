import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Link2,
  RotateCcw,
  Save,
  Shield,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  DEFAULT_ORDER_SECURITY_SETTINGS,
  OrderSecuritySettings,
  SiteSettings,
} from '../../types';
import { AdminTab } from './AdminSidebar';
import { useLanguage } from '../../context/LanguageContext';

interface AdminOrderSettingsProps {
  settings: SiteSettings;
  onUpdateSettings?: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  canManageSettings?: boolean;
  onSelectTab?: (tab: AdminTab) => void;
  embedded?: boolean;
}

function buildResolvedConfig(settings: SiteSettings): OrderSecuritySettings {
  const saved = settings?.orderSecuritySettings;
  return {
    ...DEFAULT_ORDER_SECURITY_SETTINGS,
    ...(saved || {}),
    advanceDeliveryFeeAmount:
      saved?.advanceDeliveryFeeAmount !== undefined
        ? saved.advanceDeliveryFeeAmount
        : settings?.advanceDeliveryFeeAmount ?? DEFAULT_ORDER_SECURITY_SETTINGS.advanceDeliveryFeeAmount ?? 120,
  };
}

function normalizeComparable(cfg: OrderSecuritySettings): Record<string, unknown> {
  return {
    mobileNumberVerification: Boolean(cfg.mobileNumberVerification),
    locationFieldsRequired: Boolean(cfg.locationFieldsRequired),
    vpnProtection: Boolean(cfg.vpnProtection),
    orderConfirmationSms: Boolean(cfg.orderConfirmationSms),
    duplicateOrderBlock: Boolean(cfg.duplicateOrderBlock),
    duplicateOrderBlockMinutes: Number(cfg.duplicateOrderBlockMinutes),
    courierProtection: Boolean(cfg.courierProtection),
    courierSuccessRatioThreshold: Number(cfg.courierSuccessRatioThreshold),
    blockFakeMobileNumbers: cfg.blockFakeMobileNumbers ?? true,
    advanceDeliveryFeeForHighRisk: cfg.advanceDeliveryFeeForHighRisk ?? false,
    advanceDeliveryFeeAmount: Number(cfg.advanceDeliveryFeeAmount ?? 120),
    minOrderAmount: Number(cfg.minOrderAmount ?? 0),
    codMaxLimit: Number(cfg.codMaxLimit ?? 0),
    codExtraCharge: Number(cfg.codExtraCharge ?? 0),
    autoConfirmVerifiedOrders: Boolean(cfg.autoConfirmVerifiedOrders ?? false),
    autoCancelUnconfirmedHours: Number(cfg.autoCancelUnconfirmedHours ?? 0),
    orderNumberPrefix: String(cfg.orderNumberPrefix ?? 'KB').trim(),
    invoiceFooterText: String(cfg.invoiceFooterText ?? '').trim(),
    stockBehaviorMode: cfg.stockBehaviorMode || 'on_delivery',
    newOrderSoundEnabled: cfg.newOrderSoundEnabled !== false,
  };
}

interface ValidationErrors {
  duplicateOrderBlockMinutes?: string;
  courierSuccessRatioThreshold?: string;
  advanceDeliveryFeeAmount?: string;
  minOrderAmount?: string;
  codMaxLimit?: string;
  codExtraCharge?: string;
  autoCancelUnconfirmedHours?: string;
}

export const AdminOrderSettings: React.FC<AdminOrderSettingsProps> = ({
  settings,
  onUpdateSettings,
  canManageSettings = true,
  onSelectTab,
  embedded = false,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';

  const persistedConfig = useMemo(() => buildResolvedConfig(settings), [settings]);

  const [orderConfig, setOrderConfig] = useState<OrderSecuritySettings>(persistedConfig);
  const [blockMinutesInput, setBlockMinutesInput] = useState<string>(
    String(persistedConfig.duplicateOrderBlockMinutes ?? 15)
  );
  const [successRatioInput, setSuccessRatioInput] = useState<string>(
    String(persistedConfig.courierSuccessRatioThreshold ?? 70)
  );
  const [advanceFeeInput, setAdvanceFeeInput] = useState<string>(
    String(persistedConfig.advanceDeliveryFeeAmount ?? 120)
  );
  const [minOrderInput, setMinOrderInput] = useState<string>(
    String(persistedConfig.minOrderAmount ?? 0)
  );
  const [codMaxLimitInput, setCodMaxLimitInput] = useState<string>(
    String(persistedConfig.codMaxLimit ?? 0)
  );
  const [codExtraChargeInput, setCodExtraChargeInput] = useState<string>(
    String(persistedConfig.codExtraCharge ?? 0)
  );
  const [autoCancelHoursInput, setAutoCancelHoursInput] = useState<string>(
    String(persistedConfig.autoCancelUnconfirmedHours ?? 0)
  );

  const [validationErrors, setValidationErrors] = useState<ValidationErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const [isResetDialogOpen, setIsResetDialogOpen] = useState(false);
  const [localLastSavedAt, setLocalLastSavedAt] = useState<string | undefined>(
    persistedConfig.lastSavedAt || (settings as Record<string, any>)?.updatedAt
  );

  useEffect(() => {
    const resolved = buildResolvedConfig(settings);
    setOrderConfig(resolved);
    setBlockMinutesInput(String(resolved.duplicateOrderBlockMinutes ?? 15));
    setSuccessRatioInput(String(resolved.courierSuccessRatioThreshold ?? 70));
    setAdvanceFeeInput(String(resolved.advanceDeliveryFeeAmount ?? 120));
    setMinOrderInput(String(resolved.minOrderAmount ?? 0));
    setCodMaxLimitInput(String(resolved.codMaxLimit ?? 0));
    setCodExtraChargeInput(String(resolved.codExtraCharge ?? 0));
    setAutoCancelHoursInput(String(resolved.autoCancelUnconfirmedHours ?? 0));
    if (resolved.lastSavedAt) {
      setLocalLastSavedAt(resolved.lastSavedAt);
    }
  }, [settings]);

  const draftConfigForCompare = useMemo<OrderSecuritySettings>(() => {
    return {
      ...orderConfig,
      duplicateOrderBlockMinutes: blockMinutesInput.trim() === '' ? NaN : Number(blockMinutesInput),
      courierSuccessRatioThreshold: successRatioInput.trim() === '' ? NaN : Number(successRatioInput),
      advanceDeliveryFeeAmount: advanceFeeInput.trim() === '' ? NaN : Number(advanceFeeInput),
      minOrderAmount: minOrderInput.trim() === '' ? NaN : Number(minOrderInput),
      codMaxLimit: codMaxLimitInput.trim() === '' ? NaN : Number(codMaxLimitInput),
      codExtraCharge: codExtraChargeInput.trim() === '' ? NaN : Number(codExtraChargeInput),
      autoCancelUnconfirmedHours: autoCancelHoursInput.trim() === '' ? NaN : Number(autoCancelHoursInput),
    };
  }, [
    orderConfig,
    blockMinutesInput,
    successRatioInput,
    advanceFeeInput,
    minOrderInput,
    codMaxLimitInput,
    codExtraChargeInput,
    autoCancelHoursInput,
  ]);

  const hasUnsavedChanges = useMemo(() => {
    const a = normalizeComparable(persistedConfig);
    const b = normalizeComparable(draftConfigForCompare);
    return JSON.stringify(a) !== JSON.stringify(b);
  }, [persistedConfig, draftConfigForCompare]);

  const handleToggle = (key: keyof OrderSecuritySettings) => {
    setOrderConfig((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
    setValidationErrors((prev) => ({ ...prev }));
  };

  const handleFieldChange = <K extends keyof OrderSecuritySettings>(
    key: K,
    value: OrderSecuritySettings[K]
  ) => {
    setOrderConfig((prev) => ({
      ...prev,
      [key]: value,
    }));
  };

  const validateBeforeSave = (): { valid: boolean; errors: ValidationErrors; normalized: OrderSecuritySettings } => {
    const errors: ValidationErrors = {};

    const parsedBlockMin = blockMinutesInput.trim() === '' ? NaN : Number(blockMinutesInput);
    if (
      !Number.isFinite(parsedBlockMin) ||
      !Number.isInteger(parsedBlockMin) ||
      parsedBlockMin < 1 ||
      parsedBlockMin > 1440
    ) {
      errors.duplicateOrderBlockMinutes = isBn
        ? '১–১৪৪০ মিনিটের মধ্যে পূর্ণ সংখ্যা দিন।'
        : 'Enter a whole number between 1 and 1440 minutes.';
    }

    const parsedSuccessRatio = successRatioInput.trim() === '' ? NaN : Number(successRatioInput);
    if (!Number.isFinite(parsedSuccessRatio) || parsedSuccessRatio < 0 || parsedSuccessRatio > 100) {
      errors.courierSuccessRatioThreshold = isBn
        ? '০–১০০ শতাংশের মধ্যে মান দিন।'
        : 'Enter a value between 0 and 100%.';
    }

    const parsedAdvanceFee = advanceFeeInput.trim() === '' ? NaN : Number(advanceFeeInput);
    if (!Number.isFinite(parsedAdvanceFee) || parsedAdvanceFee < 0 || parsedAdvanceFee > 10000) {
      errors.advanceDeliveryFeeAmount = isBn
        ? '০–১০,০০০ টাকার মধ্যে মান দিন।'
        : 'Enter an amount between 0 and 10,000.';
    }

    const parsedMinOrder = minOrderInput.trim() === '' ? 0 : Number(minOrderInput);
    if (!Number.isFinite(parsedMinOrder) || parsedMinOrder < 0) {
      errors.minOrderAmount = isBn ? '০ বা তার বেশি দিন।' : 'Must be 0 or greater.';
    }

    const parsedCodMax = codMaxLimitInput.trim() === '' ? 0 : Number(codMaxLimitInput);
    if (!Number.isFinite(parsedCodMax) || parsedCodMax < 0) {
      errors.codMaxLimit = isBn ? '০ বা তার বেশি দিন।' : 'Must be 0 or greater.';
    }

    const parsedCodCharge = codExtraChargeInput.trim() === '' ? 0 : Number(codExtraChargeInput);
    if (!Number.isFinite(parsedCodCharge) || parsedCodCharge < 0) {
      errors.codExtraCharge = isBn ? '০ বা তার বেশি দিন।' : 'Must be 0 or greater.';
    }

    const parsedAutoCancel = autoCancelHoursInput.trim() === '' ? 0 : Number(autoCancelHoursInput);
    if (!Number.isFinite(parsedAutoCancel) || parsedAutoCancel < 0 || parsedAutoCancel > 720) {
      errors.autoCancelUnconfirmedHours = isBn ? '০–৭২০ ঘণ্টার মধ্যে দিন।' : 'Must be between 0 and 720 hours.';
    }

    const normalized: OrderSecuritySettings = {
      ...orderConfig,
      duplicateOrderBlockMinutes: Number.isFinite(parsedBlockMin) ? Math.round(parsedBlockMin) : 15,
      courierSuccessRatioThreshold: Number.isFinite(parsedSuccessRatio) ? Math.round(parsedSuccessRatio) : 70,
      advanceDeliveryFeeAmount: Number.isFinite(parsedAdvanceFee) ? Math.round(parsedAdvanceFee) : 120,
      minOrderAmount: Number.isFinite(parsedMinOrder) ? Math.round(parsedMinOrder) : 0,
      codMaxLimit: Number.isFinite(parsedCodMax) ? Math.round(parsedCodMax) : 0,
      codExtraCharge: Number.isFinite(parsedCodCharge) ? Math.round(parsedCodCharge) : 0,
      autoCancelUnconfirmedHours: Number.isFinite(parsedAutoCancel) ? Math.round(parsedAutoCancel) : 0,
      orderNumberPrefix: String(orderConfig.orderNumberPrefix || 'KB').trim() || 'KB',
      invoiceFooterText: String(orderConfig.invoiceFooterText || '').trim(),
      stockBehaviorMode: orderConfig.stockBehaviorMode || 'on_delivery',
      newOrderSoundEnabled: orderConfig.newOrderSoundEnabled !== false,
    };

    return {
      valid: Object.keys(errors).length === 0,
      errors,
      normalized,
    };
  };

  const handleSaveSettings = async () => {
    if (!onUpdateSettings || !canManageSettings) return;

    const { valid, errors, normalized } = validateBeforeSave();
    setValidationErrors(errors);
    if (!valid) {
      setSaveSuccess(false);
      setToastNotice(
        isBn
          ? 'লাল চিহ্নিত ফিল্ডগুলোর সঠিক মান দিন।'
          : 'Please correct the highlighted fields before saving.'
      );
      return;
    }

    setIsSaving(true);
    try {
      const savedAtIso = new Date().toISOString();
      const payloadToSave: OrderSecuritySettings = {
        ...normalized,
        lastSavedAt: savedAtIso,
      };

      await onUpdateSettings({
        orderSecuritySettings: payloadToSave,
        // Sync legacy top-level keys (exact existing behavior preserved)
        autoFraudCheckOnOrder: payloadToSave.courierProtection,
        fraudAlertThresholdPercent: payloadToSave.courierSuccessRatioThreshold,
        advanceDeliveryFeeAmount: payloadToSave.advanceDeliveryFeeAmount,
      });

      // Unify Order Settings confirmation SMS switch with SMS Gateway's notifyCustomerOnOrderPlaced
      fetch('/api/sms/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          settings: { notifyCustomerOnOrderPlaced: Boolean(payloadToSave.orderConfirmationSms) },
        }),
      }).catch(() => {});

      setOrderConfig(payloadToSave);
      setLocalLastSavedAt(savedAtIso);
      setSaveSuccess(true);
      setToastNotice(
        isBn ? 'অর্ডার সেটিংস সংরক্ষিত হয়েছে।' : 'Order settings saved.'
      );
      setTimeout(() => {
        setSaveSuccess(false);
        setToastNotice(null);
      }, 3500);
    } catch (err) {
      console.error('Failed to save order security settings:', err);
      setSaveSuccess(false);
      setToastNotice(isBn ? 'সেভ করতে সমস্যা হয়েছে।' : 'Failed to save order settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmReset = () => {
    setOrderConfig({
      ...DEFAULT_ORDER_SECURITY_SETTINGS,
      lastSavedAt: localLastSavedAt,
    });
    setBlockMinutesInput(String(DEFAULT_ORDER_SECURITY_SETTINGS.duplicateOrderBlockMinutes));
    setSuccessRatioInput(String(DEFAULT_ORDER_SECURITY_SETTINGS.courierSuccessRatioThreshold));
    setAdvanceFeeInput(String(DEFAULT_ORDER_SECURITY_SETTINGS.advanceDeliveryFeeAmount ?? 120));
    setMinOrderInput(String(DEFAULT_ORDER_SECURITY_SETTINGS.minOrderAmount ?? 0));
    setCodMaxLimitInput(String(DEFAULT_ORDER_SECURITY_SETTINGS.codMaxLimit ?? 0));
    setCodExtraChargeInput(String(DEFAULT_ORDER_SECURITY_SETTINGS.codExtraCharge ?? 0));
    setAutoCancelHoursInput(String(DEFAULT_ORDER_SECURITY_SETTINGS.autoCancelUnconfirmedHours ?? 0));
    setValidationErrors({});
    setIsResetDialogOpen(false);
  };

  const navigateToTab = (tab: AdminTab) => {
    if (onSelectTab) {
      onSelectTab(tab);
      return;
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'admin');
      url.searchParams.set('tab', tab);
      window.location.href = url.toString();
    } catch {
      // ignore navigation fallback errors
    }
  };

  const renderToggle = (checked: boolean, onChange: () => void, ariaLabel: string) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={!canManageSettings}
      onClick={onChange}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-emerald-600' : 'bg-slate-300'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );

  const relatedSettingsLinks: Array<{ label: string; targetLabel: string; tab: AdminTab }> = [
    {
      label: isBn ? 'ডেলিভারি চার্জ ও ফ্রি ডেলিভারি সীমা' : 'Delivery charges & free delivery threshold',
      targetLabel: isBn ? 'স্টোর সেটিংস' : 'Store Settings',
      tab: 'settings',
    },
    {
      label: isBn ? 'ক্যাশ অন ডেলিভারি চালু বা বন্ধ' : 'Cash on Delivery toggle',
      targetLabel: isBn ? 'পেমেন্ট গেটওয়ে' : 'Payment Gateways',
      tab: 'payment-gateways',
    },
    {
      label: isBn ? 'পেমেন্ট অপশন ও অগ্রিম পেমেন্ট যাচাই' : 'Payment options & advance verification',
      targetLabel: isBn ? 'অগ্রিম পেমেন্ট' : 'Advance Payment',
      tab: 'delivery-advance',
    },
    {
      label: isBn ? 'কনফার্মেশন এসএমএস টেমপ্লেট ও গেটওয়ে' : 'Order confirmation SMS gateway',
      targetLabel: isBn ? 'এসএমএস গেটওয়ে' : 'SMS Gateway',
      tab: 'sms-gateway',
    },
    {
      label: isBn ? 'কুরিয়ার এপিআই ও ফ্রড চেকার লগ' : 'Courier API & fraud checker logs',
      targetLabel: isBn ? 'ফ্রড চেকার' : 'Fraud Checker',
      tab: 'courier-fraud',
    },
    {
      label: isBn ? 'পণ্য স্টক ও লো-স্টক সতর্কতা' : 'Product stock & low-stock alerts',
      targetLabel: isBn ? 'ইনভেন্টরি' : 'Inventory',
      tab: 'inventory',
    },
  ];

  const isDuplicateBlockOn = Boolean(orderConfig.duplicateOrderBlock);
  const isCourierProtectionOn = Boolean(orderConfig.courierProtection);
  const isHighRiskAdvanceOn = Boolean(orderConfig.advanceDeliveryFeeForHighRisk);

  const inputBaseClass =
    'h-10 px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 tabular-nums placeholder:text-slate-400 focus:outline-none focus:border-[#8B0000] disabled:bg-slate-100 disabled:text-slate-500 disabled:cursor-not-allowed';

  return (
    <div
      data-testid="order-settings-section"
      className={embedded ? 'space-y-5 min-w-0' : 'min-w-0 max-w-6xl mx-auto space-y-5 pb-6'}
    >
      {/* Clean Section Header */}
      <div className="flex items-center gap-2.5">
        <div className="w-10 h-10 rounded-xl bg-slate-900/10 text-slate-800 flex items-center justify-center shrink-0">
          <SlidersHorizontal className="w-5 h-5" />
        </div>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          {isBn ? 'অর্ডার সেটিংস' : 'Order Settings'}
        </h2>
      </div>

      {/* Save Feedback Toast */}
      {toastNotice && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl text-sm font-semibold flex items-center justify-between gap-3 border ${
            saveSuccess
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-red-50 text-red-900 border-red-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {saveSuccess ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span className="break-words">{toastNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastNotice(null)}
            className="p-1 rounded-lg hover:bg-black/5 transition-colors cursor-pointer shrink-0"
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* =====================================================================
       * CARD A: নিরাপত্তা ও জালিয়াতি রোধ (8 compact single-row toggles, inline inputs only while ON)
       * =================================================================== */}
      <section
        data-testid="order-settings-card-security"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#8B0000] shrink-0" />
          <h3 className="text-base font-bold text-slate-900">
            {isBn ? 'নিরাপত্তা ও জালিয়াতি রোধ' : 'Security & Fraud Prevention'}
          </h3>
        </div>

        <div className="divide-y divide-slate-100">
          {/* 1. Mobile number verification */}
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-800">
              {isBn ? 'মোবাইল নম্বর ভেরিফিকেশন' : 'Mobile number verification'}
            </span>
            {renderToggle(
              Boolean(orderConfig.mobileNumberVerification),
              () => handleToggle('mobileNumberVerification'),
              isBn ? 'মোবাইল নম্বর ভেরিফিকেশন' : 'Mobile number verification'
            )}
          </div>

          {/* 2. Location fields */}
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-800">
              {isBn ? 'লোকেশন ফিল্ড বাধ্যতামূলক' : 'Require location fields'}
            </span>
            {renderToggle(
              Boolean(orderConfig.locationFieldsRequired),
              () => handleToggle('locationFieldsRequired'),
              isBn ? 'লোকেশন ফিল্ড বাধ্যতামূলক' : 'Require location fields'
            )}
          </div>

          {/* 3. VPN protection */}
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-800">
              {isBn ? 'ভিপিএন প্রটেকশন' : 'VPN protection'}
            </span>
            {renderToggle(
              Boolean(orderConfig.vpnProtection),
              () => handleToggle('vpnProtection'),
              isBn ? 'ভিপিএন প্রটেকশন' : 'VPN protection'
            )}
          </div>

          {/* 4. Order confirmation SMS */}
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-800">
              {isBn ? 'অর্ডার কনফার্মেশন এসএমএস' : 'Order confirmation SMS'}
            </span>
            {renderToggle(
              Boolean(orderConfig.orderConfirmationSms),
              () => handleToggle('orderConfirmationSms'),
              isBn ? 'অর্ডার কনফার্মেশন এসএমএস' : 'Order confirmation SMS'
            )}
          </div>

          {/* 5. Duplicate order block + inline block time ONLY while ON */}
          <div className="px-4 sm:px-5 py-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-sm font-semibold text-slate-800">
                {isBn ? 'ডুপ্লিকেট অর্ডার ব্লক' : 'Duplicate order block'}
              </span>

              <div className="flex items-center gap-2.5 ml-auto">
                {isDuplicateBlockOn && (
                  <div className="flex items-center gap-1.5">
                    <input
                      id="duplicate-order-block-minutes"
                      type="number"
                      min={1}
                      max={1440}
                      disabled={!canManageSettings}
                      value={blockMinutesInput}
                      onChange={(e) => {
                        setBlockMinutesInput(e.target.value);
                        if (validationErrors.duplicateOrderBlockMinutes) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            duplicateOrderBlockMinutes: undefined,
                          }));
                        }
                      }}
                      aria-label={isBn ? 'অর্ডার ব্লক টাইম (মিনিট)' : 'Order block time (minutes)'}
                      className={`w-20 h-9 px-2.5 rounded-lg border text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000] ${
                        validationErrors.duplicateOrderBlockMinutes
                          ? 'border-red-500 bg-red-50/40'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                      {isBn ? 'মিনিট (১–১৪৪০)' : 'min (1–1440)'}
                    </span>
                  </div>
                )}

                {renderToggle(
                  isDuplicateBlockOn,
                  () => handleToggle('duplicateOrderBlock'),
                  isBn ? 'ডুপ্লিকেট অর্ডার ব্লক' : 'Duplicate order block'
                )}
              </div>
            </div>

            {validationErrors.duplicateOrderBlockMinutes && (
              <p className="text-xs font-semibold text-red-600">
                {validationErrors.duplicateOrderBlockMinutes}
              </p>
            )}
          </div>

          {/* 6. Courier protection + inline success rate ONLY while ON */}
          <div className="px-4 sm:px-5 py-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-sm font-semibold text-slate-800">
                {isBn ? 'কুরিয়ার প্রটেকশন' : 'Courier protection'}
              </span>

              <div className="flex items-center gap-2.5 ml-auto">
                {isCourierProtectionOn && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                      {isBn ? 'সাফল্যের হার' : 'Success'}
                    </span>
                    <input
                      id="courier-success-ratio"
                      type="number"
                      min={0}
                      max={100}
                      disabled={!canManageSettings}
                      value={successRatioInput}
                      onChange={(e) => {
                        setSuccessRatioInput(e.target.value);
                        if (validationErrors.courierSuccessRatioThreshold) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            courierSuccessRatioThreshold: undefined,
                          }));
                        }
                      }}
                      aria-label={isBn ? 'সাফল্যের হার (%)' : 'Success rate (%)'}
                      className={`w-18 h-9 px-2.5 rounded-lg border text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000] ${
                        validationErrors.courierSuccessRatioThreshold
                          ? 'border-red-500 bg-red-50/40'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                    <span className="text-xs font-semibold text-slate-500">%</span>
                  </div>
                )}

                {renderToggle(
                  isCourierProtectionOn,
                  () => handleToggle('courierProtection'),
                  isBn ? 'কুরিয়ার প্রটেকশন' : 'Courier protection'
                )}
              </div>
            </div>

            {validationErrors.courierSuccessRatioThreshold && (
              <p className="text-xs font-semibold text-red-600">
                {validationErrors.courierSuccessRatioThreshold}
              </p>
            )}
          </div>

          {/* 7. Invalid / Fake Mobile Number Block */}
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-800">
              {isBn ? 'অবৈধ মোবাইল নম্বর ব্লক' : 'Block invalid mobile numbers'}
            </span>
            {renderToggle(
              orderConfig.blockFakeMobileNumbers ?? true,
              () => handleToggle('blockFakeMobileNumbers'),
              isBn ? 'অবৈধ মোবাইল নম্বর ব্লক' : 'Block invalid mobile numbers'
            )}
          </div>

          {/* 8. High-risk advance delivery fee + inline amount ONLY while ON */}
          <div className="px-4 sm:px-5 py-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-sm font-semibold text-slate-800">
                {isBn ? 'হাই-রিস্কে অগ্রিম ডেলিভারি ফি' : 'High-risk advance delivery fee'}
              </span>

              <div className="flex items-center gap-2.5 ml-auto">
                {isHighRiskAdvanceOn && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-500">৳</span>
                    <input
                      id="high-risk-advance-fee"
                      type="number"
                      min={0}
                      max={10000}
                      disabled={!canManageSettings}
                      value={advanceFeeInput}
                      onChange={(e) => {
                        setAdvanceFeeInput(e.target.value);
                        if (validationErrors.advanceDeliveryFeeAmount) {
                          setValidationErrors((prev) => ({
                            ...prev,
                            advanceDeliveryFeeAmount: undefined,
                          }));
                        }
                      }}
                      aria-label={isBn ? 'অগ্রিম ডেলিভারি ফি (৳)' : 'Advance delivery fee (৳)'}
                      className={`w-22 h-9 px-2.5 rounded-lg border text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#8B0000] ${
                        validationErrors.advanceDeliveryFeeAmount
                          ? 'border-red-500 bg-red-50/40'
                          : 'border-slate-300 bg-white'
                      }`}
                    />
                  </div>
                )}

                {renderToggle(
                  isHighRiskAdvanceOn,
                  () => handleToggle('advanceDeliveryFeeForHighRisk'),
                  isBn ? 'হাই-রিস্কে অগ্রিম ডেলিভারি ফি' : 'High-risk advance delivery fee'
                )}
              </div>
            </div>

            {validationErrors.advanceDeliveryFeeAmount && (
              <p className="text-xs font-semibold text-red-600">
                {validationErrors.advanceDeliveryFeeAmount}
              </p>
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
       * CARD B: অর্ডারের নিয়ম (Tidy 2-column grid, zero helper paragraphs)
       * =================================================================== */}
      <section
        data-testid="order-settings-card-rules"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100">
          <h3 className="text-base font-bold text-slate-900">
            {isBn ? 'অর্ডারের নিয়ম' : 'Order Rules'}
          </h3>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Minimum Order Amount */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="min-order-amount" className="block text-xs font-bold text-slate-700">
                {isBn ? 'সর্বনিম্ন অর্ডার মূল্য (৳)' : 'Minimum order amount (৳)'}
              </label>
              <input
                id="min-order-amount"
                type="number"
                min={0}
                disabled={!canManageSettings}
                value={minOrderInput}
                onChange={(e) => {
                  setMinOrderInput(e.target.value);
                  if (validationErrors.minOrderAmount) {
                    setValidationErrors((prev) => ({ ...prev, minOrderAmount: undefined }));
                  }
                }}
                placeholder={isBn ? '০ = সীমা নেই' : '0 = no minimum'}
                className={`w-full ${inputBaseClass}`}
              />
              {validationErrors.minOrderAmount && (
                <p className="text-xs font-semibold text-red-600">{validationErrors.minOrderAmount}</p>
              )}
            </div>

            {/* Auto-cancel / expiry timer */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="auto-cancel-hours" className="block text-xs font-bold text-slate-700">
                {isBn ? 'অনিশ্চিত অর্ডার বাতিলের সময় (ঘণ্টা, ০–৭২০)' : 'Unconfirmed order expiry (hours, 0–720)'}
              </label>
              <input
                id="auto-cancel-hours"
                type="number"
                min={0}
                max={720}
                disabled={!canManageSettings}
                value={autoCancelHoursInput}
                onChange={(e) => {
                  setAutoCancelHoursInput(e.target.value);
                  if (validationErrors.autoCancelUnconfirmedHours) {
                    setValidationErrors((prev) => ({ ...prev, autoCancelUnconfirmedHours: undefined }));
                  }
                }}
                placeholder={isBn ? '০ = বন্ধ' : '0 = off'}
                className={`w-full ${inputBaseClass}`}
              />
              {validationErrors.autoCancelUnconfirmedHours && (
                <p className="text-xs font-semibold text-red-600">
                  {validationErrors.autoCancelUnconfirmedHours}
                </p>
              )}
            </div>

            {/* COD Max Limit */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="cod-max-limit" className="block text-xs font-bold text-slate-700">
                {isBn ? 'সর্বোচ্চ ক্যাশ অন ডেলিভারি সীমা (৳)' : 'Maximum COD limit (৳)'}
              </label>
              <input
                id="cod-max-limit"
                type="number"
                min={0}
                disabled={!canManageSettings}
                value={codMaxLimitInput}
                onChange={(e) => {
                  setCodMaxLimitInput(e.target.value);
                  if (validationErrors.codMaxLimit) {
                    setValidationErrors((prev) => ({ ...prev, codMaxLimit: undefined }));
                  }
                }}
                placeholder={isBn ? '০ = সীমা নেই' : '0 = no limit'}
                className={`w-full ${inputBaseClass}`}
              />
              {validationErrors.codMaxLimit && (
                <p className="text-xs font-semibold text-red-600">{validationErrors.codMaxLimit}</p>
              )}
            </div>

            {/* COD Extra Charge */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="cod-extra-charge" className="block text-xs font-bold text-slate-700">
                {isBn ? 'অতিরিক্ত ক্যাশ অন ডেলিভারি চার্জ (৳)' : 'Extra COD charge (৳)'}
              </label>
              <input
                id="cod-extra-charge"
                type="number"
                min={0}
                disabled={!canManageSettings}
                value={codExtraChargeInput}
                onChange={(e) => {
                  setCodExtraChargeInput(e.target.value);
                  if (validationErrors.codExtraCharge) {
                    setValidationErrors((prev) => ({ ...prev, codExtraCharge: undefined }));
                  }
                }}
                placeholder={isBn ? '০ = নেই' : '0 = none'}
                className={`w-full ${inputBaseClass}`}
              />
              {validationErrors.codExtraCharge && (
                <p className="text-xs font-semibold text-red-600">{validationErrors.codExtraCharge}</p>
              )}
            </div>

            {/* Order Number Prefix */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="order-number-prefix" className="block text-xs font-bold text-slate-700">
                {isBn ? 'অর্ডার নম্বর প্রিফিক্স' : 'Order number prefix'}
              </label>
              <input
                id="order-number-prefix"
                type="text"
                maxLength={12}
                disabled={!canManageSettings}
                value={orderConfig.orderNumberPrefix ?? 'KB'}
                onChange={(e) => handleFieldChange('orderNumberPrefix', e.target.value.toUpperCase())}
                placeholder="KB"
                className={`w-full font-mono ${inputBaseClass}`}
              />
            </div>

            {/* Stock Behavior Mode */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="stock-behavior-mode" className="block text-xs font-bold text-slate-700">
                {isBn ? 'স্টক সমন্বয়ের নিয়ম' : 'Stock adjustment rule'}
              </label>
              <select
                id="stock-behavior-mode"
                disabled={!canManageSettings}
                value={orderConfig.stockBehaviorMode || 'on_delivery'}
                onChange={(e) =>
                  handleFieldChange(
                    'stockBehaviorMode',
                    e.target.value as 'on_delivery' | 'on_placement' | 'manual'
                  )
                }
                className={`w-full cursor-pointer ${inputBaseClass}`}
              >
                <option value="on_delivery">
                  {isBn ? 'ডেলিভারিতে স্টক কমবে ও রিটার্ন/বাতিলে ফিরবে' : 'Deduct on delivery, restore on return/cancel'}
                </option>
                <option value="on_placement">
                  {isBn ? 'অর্ডার প্লেসে স্টক কমবে' : 'Deduct on order placement'}
                </option>
                <option value="manual">
                  {isBn ? 'ম্যানুয়াল স্টক সমন্বয়' : 'Manual stock adjustment'}
                </option>
              </select>
            </div>
          </div>

          {/* Auto-confirm toggle */}
          <div className="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-800">
              {isBn ? 'যাচাইকৃত অর্ডার স্বয়ংক্রিয় নিশ্চিতকরণ' : 'Auto-confirm verified orders'}
            </span>
            {renderToggle(
              Boolean(orderConfig.autoConfirmVerifiedOrders),
              () => handleToggle('autoConfirmVerifiedOrders'),
              isBn ? 'যাচাইকৃত অর্ডার স্বয়ংক্রিয় নিশ্চিতকরণ' : 'Auto-confirm verified orders'
            )}
          </div>

          {/* New order sound toggle */}
          <div className="pt-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-800">
              {isBn ? 'নতুন অর্ডার সাউন্ড' : 'New order sound'}
            </span>
            {renderToggle(
              orderConfig.newOrderSoundEnabled !== false,
              () => handleFieldChange('newOrderSoundEnabled', orderConfig.newOrderSoundEnabled === false),
              isBn ? 'নতুন অর্ডার সাউন্ড' : 'New order sound'
            )}
          </div>

          {/* Invoice / Receipt Footer Note */}
          <div className="pt-3.5 border-t border-slate-100 space-y-1.5">
            <label htmlFor="invoice-footer-text" className="block text-xs font-bold text-slate-700">
              {isBn ? 'ইনভয়েস ও রসিদ নোট' : 'Invoice & receipt note'}
            </label>
            <textarea
              id="invoice-footer-text"
              rows={2}
              disabled={!canManageSettings}
              value={orderConfig.invoiceFooterText ?? ''}
              onChange={(e) => handleFieldChange('invoiceFooterText', e.target.value)}
              placeholder={
                isBn
                  ? 'যেমন: পণ্য গ্রহণের সময় কুরিয়ারের সামনে যাচাই করে নিন।'
                  : 'e.g. Please inspect your parcel in front of the delivery rider.'
              }
              className="w-full p-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#8B0000] disabled:bg-slate-100 disabled:text-slate-500"
            />
          </div>
        </div>
      </section>

      {/* =====================================================================
       * CARD C: সংযুক্ত পেজ ও লিংক (6 simple full-width link rows)
       * =================================================================== */}
      <section
        data-testid="order-settings-card-links"
        className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-4 border-b border-slate-100 flex items-center gap-2">
          <Link2 className="w-4 h-4 text-slate-500 shrink-0" />
          <h3 className="text-base font-bold text-slate-900">
            {isBn ? 'সংযুক্ত পেজ ও লিংক' : 'Connected Pages & Links'}
          </h3>
        </div>

        <div className="divide-y divide-slate-100">
          {relatedSettingsLinks.map((item) => (
            <button
              key={`${item.tab}-${item.label}`}
              type="button"
              onClick={() => navigateToTab(item.tab)}
              className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <span className="text-sm font-medium text-slate-800 break-words">{item.label}</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 shrink-0">
                <span>{item.targetLabel}</span>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* =====================================================================
       * SINGLE HONEST STICKY BOTTOM SAVE BAR (never contradicts itself)
       * =================================================================== */}
      <div
        data-testid="order-settings-save-bar"
        className="sticky bottom-3 z-20 px-4 py-3 sm:px-5 rounded-2xl bg-white/95 backdrop-blur-xs border border-slate-200 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div
          data-testid="order-settings-save-status"
          className="flex items-center gap-2 text-xs sm:text-sm min-w-0"
        >
          {hasUnsavedChanges ? (
            <>
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span className="font-semibold text-amber-800">
                {isBn ? 'সংরক্ষণ করা হয়নি এমন পরিবর্তন আছে' : 'There are unsaved changes'}
              </span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-semibold text-slate-600">
                {isBn ? 'সব পরিবর্তন সংরক্ষিত হয়েছে' : 'All changes saved'}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={!canManageSettings}
            onClick={() => setIsResetDialogOpen(true)}
            className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-red-700 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{isBn ? 'ডিফল্ট রিসেট' : 'Reset Defaults'}</span>
          </button>

          <button
            type="button"
            disabled={isSaving || !canManageSettings || !hasUnsavedChanges}
            onClick={handleSaveSettings}
            className="h-10 px-5 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            <Save className="w-4 h-4 shrink-0" />
            <span>
              {isSaving
                ? isBn
                  ? 'সংরক্ষণ হচ্ছে...'
                  : 'Saving...'
                : isBn
                  ? 'সেভ সেটিংস'
                  : 'Save Settings'}
            </span>
          </button>
        </div>
      </div>

      {/* Reset Confirmation Dialog */}
      {isResetDialogOpen && (
        <div className="fixed inset-0 z-[100] bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-red-50 text-[#8B0000] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h4 className="text-base font-bold text-slate-900">
                  {isBn ? 'ডিফল্ট সেটিংসে ফিরে যাবেন?' : 'Reset order settings to defaults?'}
                </h4>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  {isBn
                    ? 'সব অর্ডার সেটিংস ডিফল্ট মানে ফিরে যাবে। কার্যকর করতে এরপর সেভ সেটিংসে ক্লিক করতে হবে।'
                    : 'All order settings will revert to default values. Click Save Settings afterward to apply.'}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsResetDialogOpen(false)}
                className="h-10 px-4 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {isBn ? 'বাতিল' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={handleConfirmReset}
                className="h-10 px-4 rounded-xl bg-[#8B0000] hover:bg-[#700000] text-white text-sm font-semibold cursor-pointer"
              >
                {isBn ? 'হ্যাঁ, রিসেট করুন' : 'Yes, Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminOrderSettings;
