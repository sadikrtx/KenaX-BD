import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  MoreVertical,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import type { IntegrationPublicState } from '../../../lib/integrationCatalogue.ts';
import { updateXadikWidgetConfig } from '../../../lib/integrationsApiClient.ts';
import {
  APP_ENV,
  ENV_BADGE_LABEL,
  IS_PRODUCTION_ENV,
  getMuseWorkerBaseUrl,
} from '../../../lib/appEnv.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';
import { useLanguage } from '../../../context/LanguageContext.tsx';

export const XADIK_STORE_BASE_URL = getMuseWorkerBaseUrl(APP_ENV);
export const XADIK_DASHBOARD_URL = 'https://xadik-ai.web.app';

interface XadikAiCardProps {
  item: IntegrationPublicState;
  isBusyTesting: boolean;
  onTestHealth: (item: IntegrationPublicState) => void;
  onNavigateToPermissions?: (sectionKey: string) => void;
  onFeedback: (feedback: { ok: boolean; text: string }) => void;
  onRefreshHub: () => Promise<void> | void;
}

export const XadikAiCard: React.FC<XadikAiCardProps> = ({
  item,
  isBusyTesting,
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
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setWidgetIdInput(savedWidgetId);
  }, [savedWidgetId]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const copyStoreUrl = (value: string) => {
    if (!value) return;
    navigator.clipboard.writeText(value).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1600);
  };

  const handleSaveWidgetId = async (e: React.FormEvent) => {
    e.preventDefault();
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
    setSavingWidget(true);
    try {
      const res = await updateXadikWidgetConfig({
        widgetId: cleanId,
        widgetEnabled: Boolean(cleanId && savedWidgetEnabled),
      });
      if (res.ok) {
        await onRefreshHub();
        onFeedback({
          ok: true,
          text: cleanId
            ? t('XADIK Widget ID সংরক্ষিত হয়েছে।', 'XADIK Widget ID saved.')
            : t('XADIK Widget ID মুছে ফেলা হয়েছে।', 'XADIK Widget ID cleared.'),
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
      data-testid="integration-card-xadik_ai"
      className="sm:col-span-2 lg:col-span-3 rounded-2xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-800 p-4 sm:p-5 shadow-2xs space-y-4"
    >
      {/* Top Row: Official XADIK AI Logo + Name + Environment Badge + 3-dot Menu */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <IntegrationLogo id="xadik_ai" size="md" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-slate-100">
                XADIK AI
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider leading-none ${
                  IS_PRODUCTION_ENV
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#F2A007] text-slate-950'
                }`}
              >
                {ENV_BADGE_LABEL}
              </span>
              {savedWidgetId && (
                <span
                  data-testid="xadik-widget-status"
                  className={`px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold whitespace-nowrap ${
                    savedWidgetEnabled
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {savedWidgetEnabled ? t('Widget চালু', 'Widget On') : t('Widget বন্ধ', 'Widget Off')}
                </span>
              )}
            </div>
          </div>
        </div>

        <div ref={menuRef} className="relative flex items-center gap-2 shrink-0">
          <a
            href={XADIK_DASHBOARD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span>{t('XADIK AI খুলুন', 'Open XADIK AI')}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={t('XADIK AI অপশন', 'XADIK AI options')}
            aria-expanded={menuOpen}
            className="w-9 h-9 rounded-xl border border-transparent hover:border-[#EAE0C8] dark:hover:border-slate-700 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-11 z-40 w-52 rounded-2xl bg-white dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700 shadow-xl py-1.5 overflow-hidden"
            >
              <button
                type="button"
                role="menuitem"
                disabled={isBusyTesting}
                onClick={() => {
                  setMenuOpen(false);
                  onTestHealth(item);
                }}
                className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400 ${isBusyTesting ? 'animate-spin' : ''}`} />
                <span>{t('পরীক্ষা করুন', 'Test Connection')}</span>
              </button>

              {onNavigateToPermissions && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigateToPermissions('MusePermissions');
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-[#FFF9EC] dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                  <span>{t('পারমিশন', 'Permissions')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main 2-Column Responsive Panel */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* Left: Environment-Scoped Worker Base URL (zero API keys exposed in browser) */}
        <div className="rounded-xl bg-[#FFF9EC]/70 dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700/80 p-3.5 space-y-3 min-w-0">
          <div className="space-y-1">
            <label className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300">
              Worker Base URL
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={storeBaseUrl}
                aria-label="Worker Base URL"
                className="flex-1 min-w-0 min-h-[38px] px-3 text-xs font-mono rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-slate-800 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => copyStoreUrl(storeBaseUrl)}
                aria-label={t('Worker Base URL কপি করুন', 'Copy Worker Base URL')}
                className="min-h-[38px] px-3 rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedUrl ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedUrl ? t('কপি হয়েছে', 'Copied') : t('কপি', 'Copy')}</span>
              </button>
            </div>
          </div>
          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            {t(
              'নিরাপত্তার জন্য Integration API Key ব্রাউজারে দেখানো হয় না।',
              'For security, Integration API Keys are never shown in the browser.'
            )}
          </div>
        </div>

        {/* Right: Storefront Widget ID + ON/OFF Toggle */}
        <form
          onSubmit={handleSaveWidgetId}
          className="rounded-xl bg-[#FFF9EC]/70 dark:bg-[#162033] border border-[#EAE0C8] dark:border-slate-700/80 p-3.5 flex flex-col justify-between gap-3 min-w-0"
        >
          <div className="space-y-1.5">
            <label
              htmlFor="xadik-widget-id-input"
              className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-300"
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
                className="flex-1 min-w-0 min-h-[38px] px-3 text-xs font-mono rounded-xl border border-[#EAE0C8] dark:border-slate-700 bg-white dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F766E]"
              />
              <button
                type="submit"
                disabled={savingWidget}
                className="min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-extrabold shrink-0 cursor-pointer disabled:opacity-50"
              >
                {savingWidget ? t('সেভ হচ্ছে...', 'Saving...') : t('সেভ', 'Save')}
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#EAE0C8]/80 dark:border-slate-700/70">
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
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                savedWidgetEnabled
                  ? 'bg-[#0F766E] border-[#0F766E]'
                  : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  savedWidgetEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
