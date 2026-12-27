import React, { useState } from 'react';
import {
  X,
  KeyRound,
  Trash2,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  Send,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  CATALOGUE_BY_ID,
  type IntegrationPublicState,
} from '../../../lib/integrationCatalogue.ts';
import {
  replaceIntegrationKey,
  revokeIntegrationKey,
  disconnectIntegration,
  saveMetaCapiToken,
  sendMailchimpBulkOffer,
} from '../../../lib/integrationsApiClient.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';
import { buildBackendApiUrl, IS_TEST_ENV } from '../../../lib/appEnv.ts';

// ---------------------------------------------------------------------------
// 1. Key Management Modal (Masked ••••last4 only + Replace Key + 2-Step Revoke)
// ---------------------------------------------------------------------------
export interface KeyTokenStateChange {
  integrationId: string;
  configured: boolean;
  last4: string;
  verified?: boolean;
  status?: string;
  messageBn?: string;
}

interface KeyManagementModalProps {
  integration: IntegrationPublicState;
  onClose: () => void;
  onUpdated?: () => void;
  onTokenStateChanged?: (state: KeyTokenStateChange) => void;
}

export const KeyManagementModal: React.FC<KeyManagementModalProps> = ({
  integration,
  onClose,
  onUpdated,
  onTokenStateChanged,
}) => {
  const baseIntegrationId = String(integration.id || '').replace(/_(test|production)$/i, '');
  const isMetaAds = baseIntegrationId === 'meta_ads';

  const [savedSecretOverrides, setSavedSecretOverrides] = useState<
    Record<string, { configured: boolean; last4: string }>
  >({});

  const catFields =
    CATALOGUE_BY_ID[integration.id]?.fields || CATALOGUE_BY_ID[baseIntegrationId]?.fields || [];
  const secretFieldDefs: Array<{
    key: string;
    label: string;
    placeholder: string;
    configured: boolean;
    last4: string;
  }> = [];
  const seenKeys = new Set<string>();
  for (const f of catFields) {
    if (!f.secret) continue;
    seenKeys.add(f.key);
    const meta = savedSecretOverrides[f.key] ?? integration.secretMeta?.[f.key];
    secretFieldDefs.push({
      key: f.key,
      label: isMetaAds && f.key === 'capiToken' ? 'CAPI Access Token' : f.labelBn || f.key,
      placeholder:
        isMetaAds && f.key === 'capiToken'
          ? 'CAPI Access Token'
          : f.placeholder || 'নতুন Key লিখুন',
      configured: Boolean(meta?.configured),
      last4: meta?.last4 || '',
    });
  }
  for (const [k, meta] of Object.entries(integration.secretMeta || {})) {
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    const resolved = savedSecretOverrides[k] ?? meta;
    secretFieldDefs.push({
      key: k,
      label: isMetaAds && k === 'capiToken' ? 'CAPI Access Token' : k,
      placeholder: isMetaAds && k === 'capiToken' ? 'CAPI Access Token' : 'নতুন Key লিখুন',
      configured: Boolean(resolved?.configured),
      last4: resolved?.last4 || '',
    });
  }
  // Guarantee Meta CAPI token input is always available even if catalogue lookup fails
  if (isMetaAds && !seenKeys.has('capiToken')) {
    const resolved = savedSecretOverrides.capiToken ?? integration.secretMeta?.capiToken;
    secretFieldDefs.push({
      key: 'capiToken',
      label: 'CAPI Access Token',
      placeholder: 'CAPI Access Token',
      configured: Boolean(resolved?.configured),
      last4: resolved?.last4 || '',
    });
  }
  const hasAnyConfiguredSecret = secretFieldDefs.some((f) => f.configured);

  const [replacementSecrets, setReplacementSecrets] = useState<Record<string, string>>({});
  const [visibleFields, setVisibleFields] = useState<Record<string, boolean>>({});
  const [submitting, setSubmitting] = useState(false);
  const [confirmRevokeStep, setConfirmRevokeStep] = useState<0 | 1>(0);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: Record<string, string> = {};
    for (const [k, v] of Object.entries(replacementSecrets)) {
      if (v.trim()) cleaned[k] = v.trim();
    }
    if (Object.keys(cleaned).length === 0) {
      setFeedback({
        ok: false,
        text: isMetaAds
          ? 'সঠিক CAPI Access Token দিন। (Enter a valid CAPI Access Token.)'
          : 'নতুন Key দিন। (Enter a new key.)',
      });
      return;
    }
    if (isMetaAds && cleaned.capiToken) {
      if (cleaned.capiToken.length < 12 || /\s/.test(cleaned.capiToken)) {
        setFeedback({
          ok: false,
          text: 'CAPI Access Token কমপক্ষে ১২ অক্ষরের হতে হবে এবং স্পেস থাকা যাবে না।',
        });
        return;
      }
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      if (isMetaAds && cleaned.capiToken) {
        const res = await saveMetaCapiToken(
          cleaned.capiToken,
          String(integration.publicConfig?.pixelId || '')
        );
        const ok = res.ok === true && res.configured === true;
        const savedLast4 = res.last4 || cleaned.capiToken.slice(-4);
        setFeedback({
          ok,
          text:
            res.messageBn ||
            res.error ||
            (ok
              ? `CAPI Access Token সংরক্ষিত হয়েছে (Set ••••${savedLast4})।`
              : 'Worker-এ CAPI টোকেন সংরক্ষণ ব্যর্থ হয়েছে।'),
        });
        if (ok) {
          setSavedSecretOverrides((prev) => ({
            ...prev,
            capiToken: { configured: true, last4: savedLast4 },
          }));
          setReplacementSecrets({});
          setVisibleFields({});
          setConfirmRevokeStep(0);
          onTokenStateChanged?.({
            integrationId: baseIntegrationId,
            configured: true,
            last4: savedLast4,
            verified: res.verified === true,
            status: res.status || (res.verified === true ? 'connected' : 'partial'),
            messageBn: res.messageBn,
          });
          onUpdated?.();
        }
        return;
      }
      const res = await replaceIntegrationKey(baseIntegrationId, cleaned);
      const ok = Boolean(res.ok && res.result?.ok);
      setFeedback({
        ok,
        text:
          res.result?.messageBn ||
          res.error ||
          (ok ? 'নতুন Key যাচাই ও সংরক্ষণ হয়েছে।' : 'নতুন Key যাচাই ব্যর্থ হয়েছে।'),
      });
      if (ok) {
        const nextOverrides: Record<string, { configured: boolean; last4: string }> = {};
        for (const [k, val] of Object.entries(cleaned)) {
          nextOverrides[k] = { configured: true, last4: val.slice(-4) };
        }
        setSavedSecretOverrides((prev) => ({ ...prev, ...nextOverrides }));
        setReplacementSecrets({});
        setVisibleFields({});
        setConfirmRevokeStep(0);
        onUpdated?.();
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'Key পরিবর্তন ব্যর্থ হয়েছে।' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async () => {
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await revokeIntegrationKey(baseIntegrationId);
      if (res.ok) {
        setConfirmRevokeStep(0);
        const cleared: Record<string, { configured: boolean; last4: string }> = {};
        for (const f of secretFieldDefs) {
          cleared[f.key] = { configured: false, last4: '' };
        }
        setSavedSecretOverrides(cleared);
        setReplacementSecrets({});
        onTokenStateChanged?.({
          integrationId: baseIntegrationId,
          configured: false,
          last4: '',
          verified: false,
          status: 'not_connected',
          messageBn: 'Key মুছে ফেলা হয়েছে।',
        });
        onUpdated?.();
        setFeedback({ ok: true, text: 'Key স্থায়ীভাবে মুছে ফেলা হয়েছে।' });
        onClose();
      } else {
        setFeedback({ ok: false, text: res.error || 'Key মুছে ফেলা যায়নি।' });
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'Key মুছে ফেলা ব্যর্থ হয়েছে।' });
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
        data-testid="key-management-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id={baseIntegrationId} size="sm" />
            <h3 className="text-base font-extrabold text-slate-900 truncate">
              {integration.name} — {hasAnyConfiguredSecret ? 'Replace Key' : 'Add Key'}
            </h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <form onSubmit={handleReplace} className="rounded-2xl bg-white border border-[#EAE0C8] p-4 space-y-3">
            {isMetaAds && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-mono text-slate-600 break-all">
                <span className="font-semibold text-slate-800">POST </span>
                {buildBackendApiUrl('/api/admin/integrations/meta_ads/capi-token')}
              </div>
            )}
            {secretFieldDefs.length === 0 ? (
              <p className="text-xs text-slate-500">এই ইন্টিগ্রেশনে কোনো গোপন Key ফিল্ড নেই।</p>
            ) : (
              secretFieldDefs.map((field) => {
                const isShown = Boolean(visibleFields[field.key]);
                return (
                  <div key={field.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <label
                        htmlFor={`key-modal-input-${field.key}`}
                        className="font-bold text-slate-800 truncate"
                      >
                        {field.label}
                      </label>
                      <span
                        data-testid={`key-modal-status-${field.key}`}
                        className={`font-mono font-bold shrink-0 ${
                          field.configured ? 'text-[#0F766E]' : 'text-amber-700'
                        }`}
                      >
                        {field.configured
                          ? `Set ••••${field.last4 || '••••'}`
                          : 'Not set'}
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        id={`key-modal-input-${field.key}`}
                        data-testid={`key-modal-input-${field.key}`}
                        type={isShown ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={replacementSecrets[field.key] || ''}
                        onChange={(e) => {
                          setReplacementSecrets((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }));
                          if (feedback && !feedback.ok) setFeedback(null);
                        }}
                        placeholder={field.placeholder}
                        className="w-full min-h-[44px] pl-3 pr-11 py-2 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                      />
                      <button
                        type="button"
                        aria-label={isShown ? 'লুকান' : 'দেখুন'}
                        onClick={() =>
                          setVisibleFields((prev) => ({ ...prev, [field.key]: !prev[field.key] }))
                        }
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-200/70 flex items-center justify-center cursor-pointer"
                      >
                        {isShown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            {secretFieldDefs.length > 0 && (
              <button
                type="submit"
                data-testid="key-modal-save-btn"
                disabled={submitting}
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {submitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                <span>Save Key</span>
              </button>
            )}
          </form>

          {/* 2-Step Confirmed Revoke Key (only shown when a secret is stored) */}
          {hasAnyConfiguredSecret && (
            <div className="rounded-2xl bg-rose-50/70 border border-rose-200 p-4 space-y-2.5">
              <div className="text-xs font-extrabold text-rose-900">
                Delete saved key
              </div>
              {confirmRevokeStep === 0 ? (
                <button
                  type="button"
                  data-testid="key-modal-delete-btn"
                  disabled={submitting}
                  onClick={() => setConfirmRevokeStep(1)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 text-rose-700 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="key-modal-confirm-delete-btn"
                    disabled={submitting}
                    onClick={handleRevoke}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    Confirm Delete
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setConfirmRevokeStep(0)}
                    className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          {feedback && (
            <div
              role="status"
              data-testid="key-modal-feedback"
              className={`rounded-xl border p-3 text-xs font-semibold flex items-start gap-2 ${
                feedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Disconnect Confirmation Modal (with Muse OWNER ACTION Snippet)
// ---------------------------------------------------------------------------
interface DisconnectConfirmModalProps {
  integration: IntegrationPublicState;
  museWorkerSnippet?: string;
  onClose: () => void;
  onDisconnected?: () => void;
}

export const DisconnectConfirmModal: React.FC<DisconnectConfirmModalProps> = ({
  integration,
  museWorkerSnippet,
  onClose,
  onDisconnected,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const snippetToShow = integration.id === 'muse' ? museWorkerSnippet || '' : '';

  const handleConfirm = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await disconnectIntegration(integration.id);
      if (res.ok) {
        onDisconnected?.();
        onClose();
      } else {
        setErrorMsg(res.error || 'সংযোগ বিচ্ছিন্ন করা যায়নি।');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'সংযোগ বিচ্ছিন্ন ব্যর্থ হয়েছে।');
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
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[90vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id={integration.id} size="sm" />
            <h3 className="text-base font-extrabold text-slate-900 truncate">
              {integration.name} বিচ্ছিন্ন করবেন?
            </h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 p-4 space-y-2 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {integration.id === 'muse' && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/60 px-3 py-2 text-xs font-extrabold text-amber-950 dark:text-amber-200">
                Disconnect করলে Muse আর দোকানের তথ্য পড়তে পারবে না।
              </div>
            )}
            {integration.id === 'payverify' && (
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700/60 px-3 py-2 text-xs font-extrabold text-amber-950 dark:text-amber-200">
                Disconnect করলে Store Key মুছে যাবে এবং Payment Gateways ট্যাব ম্যানুয়াল নম্বরে ফিরে যাবে।
              </div>
            )}
            <p>
              সংযোগ বিচ্ছিন্ন করলে এটি আর কাজ করবে না। আপনার সংরক্ষিত অর্ডার, টেমপ্লেট বা লগ মুছে যাবে না।
            </p>
          </div>

          {snippetToShow && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-amber-950">
                  Muse Worker গার্ড কোড
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(snippetToShow).catch(() => {});
                    setCopiedSnippet(true);
                    setTimeout(() => setCopiedSnippet(false), 1600);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-[11px] font-bold text-amber-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  {copiedSnippet ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedSnippet ? 'কপি হয়েছে' : 'কপি'}</span>
                </button>
              </div>
              <pre className="text-[11px] font-mono bg-white border border-amber-200 rounded-lg p-2.5 overflow-x-auto text-slate-800 whitespace-pre-wrap">
                {snippetToShow}
              </pre>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs font-semibold text-rose-900">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirm}
              className="min-h-[44px] px-5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>Disconnect নিশ্চিত করুন</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Mailchimp Bulk Offer Modal
// ---------------------------------------------------------------------------
interface MailchimpOfferModalProps {
  subscriberCount: number;
  onClose: () => void;
  onSent?: () => void;
}

export const MailchimpOfferModal: React.FC<MailchimpOfferModalProps> = ({
  subscriberCount,
  onClose,
  onSent,
}) => {
  const [subject, setSubject] = useState('');
  const [html, setHtml] = useState('');
  const [fromName, setFromName] = useState('KenaX BD');
  const [replyTo, setReplyTo] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmed || sending || !subject.trim() || !html.trim()) return;
    setSending(true);
    setResult(null);
    try {
      const res = await sendMailchimpBulkOffer({
        subject: subject.trim(),
        html: html.trim(),
        fromName: fromName.trim(),
        replyTo: replyTo.trim(),
        confirmed: true,
      });
      if (res.ok) {
        setResult({
          ok: true,
          text: res.result?.messageBn || 'Mailchimp ক্যাম্পেইন পাঠানো হয়েছে।',
        });
        onSent?.();
      } else {
        setResult({ ok: false, text: res.error || 'অফার ইমেইল পাঠানো যায়নি।' });
      }
    } catch (err: any) {
      setResult({ ok: false, text: err?.message || 'ক্যাম্পেইন পাঠাতে ত্রুটি হয়েছে।' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className={`fixed z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        IS_TEST_ENV ? 'top-9 md:top-8 bottom-0 left-0 right-0' : 'inset-0'
      }`}
      onClick={sending ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id="mailchimp" size="sm" />
            <h3 className="text-base font-extrabold text-slate-900 truncate">
              Mailchimp অফার ইমেইল
            </h3>
          </div>
          <button
            type="button"
            disabled={sending}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                বিষয় <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="ঈদ স্পেশাল ছাড়"
                className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">প্রেরকের নাম</label>
                <input
                  type="text"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">Reply-To</label>
                <input
                  type="email"
                  value={replyTo}
                  onChange={(e) => setReplyTo(e.target.value)}
                  placeholder="kenaxbd@gmail.com"
                  className="w-full min-h-[44px] px-3 py-2 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                বার্তা <span className="text-rose-600">*</span>
              </label>
              <textarea
                rows={4}
                required
                value={html}
                onChange={(e) => setHtml(e.target.value)}
                placeholder="আপনার অফার বার্তা লিখুন..."
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[#0F766E] rounded cursor-pointer"
              />
              <span className="text-xs font-bold text-amber-950">
                {subscriberCount} জন সাবস্ক্রাইবারকে এই অফার ইমেইল পাঠানো হবে — নিশ্চিত করছি।
              </span>
            </label>
          </div>

          {result && (
            <div
              className={`rounded-xl border p-3 text-xs font-semibold ${
                result.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {result.text}
            </div>
          )}

          <button
            type="submit"
            disabled={!confirmed || sending}
            className="w-full min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{sending ? 'পাঠানো হচ্ছে...' : 'অফার ইমেইল পাঠান'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
