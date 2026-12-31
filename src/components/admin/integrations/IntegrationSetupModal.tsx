import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  AlertTriangle,
  Copy,
  Check,
  RefreshCw,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  CheckCircle2,
} from 'lucide-react';
import {
  CATALOGUE_BY_ID,
  type IntegrationCatalogueItem,
  type IntegrationPublicState,
} from '../../../lib/integrationCatalogue.ts';
import {
  connectIntegration,
  saveMetaCapiToken,
} from '../../../lib/integrationsApiClient.ts';
import { signInWithGoogleDrive } from '../../../lib/googleDriveService.ts';
import { APP_ENV, buildBackendApiUrl, IS_PRODUCTION_ENV, IS_TEST_ENV } from '../../../lib/appEnv.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';

interface IntegrationSetupModalProps {
  integrationId: string;
  currentState?: IntegrationPublicState | null;
  onClose: () => void;
  onConnected?: () => void;
  onOpenOwnerTab?: (tabId: string) => void;
  onMetaSettingsSync?: (metaUpdate: {
    pixelId?: string;
    testEventCode?: string;
    capiEnabled?: boolean;
    hasCapiToken?: boolean;
    capiTokenLast4?: string;
    status?: string;
  }) => Promise<void> | void;
}

function generateVerifyTokenValue(): string {
  const bytes = new Uint8Array(12);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return `knx_wa_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function stripLetterPrefix(label: string): string {
  return String(label || '').replace(/^\(?[কখগঘঙচছজঝ]\)?\s*[.)]?\s*/, '').trim();
}

export const IntegrationSetupModal: React.FC<IntegrationSetupModalProps> = ({
  integrationId,
  currentState,
  onClose,
  onConnected,
  onMetaSettingsSync,
}) => {
  const item: IntegrationCatalogueItem | undefined = CATALOGUE_BY_ID[integrationId];

  const secretMeta = currentState?.secretMeta || {};
  const hasSavedSecrets = useMemo(() => {
    return Object.values(secretMeta).some((m) => Boolean(m?.configured));
  }, [secretMeta]);

  const isAlreadySaved = Boolean(
    hasSavedSecrets ||
      (currentState && !currentState.disconnected && currentState.status === 'connected')
  );

  const [publicValues, setPublicValues] = useState<Record<string, any>>({});
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const [isEditingSaved, setIsEditingSaved] = useState<boolean>(() => !isAlreadySaved);
  const [submitting, setSubmitting] = useState(false);
  const [driveLoading, setDriveLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    const savedPub = currentState?.publicConfig || {};
    const initialPub: Record<string, any> = { ...savedPub };


    if (item.modeSelector && !initialPub[item.modeSelector.field]) {
      initialPub[item.modeSelector.field] = item.modeSelector.defaultValue;
    }
    if (item.supportsSandboxToggle && !initialPub.environment) {
      initialPub.environment = IS_PRODUCTION_ENV ? 'live' : 'sandbox';
    }
    if (item.autoVerifyTokenField && !initialPub[item.autoVerifyTokenField]) {
      initialPub[item.autoVerifyTokenField] = generateVerifyTokenValue();
    }
    if (item.id === 'turnstile') {
      if (initialPub.protectCheckout === undefined) initialPub.protectCheckout = true;
      if (initialPub.protectLogin === undefined) initialPub.protectLogin = true;
      if (initialPub.protectRegister === undefined) initialPub.protectRegister = true;
    }

    if (item.id === 'pathao' && IS_TEST_ENV && (!initialPub.baseUrl || String(initialPub.baseUrl).includes('api-hermes.pathao.com'))) { initialPub.baseUrl = 'https://courier-api-sandbox.pathao.com'; initialPub.environment = 'sandbox'; } if (item.id === 'pathao' && IS_TEST_ENV && (!initialPub.baseUrl || String(initialPub.baseUrl).includes('api-hermes.pathao.com'))) { initialPub.baseUrl = 'https://courier-api-sandbox.pathao.com'; initialPub.environment = 'sandbox'; } setPublicValues(initialPub);
    setSecretValues({});
    setRevealedSecrets({});
    setIsEditingSaved(!isAlreadySaved);
    setErrorMsg(null);
  }, [integrationId, item, currentState?.publicConfig, isAlreadySaved]);

  const activeModeValue = useMemo(() => {
    if (!item?.modeSelector) return '';
    return String(publicValues[item.modeSelector.field] || item.modeSelector.defaultValue);
  }, [item, publicValues]);

  const visibleFields = useMemo(() => {
    if (!item) return [];
    return item.fields.filter((f) => {
      if (!f.whenMode) return true;
      const currentVal = String(publicValues[f.whenMode.field] || item.modeSelector?.defaultValue || '');
      return f.whenMode.values.includes(currentVal);
    });
  }, [item, publicValues]);

  if (!item) return null;

  const isLockedView = isAlreadySaved && !isEditingSaved;
  const isTestCredEnv =
    currentState?.extraMetrics?.environment === 'test' ||
    (currentState?.extraMetrics?.environment !== 'production' && !IS_PRODUCTION_ENV);

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://kenaxbd.com';

  const webhookCopyUrl =
    item.id === 'whatsapp'
      ? `${origin}/api/webhooks/whatsapp`
      : item.id === 'telegram'
        ? `${origin}/api/telegram/webhook`
        : item.id === 'steadfast'
          ? `${origin}/api/courier/steadfast-webhook`
          : null;

  const handleCopy = (val: string, key: string) => {
    if (!val) return;
    navigator.clipboard.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleStartEditSaved = () => {
    setSecretValues({});
    setRevealedSecrets({});
    setErrorMsg(null);
    setIsEditingSaved(true);
  };

  const handleCancelEditSaved = () => {
    const savedPub = currentState?.publicConfig || {};
    setPublicValues({ ...savedPub });
    setSecretValues({});
    setRevealedSecrets({});
    setErrorMsg(null);
    setIsEditingSaved(false);
  };

  const handleGoogleDriveOAuth = async () => {
    setDriveLoading(true);
    setErrorMsg(null);
    try {
      const authRes = await signInWithGoogleDrive();
      if (!authRes?.accessToken) {
        setErrorMsg('Google Drive অনুমোদন থেকে টোকেন পাওয়া যায়নি।');
        return;
      }
      const nextPub = {
        ...publicValues,
        userEmail: authRes.user?.email || publicValues.userEmail || '',
      };
      setPublicValues(nextPub);
      setSecretValues((prev) => ({ ...prev, token: authRes.accessToken }));

      const res = await connectIntegration('google_drive', nextPub, {
        token: authRes.accessToken,
      });
      if (res.ok && res.result?.ok) {
        onConnected?.();
        onClose();
      } else {
        setErrorMsg(
          res.result?.messageBn || res.error || 'Google Drive সংযোগ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।'
        );
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google Drive লগইন বাতিল বা ব্যর্থ হয়েছে।');
    } finally {
      setDriveLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || isLockedView) return;

    const cleanPublic: Record<string, any> = {
      ...publicValues,
      ...(item.id === 'payverify' ? { environment: APP_ENV } : {}),
    };
    const cleanSecrets: Record<string, string> = {};

    for (const f of visibleFields) {
      if (f.secret) {
        const val = String(secretValues[f.key] || '').trim();
        if (val) {
          cleanSecrets[f.key] = val;
        }
      }
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      if (item.id === 'meta_ads') {
        const cleanPixelId = String(cleanPublic.pixelId || '').trim();
        const cleanTestCode = String(cleanPublic.testEventCode || '').trim();
        const cleanToken = String(cleanSecrets.capiToken || '').trim();

        if (!cleanToken && !isAlreadySaved) {
          setErrorMsg('সঠিক CAPI Access Token দিন (কমপক্ষে ১২ অক্ষর)।');
          setSubmitting(false);
          return;
        }

        if (cleanToken) {
          if (cleanToken.length < 12 || /\s/.test(cleanToken)) {
            setErrorMsg('CAPI Access Token কমপক্ষে ১২ অক্ষরের হতে হবে এবং স্পেস থাকা যাবে না।');
            setSubmitting(false);
            return;
          }
          const tokenRes = await saveMetaCapiToken(cleanToken, cleanPixelId || undefined);
          if (tokenRes.ok !== true || tokenRes.configured !== true) {
            setErrorMsg(
              tokenRes.error ||
                tokenRes.messageBn ||
                'Worker-এ CAPI টোকেন সংরক্ষণ ব্যর্থ হয়েছে।'
            );
            setSubmitting(false);
            return;
          }
          await onMetaSettingsSync?.({
            pixelId: cleanPixelId || undefined,
            testEventCode: cleanTestCode,
            capiEnabled: true,
            hasCapiToken: true,
            capiTokenLast4: tokenRes.last4 || cleanToken.slice(-4),
            status: tokenRes.verified === true ? 'connected' : 'partial',
          });
        } else {
          await onMetaSettingsSync?.({
            pixelId: cleanPixelId || undefined,
            testEventCode: cleanTestCode,
          });
        }

        setSecretValues({});
        setIsEditingSaved(false);
        onConnected?.();
        onClose();
        return;
      }

      const res = await connectIntegration(item.id, cleanPublic, cleanSecrets);
      const ok = Boolean(res.ok && res.result?.ok);
      if (ok) {
        setSecretValues({});
        setIsEditingSaved(false);
        onConnected?.();
        onClose();
      } else {
        setErrorMsg(res.result?.messageBn || res.error || 'সংযোগ যাচাই ব্যর্থ হয়েছে।');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'সার্ভারে সংযোগ ব্যর্থ হয়েছে।');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`fixed z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        IS_TEST_ENV ? 'top-9 md:top-8 bottom-0 left-0 right-0' : 'inset-0'
      }`}
      onClick={submitting ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl flex flex-col"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>

        {/* Minimal Header: Official Logo + Name + Environment Pill + Close */}
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <IntegrationLogo id={item.id} size="sm" />
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
              {item.name}
            </h3>
            {isTestCredEnv && (
              <span
                data-testid="integration-modal-env-badge"
                className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider leading-none shrink-0 bg-amber-100 text-amber-900 border border-amber-300"
              >
                TEST
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] hover:bg-[#EAE0C8]/60 text-slate-700 flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          {/* Saved & Locked Status Bar */}
          {isAlreadySaved && (
            <div
              data-testid="saved-credentials-status-bar"
              className="rounded-xl border border-teal-200 bg-teal-50/80 px-3.5 py-2.5 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                {isLockedView ? (
                  <Lock className="w-4 h-4 text-[#0F766E] shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-[#0F766E] shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-extrabold text-[#0F766E]">
                      সেট করা আছে
                    </span>
                    {isTestCredEnv && (
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider leading-none bg-amber-100 text-amber-900 border border-amber-300">
                        TEST
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 leading-tight mt-0.5">
                    {isLockedView
                      ? 'ক্রেডেনশিয়াল সুরক্ষিতভাবে সংরক্ষিত ও লক করা আছে।'
                      : 'নতুন তথ্য লিখে সংরক্ষণ করলে পুরোনো মান প্রতিস্থাপিত হবে।'}
                  </p>
                </div>
              </div>

              {isLockedView ? (
                <button
                  type="button"
                  data-testid="edit-saved-credentials-btn"
                  onClick={handleStartEditSaved}
                  className="min-h-[34px] px-3 rounded-lg bg-white hover:bg-teal-100/60 border border-[#0F766E]/30 text-[#0F766E] text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>পরিবর্তন করুন</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelEditSaved}
                  className="min-h-[34px] px-2.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-600 text-xs font-bold cursor-pointer shrink-0"
                >
                  বাতিল
                </button>
              )}
            </div>
          )}

          {/* Google Drive 1-Click OAuth */}
          {item.id === 'google_drive' && (
            <button
              type="button"
              disabled={driveLoading || submitting || isLockedView}
              onClick={handleGoogleDriveOAuth}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {driveLoading ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <ExternalLink className="w-4 h-4" />
              )}
              <span>
                {driveLoading ? 'সংযোগ হচ্ছে...' : 'Google অ্যাকাউন্ট দিয়ে সংযোগ'}
              </span>
            </button>
          )}

          {/* Optional Mode Selector (clean, no letter prefixes) */}
          {item.modeSelector && (
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-slate-800">
                {item.modeSelector.labelBn}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {item.modeSelector.options.map((opt) => {
                  const active = activeModeValue === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      disabled={isLockedView}
                      onClick={() =>
                        setPublicValues((prev) => ({
                          ...prev,
                          [item.modeSelector!.field]: opt.value,
                        }))
                      }
                      className={`min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs font-bold transition-colors disabled:opacity-60 ${
                        isLockedView ? 'cursor-not-allowed' : 'cursor-pointer'
                      } ${
                        active
                          ? 'bg-teal-50 border-[#0F766E] text-[#0F766E]'
                          : 'bg-white border-[#EAE0C8] text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {stripLetterPrefix(opt.labelBn)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Required Fields ONLY */}
          <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 space-y-3.5">
            {item.id === 'meta_ads' && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-mono text-slate-600 break-all">
                <span className="font-semibold text-slate-800">POST </span>
                {buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token')}
              </div>
            )}
            {visibleFields.map((field) => {
              if (field.type === 'checkbox') {
                return (
                  <label
                    key={field.key}
                    className={`flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 min-h-[44px] ${
                      isLockedView ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
                    }`}
                  >
                    <span className="text-xs font-bold text-slate-800">{field.labelBn}</span>
                    <input
                      type="checkbox"
                      disabled={isLockedView}
                      checked={Boolean(publicValues[field.key])}
                      onChange={(e) =>
                        setPublicValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer disabled:cursor-not-allowed"
                    />
                  </label>
                );
              }

              if (field.type === 'select') {
                return (
                  <div key={field.key}>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      {field.labelBn}
                      {field.required && <span className="text-rose-600 ml-0.5">*</span>}
                    </label>
                    <select
                      disabled={isLockedView}
                      value={String(publicValues[field.key] || field.options?.[0]?.value || '')}
                      onChange={(e) =>
                        setPublicValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E] font-semibold disabled:opacity-70 disabled:cursor-not-allowed"
                    >
                      {(field.options || []).map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.labelBn}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              }

              const isSecret = Boolean(field.secret);
              const isRevealed = Boolean(revealedSecrets[field.key]);
              const existingMeta = secretMeta[field.key];
              const isStored = Boolean(isSecret && existingMeta?.configured);
              // Reconnect/edit of an already-saved integration: a blank secret
              // field means "keep the saved value" (Worker reuses it), so it
              // must not block saving with HTML required validation. This
              // covers secrets whose per-field meta is missing (e.g.
              // Messenger verifyToken) while the integration is connected.
              const canReuseSaved = Boolean(isSecret && (isStored || isAlreadySaved));
              const maskedDisplay = isStored ? `••••••••${existingMeta.last4}` : '';
              const val = isSecret
                ? isLockedView && isStored
                  ? maskedDisplay
                  : secretValues[field.key] ?? ''
                : String(publicValues[field.key] ?? '');

              return (
                <div key={field.key}>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-bold text-slate-800">
                      {field.labelBn}
                      {field.required && !canReuseSaved && <span className="text-rose-600 ml-0.5">*</span>}
                    </label>
                    {isStored && (
                      <span
                        data-testid={`secret-saved-badge-${field.key}`}
                        className="text-[11px] font-mono font-bold text-[#0F766E] bg-teal-50 border border-teal-200 px-2 py-0.5 rounded"
                      >
                        সেট করা আছে ••••{existingMeta.last4}
                      </span>
                    )}
                  </div>

                  <div className="relative flex items-center gap-2">
                    <input
                      type={
                        isSecret
                          ? isLockedView && isStored
                            ? 'text'
                            : isRevealed
                              ? 'text'
                              : 'password'
                          : field.type
                      }
                      value={val}
                      readOnly={isLockedView}
                      disabled={isLockedView}
                      autoComplete="off"
                      required={Boolean(field.required && !canReuseSaved && !isLockedView)}
                      placeholder={
                        isStored
                          ? isLockedView
                            ? maskedDisplay
                            : `নতুন মান লিখুন (বর্তমান: ••••${existingMeta.last4})`
                          : canReuseSaved
                            ? 'খালি রাখলে আগের সেভ করা মানই থাকবে'
                            : field.placeholder || ''
                      }
                      onChange={(e) => {
                        if (isLockedView) return;
                        const nextVal = e.target.value;
                        if (isSecret) {
                          setSecretValues((prev) => ({ ...prev, [field.key]: nextVal }));
                        } else {
                          setPublicValues((prev) => ({ ...prev, [field.key]: nextVal }));
                        }
                      }}
                      className={`w-full min-h-[44px] px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 focus:outline-none focus:border-[#0F766E] ${
                        isLockedView
                          ? 'bg-slate-100/90 text-slate-600 cursor-not-allowed'
                          : 'bg-slate-50 focus:bg-white'
                      } ${isSecret && !isLockedView ? 'pr-10' : ''}`}
                    />
                    {isSecret && !isLockedView && (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedSecrets((prev) => ({ ...prev, [field.key]: !prev[field.key] }))
                        }
                        aria-label={isRevealed ? 'লুকান' : 'দেখুন'}
                        className="absolute right-2.5 p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {isRevealed ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    )}
                    {item.autoVerifyTokenField === field.key && (
                      <button
                        type="button"
                        onClick={() => handleCopy(String(publicValues[field.key] || ''), 'verify_tok')}
                        aria-label="কপি করুন"
                        className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedKey === 'verify_tok' ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                  {field.hintBn && (
                    <p className="mt-1 text-[11px] text-slate-500 leading-snug">{field.hintBn}</p>
                  )}
                </div>
              );
            })}

            {webhookCopyUrl && (
              <div className="pt-1 border-t border-slate-100">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  Webhook URL
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={webhookCopyUrl}
                    className="flex-1 min-h-[40px] px-3 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopy(webhookCopyUrl, 'wh_url')}
                    aria-label="Webhook URL কপি করুন"
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedKey === 'wh_url' ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>কপি</span>
                  </button>
                </div>
              </div>
            )}
            {item.id === 'payverify' &&
              (() => {
                const pvMethods: Record<string, string> =
                  currentState?.extraMetrics?.methods || currentState?.publicConfig?.methods || {};
                const rows = [
                  { key: 'bkash', label: 'bKash' },
                  { key: 'nagad', label: 'Nagad' },
                  { key: 'rocket', label: 'Rocket' },
                  { key: 'upay', label: 'Upay' },
                ].filter((m) => Boolean(String(pvMethods[m.key] || '').trim()));
                if (rows.length === 0) return null;
                return (
                  <div
                    data-testid="payverify-connected-methods"
                    className="pt-2 border-t border-slate-100 space-y-2"
                  >
                    <div className="text-[11px] font-bold text-slate-600">
                      সিঙ্ক করা নম্বরসমূহ
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {rows.map((m) => (
                        <div
                          key={m.key}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <IntegrationLogo id={m.key} size="sm" uniform />
                            <span className="text-xs font-bold text-slate-800">{m.label}</span>
                          </div>
                          <span className="text-xs font-mono font-bold text-[#0F766E] shrink-0">
                            {pvMethods[m.key]}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
          </div>

          {/* Inline Error (stays open on failure) */}
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Primary Action: Locked view shows Edit / পরিবর্তন করুন; Editable view shows Save & Connect */}
          {isLockedView ? (
            <button
              type="button"
              onClick={handleStartEditSaved}
              className="w-full min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
              <span>পরিবর্তন করুন</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>
                {submitting
                  ? 'সংযোগ হচ্ছে...'
                  : isAlreadySaved
                    ? 'সংরক্ষণ ও আপডেট করুন'
                    : 'সংযোগ করুন'}
              </span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
