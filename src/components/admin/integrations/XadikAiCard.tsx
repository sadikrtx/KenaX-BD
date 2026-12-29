import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Unplug,
  X,
} from 'lucide-react';
import type { IntegrationPublicState } from '../../../lib/integrationCatalogue.ts';
import {
  connectXadikTwoWay,
  disconnectXadikStore,
  fetchXadikHandshakeStatus,
} from '../../../lib/integrationsApiClient.ts';
import {
  APP_ENV,
  IS_TEST_ENV,
  getMuseWorkerBaseUrl,
} from '../../../lib/appEnv.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';
import { useLanguage } from '../../../context/LanguageContext.tsx';

export const XADIK_STORE_BASE_URL = getMuseWorkerBaseUrl(APP_ENV);
export const XADIK_FRONTEND_STORE_URL =
  APP_ENV === 'production' ? 'https://kenaxbd.web.app' : 'https://gen-lang-client-0077501500.web.app';
export const XADIK_DASHBOARD_URL = 'https://xadik-ai.web.app/dashboard';

interface XadikManageModalProps {
  item: IntegrationPublicState;
  isBusyTesting: boolean;
  onClose: () => void;
  onTestHealth: (item: IntegrationPublicState) => void;
  onNavigateToPermissions?: (sectionKey: string) => void;
  onFeedback: (feedback: { ok: boolean; text: string }) => void;
  onRefreshHub: () => Promise<void> | void;
}

export const XadikManageModal: React.FC<XadikManageModalProps> = ({
  item,
  isBusyTesting,
  onClose,
  onTestHealth,
  onNavigateToPermissions,
  onFeedback,
  onRefreshHub,
}) => {
  const { t } = useLanguage();
  const extra = item.extraMetrics || {};
  const workerBaseUrl = String(extra.workerBaseUrl || getMuseWorkerBaseUrl(APP_ENV));
  const storeBaseUrl = String(extra.storeBaseUrl || XADIK_FRONTEND_STORE_URL);

  const savedWidgetId = String(extra.widgetId ?? item.publicConfig?.widgetId ?? '').trim();
  const xadikConfirmed = Boolean(
    (extra.xadikConfirmed ?? item.publicConfig?.xadikConfirmed) &&
      (extra.connected ?? item.publicConfig?.connected ?? true) &&
      savedWidgetId
  );
  const remoteStatus = String(
    extra.remoteStatus ?? item.publicConfig?.remoteStatus ?? (xadikConfirmed ? 'connected' : 'not_connected')
  ).toLowerCase();
  const isActiveBrain = Boolean(extra.isActiveBrain ?? item.publicConfig?.isActiveBrain);
  const remoteBotName = String(extra.botName ?? item.publicConfig?.botName ?? '').trim();
  const explicitBotOnline = extra.botOnline ?? item.publicConfig?.botOnline;
  const botOnline = Boolean(
    xadikConfirmed &&
      (explicitBotOnline === true || (isActiveBrain && remoteStatus === 'connected'))
  );
  const apiKeyConfigured = Boolean(extra.apiKeyConfigured);
  const apiKeyLast4 = String(extra.apiKeyLast4 || '').slice(-4);
  const lastError = String(extra.lastError || '').trim();
  const lastSyncedAt = String(extra.lastSyncedAt || '');
  const lastAttemptedUrlExtra = String(extra.lastAttemptedUrl || '');
  const healthChecked = Boolean(extra.healthChecked);
  const permissionsChecked = Boolean(extra.permissionsChecked);

  const [widgetIdInput, setWidgetIdInput] = useState<string>(savedWidgetId);
  const [busyAction, setBusyAction] = useState<'connect' | 'poll' | 'disconnect' | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState<boolean>(false);
  const [copiedField, setCopiedField] = useState<'store' | 'worker' | null>(null);
  const [inlineNotice, setInlineNotice] = useState<{ ok: boolean; pending?: boolean; text: string } | null>(null);
  const [diagUrl, setDiagUrl] = useState<string>(lastAttemptedUrlExtra);

  useEffect(() => {
    if (lastAttemptedUrlExtra) setDiagUrl(lastAttemptedUrlExtra);
  }, [lastAttemptedUrlExtra]);

  useEffect(() => {
    setWidgetIdInput(savedWidgetId);
  }, [savedWidgetId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyAction) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, busyAction]);

  const copyValue = (field: 'store' | 'worker', value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 1600);
  };

  const handlePollStatus = useCallback(
    async (silent = false) => {
      if (busyAction) return;
      if (!silent) setBusyAction('poll');
      try {
        const res = await fetchXadikHandshakeStatus(true);
        if (res.calledUrl || res.lastAttemptedUrl) {
          setDiagUrl(String(res.calledUrl || res.lastAttemptedUrl || ''));
        }
        await onRefreshHub();
        if (res.confirmed || (res.connected === true && res.xadikConfirmed === true)) {
          const msg = t(
            'XADIK AI দুই পাশে সংযুক্ত নিশ্চিত করেছে।',
            'XADIK AI confirmed the store connection on both sides.'
          );
          setInlineNotice({ ok: true, text: msg });
          if (!silent) onFeedback({ ok: true, text: msg });
        } else if (res.remoteDisconnected) {
          const msg = t(
            'XADIK AI ড্যাশবোর্ড থেকে সংযোগ বিচ্ছিন্ন করা হয়েছে।',
            'Disconnected from the XADIK AI dashboard.'
          );
          setInlineNotice({ ok: false, text: msg });
          if (!silent) onFeedback({ ok: false, text: msg });
        } else if (res.pending || res.remoteStatus === 'pending') {
          const msg = t(
            'XADIK AI এখনো স্বাস্থ্য ও পারমিশন যাচাই করছে...',
            'XADIK AI is still verifying health and permissions...'
          );
          setInlineNotice({ ok: true, pending: true, text: msg });
        } else if (!res.ok) {
          const msg =
            res.message ||
            res.lastError ||
            res.error ||
            t('XADIK AI স্ট্যাটাস যাচাই করা যায়নি।', 'Could not verify XADIK AI status.');
          setInlineNotice({ ok: false, text: msg });
          if (!silent) onFeedback({ ok: false, text: msg });
        }
      } catch (err: any) {
        if (!silent) {
          const msg =
            err?.message || t('XADIK AI স্ট্যাটাস চেক ব্যর্থ হয়েছে।', 'Failed to check XADIK AI status.');
          setInlineNotice({ ok: false, text: msg });
          onFeedback({ ok: false, text: msg });
        }
      } finally {
        if (!silent) setBusyAction(null);
      }
    },
    [busyAction, onFeedback, onRefreshHub, t]
  );

  // Auto-poll XADIK status while waiting for remote confirmation (capped at 6 checks)
  useEffect(() => {
    if (remoteStatus !== 'pending' || !savedWidgetId) return;
    let attempts = 0;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (attempts > 6) {
        window.clearInterval(timer);
        return;
      }
      void handlePollStatus(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [remoteStatus, savedWidgetId, handlePollStatus]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    const cleanId = widgetIdInput.trim();
    if (!/^[a-zA-Z0-9_-]{3,80}$/.test(cleanId)) {
      const msg = t(
        'সঠিক XADIK Widget / Store ID দিন (৩–৮০ অক্ষর: অক্ষর, সংখ্যা, - বা _)।',
        'Enter a valid XADIK Widget / Store ID (3–80 chars: letters, numbers, - or _).'
      );
      setInlineNotice({ ok: false, text: msg });
      onFeedback({ ok: false, text: msg });
      return;
    }

    setBusyAction('connect');
    setInlineNotice(null);
    try {
      const res = await connectXadikTwoWay(cleanId);
      if (res.calledUrl || res.lastAttemptedUrl) {
        setDiagUrl(String(res.calledUrl || res.lastAttemptedUrl || ''));
      }
      await onRefreshHub();
      if (res.ok && (res.confirmed || (res.connected === true && res.xadikConfirmed === true))) {
        const msg = t(
          'XADIK AI সংযোগ দুই পাশে নিশ্চিত ও চালু হয়েছে।',
          'XADIK AI connected and confirmed on both sides.'
        );
        setInlineNotice({ ok: true, text: msg });
        onFeedback({ ok: true, text: msg });
      } else if (res.ok && (res.pending || res.remoteStatus === 'pending')) {
        const msg = t(
          'হ্যান্ডশেক পাঠানো হয়েছে। XADIK যাচাই শেষ করলে দুই পাশেই Connected দেখাবে।',
          'Handshake sent. Both sides will show Connected once XADIK completes verification.'
        );
        setInlineNotice({ ok: true, pending: true, text: msg });
        onFeedback({ ok: true, text: msg });
      } else {
        const msg =
          res.message ||
          res.lastError ||
          res.error ||
          t('XADIK AI সংযোগ নিশ্চিত করা যায়নি।', 'XADIK AI did not confirm the connection.');
        setInlineNotice({ ok: false, text: msg });
        onFeedback({ ok: false, text: msg });
      }
    } catch (err: any) {
      const msg =
        err?.message || t('XADIK AI হ্যান্ডশেক ব্যর্থ হয়েছে।', 'XADIK AI handshake failed.');
      setInlineNotice({ ok: false, text: msg });
      onFeedback({ ok: false, text: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisconnect = async () => {
    if (busyAction) return;
    setBusyAction('disconnect');
    setConfirmDisconnect(false);
    try {
      const res = await disconnectXadikStore();
      await onRefreshHub();
      const msg = res.remoteDisconnected
        ? t(
            'KenaX BD ও XADIK AI দুই পাশ থেকেই সংযোগ বিচ্ছিন্ন করা হয়েছে।',
            'Disconnected on both KenaX BD and XADIK AI.'
          )
        : res.message ||
          t(
            'স্থানীয়ভাবে ডিসকানেক্ট ও API Key বাতিল করা হয়েছে।',
            'Disconnected locally and revoked store handshake key.'
          );
      setInlineNotice({ ok: Boolean(res.remoteDisconnected), text: msg });
      onFeedback({ ok: true, text: msg });
    } catch (err: any) {
      const msg =
        err?.message || t('ডিসকানেক্ট ব্যর্থ হয়েছে।', 'Failed to disconnect.');
      setInlineNotice({ ok: false, text: msg });
      onFeedback({ ok: false, text: msg });
    } finally {
      setBusyAction(null);
    }
  };

  const statusBadge = xadikConfirmed
    ? {
        label: t('দুই পাশে সংযুক্ত', 'Connected'),
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      }
    : remoteStatus === 'pending'
      ? {
          label: t('যাচাই চলছে', 'Pending'),
          cls: 'bg-amber-50 text-amber-700 border-amber-200',
        }
      : remoteStatus === 'error'
        ? {
            label: t('নিশ্চিত হয়নি', 'Not Confirmed'),
            cls: 'bg-red-50 text-red-700 border-red-200',
          }
        : {
            label: t('বিচ্ছিন্ন', 'Disconnected'),
            cls: 'bg-slate-100 text-slate-600 border-slate-200',
          };

  return (
    <div
      className={`fixed z-[130] bg-slate-950/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        IS_TEST_ENV ? 'top-9 md:top-8 bottom-0 left-0 right-0' : 'inset-0'
      }`}
      onClick={busyAction ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="XADIK AI"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto bg-[#F8FAFC] dark:bg-[#111827] rounded-t-2xl sm:rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id="xadik_ai" size="md" uniform />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {remoteBotName ? `${remoteBotName} (XADIK AI)` : 'XADIK AI'}
                </h3>
                <span
                  data-testid="xadik-widget-status"
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap ${statusBadge.cls}`}
                >
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('এক ক্লিকে দুই পাশের Store Connect হ্যান্ডশেক (TEST)', 'One-side two-way Store Connect handshake (TEST)')}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onClose}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Honest two-way status card */}
          <div className="rounded-xl bg-white dark:bg-[#162033] border border-slate-200 dark:border-slate-700 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                {xadikConfirmed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className={`w-4 h-4 shrink-0 ${remoteStatus === 'error' ? 'text-red-500' : 'text-slate-400'}`} />
                )}
                <span>{t('হ্যান্ডশেক অবস্থা', 'Handshake Status')}</span>
              </div>
              {apiKeyConfigured && apiKeyLast4 && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  ••••{apiKeyLast4}
                </span>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                <div className="text-slate-500 dark:text-slate-400">{t('XADIK বট', 'XADIK Bot')}</div>
                <div className={`font-semibold mt-0.5 ${botOnline ? 'text-emerald-700' : 'text-slate-600 dark:text-slate-300'}`}>
                  {botOnline ? t('অনলাইন', 'Online') : t('অফলাইন', 'Offline')}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                <div className="text-slate-500 dark:text-slate-400">{t('KenaX হেলথ চেক', 'KenaX Health')}</div>
                <div className={`font-semibold mt-0.5 ${healthChecked ? 'text-emerald-700' : 'text-slate-600 dark:text-slate-300'}`}>
                  {healthChecked ? t('নিশ্চিত', 'Verified') : t('বাকি', 'Pending')}
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-700 px-3 py-2">
                <div className="text-slate-500 dark:text-slate-400">{t('পারমিশন যাচাই', 'Permissions')}</div>
                <div className={`font-semibold mt-0.5 ${permissionsChecked ? 'text-emerald-700' : 'text-slate-600 dark:text-slate-300'}`}>
                  {permissionsChecked ? t('নিশ্চিত', 'Verified') : t('বাকি', 'Pending')}
                </div>
              </div>
            </div>

            {(inlineNotice || lastError) && (
              <div
                className={`rounded-lg px-3 py-2 text-xs leading-relaxed border ${
                  inlineNotice?.ok
                    ? inlineNotice.pending
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-red-50 text-red-700 border-red-200'
                }`}
              >
                {inlineNotice ? inlineNotice.text : lastError}
              </div>
            )}

            {(lastSyncedAt || diagUrl) && (
              <div className="space-y-1 text-[11px] text-slate-400">
                {lastSyncedAt && (
                  <p>
                    {t('সর্বশেষ সিঙ্ক:', 'Last synced:')}{' '}
                    {new Date(lastSyncedAt).toLocaleString()}
                  </p>
                )}
                {diagUrl && (
                  <p className="font-mono break-all text-[10.5px] text-slate-500 dark:text-slate-400">
                    {t('কল করা API:', 'Last endpoint:')}{' '}
                    {diagUrl.split('?')[0]}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Store & Worker URLs */}
          <div className="rounded-xl bg-white dark:bg-[#162033] border border-slate-200 dark:border-slate-700 p-4 space-y-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('Store Base URL (TEST)', 'Store Base URL (TEST)')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={storeBaseUrl}
                  aria-label="Store Base URL"
                  className="flex-1 min-w-0 h-9 px-3 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => copyValue('store', storeBaseUrl)}
                  aria-label={t('Store Base URL কপি করুন', 'Copy Store Base URL')}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedField === 'store' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedField === 'store' ? t('কপি', 'Copied') : t('কপি', 'Copy')}</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Worker Base URL
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={workerBaseUrl}
                  aria-label="Worker Base URL"
                  className="flex-1 min-w-0 h-9 px-3 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => copyValue('worker', workerBaseUrl)}
                  aria-label={t('Worker Base URL কপি করুন', 'Copy Worker Base URL')}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copiedField === 'worker' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedField === 'worker' ? t('কপি', 'Copied') : t('কপি', 'Copy')}</span>
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t(
                'নিরাপত্তার জন্য Store API Key সার্ভারে এনক্রিপ্ট করে তৈরি ও পাঠানো হয়; ব্রাউজারে কখনো দেখানো হয় না।',
                'Store API Keys are generated and encrypted server-side and are never shown in the browser.'
              )}
            </p>
          </div>

          {/* Connect Form */}
          <form
            onSubmit={handleConnect}
            className="rounded-xl bg-white dark:bg-[#162033] border border-slate-200 dark:border-slate-700 p-4 space-y-3"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="xadik-widget-id-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                XADIK Widget / Store ID
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="xadik-widget-id-input"
                  type="text"
                  value={widgetIdInput}
                  onChange={(e) => setWidgetIdInput(e.target.value)}
                  placeholder={t('Widget / Store ID দিন', 'Enter Widget / Store ID')}
                  className="flex-1 min-w-0 h-10 px-3 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
                />
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="h-10 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {busyAction === 'connect'
                    ? t('সংযোগ হচ্ছে...', 'Connecting...')
                    : t('সেভ ও চালু', 'Save & Enable')}
                </button>
              </div>
            </div>

            {savedWidgetId && (xadikConfirmed || apiKeyConfigured || remoteStatus === 'pending' || remoteStatus === 'error') && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handlePollStatus(false)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-[#0F766E] ${busyAction === 'poll' ? 'animate-spin' : ''}`} />
                  <span>{t('স্ট্যাটাস রিফ্রেশ', 'Refresh Status')}</span>
                </button>

                {!confirmDisconnect ? (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => setConfirmDisconnect(true)}
                    className="h-9 px-3 rounded-lg border border-red-200 bg-red-50/60 hover:bg-red-50 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    <span>{t('ডিসকানেক্ট', 'Disconnect')}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handleDisconnect()}
                      className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busyAction === 'disconnect' ? t('হচ্ছে...', 'Disconnecting...') : t('নিশ্চিত ডিসকানেক্ট', 'Confirm Disconnect')}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => setConfirmDisconnect(false)}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 cursor-pointer"
                    >
                      {t('বাতিল', 'Cancel')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </form>

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBusyTesting || Boolean(busyAction)}
                onClick={() => onTestHealth(item)}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F766E] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#0F766E] ${isBusyTesting ? 'animate-spin' : ''}`} />
                <span>{t('হেলথ টেস্ট', 'Test Health')}</span>
              </button>
              {onNavigateToPermissions && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToPermissions('MusePermissions');
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F766E] text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>{t('পারমিশন', 'Permissions')}</span>
                </button>
              )}
            </div>

            <a
              href={XADIK_DASHBOARD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <span>{t('XADIK AI খুলুন', 'Open XADIK AI')}</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export const XadikAiCard = XadikManageModal;
