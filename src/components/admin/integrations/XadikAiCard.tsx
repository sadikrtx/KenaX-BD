import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  RefreshCw,
  Sliders,
  X,
} from 'lucide-react';
import type { IntegrationPublicState } from '../../../lib/integrationCatalogue.ts';
import { updateXadikWidgetConfig } from '../../../lib/integrationsApiClient.ts';
import {
  APP_ENV,
  IS_TEST_ENV,
  getMuseWorkerBaseUrl,
} from '../../../lib/appEnv.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';
import { useLanguage } from '../../../context/LanguageContext.tsx';

export const XADIK_STORE_BASE_URL = getMuseWorkerBaseUrl(APP_ENV);
export const XADIK_DASHBOARD_URL = 'https://xadik-ai.web.app';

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
  const storeBaseUrl = getMuseWorkerBaseUrl(APP_ENV);

  const savedWidgetId = String(extra.widgetId ?? item.publicConfig?.widgetId ?? '').trim();
  const savedWidgetEnabled = Boolean(
    (extra.widgetEnabled ?? item.publicConfig?.widgetEnabled) && savedWidgetId
  );

  const [widgetIdInput, setWidgetIdInput] = useState<string>(savedWidgetId);
  const [savingWidget, setSavingWidget] = useState<boolean>(false);
  const [copiedUrl, setCopiedUrl] = useState<boolean>(false);

  useEffect(() => {
    setWidgetIdInput(savedWidgetId);
  }, [savedWidgetId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingWidget) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, savingWidget]);

  const copyStoreUrl = (value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1600);
  };

  const saveWidgetConfig = async (enableWidget: boolean) => {
    if (savingWidget) return;
    const cleanId = widgetIdInput.trim();
    if (cleanId && !/^[a-zA-Z0-9_-]{3,80}$/.test(cleanId)) {
      onFeedback({
        ok: false,
        text: t(
          'সঠিক XADIK Widget / Store ID দিন (অক্ষর, সংখ্যা, - বা _)।',
          'Enter a valid XADIK Widget / Store ID (letters, numbers, - or _).'
        ),
      });
      return;
    }
    if (enableWidget && !cleanId) {
      onFeedback({
        ok: false,
        text: t(
          'সংযোগ ও চালু করতে আগে সঠিক XADIK Widget / Store ID দিন।',
          'Enter a valid XADIK Widget / Store ID to connect and enable.'
        ),
      });
      return;
    }
    setSavingWidget(true);
    try {
      const res = await updateXadikWidgetConfig({
        widgetId: cleanId,
        widgetEnabled: Boolean(cleanId && enableWidget),
      });
      if (res.ok) {
        await onRefreshHub();
        onFeedback({
          ok: true,
          text: !cleanId
            ? t('XADIK Widget ID মুছে ফেলা হয়েছে।', 'XADIK Widget ID cleared.')
            : enableWidget
              ? t('XADIK AI সংযুক্ত ও স্টোরফ্রন্টে চালু করা হয়েছে।', 'XADIK AI connected and enabled on storefront.')
              : t('XADIK Widget ID সংরক্ষিত হয়েছে।', 'XADIK Widget ID saved.'),
        });
      } else {
        onFeedback({
          ok: false,
          text: res.error || t('সংরক্ষণ ব্যর্থ হয়েছে।', 'Failed to save.'),
        });
      }
    } catch (err: any) {
      onFeedback({
        ok: false,
        text: err?.message || t('Widget ID সংরক্ষণ ব্যর্থ হয়েছে।', 'Failed to save Widget ID.'),
      });
    } finally {
      setSavingWidget(false);
    }
  };

  const handleSaveWidgetId = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveWidgetConfig(Boolean(widgetIdInput.trim()));
  };

  const handleToggleWidget = async () => {
    if (savingWidget) return;
    const cleanId = widgetIdInput.trim() || savedWidgetId;
    const nextEnabled = !savedWidgetEnabled;
    if (nextEnabled && !cleanId) {
      onFeedback({
        ok: false,
        text: t(
          'Widget চালু করতে আগে সঠিক XADIK Widget / Store ID সেভ করুন।',
          'Save a valid XADIK Widget / Store ID before turning the widget on.'
        ),
      });
      return;
    }
    setSavingWidget(true);
    try {
      const res = await updateXadikWidgetConfig({
        widgetId: cleanId,
        widgetEnabled: nextEnabled,
      });
      if (res.ok) {
        await onRefreshHub();
        onFeedback({
          ok: true,
          text: nextEnabled
            ? t('স্টোরফ্রন্টে XADIK Widget চালু করা হয়েছে।', 'XADIK Widget enabled on storefront.')
            : t('স্টোরফ্রন্টে XADIK Widget বন্ধ করা হয়েছে।', 'XADIK Widget disabled on storefront.'),
        });
      } else {
        onFeedback({
          ok: false,
          text: res.error || t('Widget স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।', 'Failed to update widget status.'),
        });
      }
    } catch (err: any) {
      onFeedback({
        ok: false,
        text: err?.message || t('Widget স্ট্যাটাস আপডেট ব্যর্থ হয়েছে।', 'Failed to update widget status.'),
      });
    } finally {
      setSavingWidget(false);
    }
  };

  return (
    <div
      className={`fixed z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 ${
        IS_TEST_ENV ? 'top-9 md:top-8 bottom-0 left-0 right-0' : 'inset-0'
      }`}
      onClick={savingWidget ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="XADIK AI"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto bg-[#FFFDF8] dark:bg-[#111827] rounded-t-2xl sm:rounded-2xl border border-[#EAE0C8] dark:border-slate-700 shadow-2xl flex flex-col"
      >
        <div className="px-5 py-4 border-b border-[#EAE0C8] dark:border-slate-800 bg-white dark:bg-[#111827] sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id="xadik_ai" size="md" uniform />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-slate-100 truncate">
                  XADIK AI
                </h3>
                {savedWidgetId && (
                  <span
                    data-testid="xadik-widget-status"
                    className={`px-2 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap ${
                      savedWidgetEnabled
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border border-slate-200'
                    }`}
                  >
                    {savedWidgetEnabled ? t('Widget চালু', 'Widget On') : t('Widget বন্ধ', 'Widget Off')}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t('Store Connect ও স্টোরফ্রন্ট চ্যাট উইজেট', 'Store Connect & storefront chat widget')}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={savingWidget}
            onClick={onClose}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-white dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700 p-4 space-y-2.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Worker Base URL
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={storeBaseUrl}
                aria-label="Worker Base URL"
                className="flex-1 min-w-0 h-10 px-3 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => copyStoreUrl(storeBaseUrl)}
                aria-label={t('Worker Base URL কপি করুন', 'Copy Worker Base URL')}
                className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5 text-[#0F766E]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedUrl ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}</span>
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t(
                'নিরাপত্তার জন্য Integration API Key ব্রাউজারে দেখানো হয় না।',
                'For security, Integration API Keys are never shown in the browser.'
              )}
            </p>
          </div>

          <form
            onSubmit={handleSaveWidgetId}
            className="rounded-xl bg-white dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700 p-4 space-y-3"
          >
            <div className="space-y-1.5">
              <label
                htmlFor="xadik-widget-id-input"
                className="block text-xs font-bold text-slate-700 dark:text-slate-300"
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
                  disabled={savingWidget}
                  className="h-10 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {savingWidget
                    ? t('সেভ হচ্ছে...', 'Saving...')
                    : savedWidgetEnabled
                      ? t('সেভ', 'Save')
                      : t('সেভ ও চালু', 'Save & Enable')}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-700/70">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t('স্টোরফ্রন্ট XADIK চ্যাট উইজেট', 'Storefront XADIK Chat Widget')}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={savedWidgetEnabled}
                aria-label={t('স্টোরফ্রন্ট XADIK উইজেট টগল', 'Toggle storefront XADIK widget')}
                disabled={savingWidget}
                onClick={handleToggleWidget}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                  savedWidgetEnabled
                    ? 'bg-[#0F766E] border-[#0F766E]'
                    : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                    savedWidgetEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBusyTesting}
                onClick={() => onTestHealth(item)}
                className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F766E] text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#0F766E] ${isBusyTesting ? 'animate-spin' : ''}`} />
                <span>{t('পরীক্ষা করুন', 'Test Connection')}</span>
              </button>
              {onNavigateToPermissions && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToPermissions('MusePermissions');
                  }}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-[#0F766E] text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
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
              className="h-9 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap"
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
