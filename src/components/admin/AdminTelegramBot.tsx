import React, { useCallback, useEffect, useState } from 'react';
import {
  Send,
  Settings2,
  Megaphone,
  FlaskConical,
  ScrollText,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Link2,
  Loader2,
} from 'lucide-react';
import type {
  Order,
  Product,
  ScheduledTelegramBroadcast,
  StaffUser,
  TelegramBotSettings,
  TelegramLog,
  TelegramLogRetentionConfig,
  TelegramRetryQueueItem,
  UserRole,
} from '../../types/index.ts';
import {
  DEFAULT_TELEGRAM_BOT_SETTINGS,
  getTelegramSettingsFromDB,
  getTelegramSettingsSync,
  saveTelegramSettingsToDB,
} from '../../lib/telegramBotService.ts';
import {
  computeTelegramLogFigures,
  type TelegramIntegrationDestinations,
  type TelegramLogFigures,
} from '../../lib/telegramAutomationHelpers.ts';
import {
  connectIntegration,
  dispatchIntegrationsUpdated,
  INTEGRATIONS_UPDATED_EVENT,
  isJsonApiResponse,
} from '../../lib/integrationsApiClient.ts';
import { resolveCanonicalAlertChannels } from '../../lib/notificationChannelsResolver.ts';
import { toBanglaDigits } from '../../utils/orderStatusMachine.ts';
import { TelegramTriggersTemplatesPanel } from './telegram/TelegramTriggersTemplatesPanel.tsx';
import { TelegramBroadcastAndCommandsPanel } from './telegram/TelegramBroadcastAndCommandsPanel.tsx';
import {
  TelegramDispatchLogsPanel,
  TelegramLiveTestPanel,
} from './telegram/TelegramTestAndLogsPanels.tsx';

interface AdminTelegramBotProps {
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  orders?: Order[];
  products?: Product[];
  staffMembers?: StaffUser[];
  onRecordAudit?: (action: string, module: string, targetId: string, details: string) => void;
  onNavigateToIntegration?: () => void;
}

type TelegramSubTab = 'triggers' | 'broadcast' | 'test' | 'logs';

export const AdminTelegramBot: React.FC<AdminTelegramBotProps> = ({
  currentRole,
  currentStaff,
  orders = [],
  staffMembers = [],
  onRecordAudit,
  onNavigateToIntegration,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<TelegramSubTab>('triggers');
  const [settings, setSettings] = useState<TelegramBotSettings>(() => getTelegramSettingsSync());
  const [saving, setSaving] = useState(false);
  const [sendingBriefing, setSendingBriefing] = useState(false);
  const [runningRetries, setRunningRetries] = useState(false);
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [guideBotToken, setGuideBotToken] = useState('');
  const [guideChatId, setGuideChatId] = useState('');
  const [connectingBot, setConnectingBot] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const [destinations, setDestinations] = useState<
    TelegramIntegrationDestinations & {
      botUrl?: string;
      lastTestedAt?: string | null;
      lastTestMessageBn?: string | null;
      consecutiveFailures?: number;
      quietQueueCount?: number;
    }
  >({
    connected: false,
    botUsername: '',
    botUrl: '',
    superAdminChatId: '',
    adminChatIds: [],
    moderatorChatIds: [],
    channelId: '',
    lastTestedAt: null,
    lastTestMessageBn: null,
    consecutiveFailures: 0,
    quietQueueCount: 0,
  });

  const [logs, setLogs] = useState<TelegramLog[]>([]);
  const [figures, setFigures] = useState<TelegramLogFigures>(() => computeTelegramLogFigures([]));
  const [retention, setRetention] = useState<TelegramLogRetentionConfig>({
    autoDeleteEnabled: false,
    retentionDays: 14,
    lastCleanupAt: null,
    lastDeletedCount: 0,
  });
  const [retryQueue, setRetryQueue] = useState<TelegramRetryQueueItem[]>([]);
  const [broadcasts, setBroadcasts] = useState<ScheduledTelegramBroadcast[]>([]);

  const actorName = currentStaff?.name || currentStaff?.email || 'Admin';

  const notify = useCallback((tone: 'success' | 'error', text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const loadIntegrationStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/telegram/status', { credentials: 'include' });
      const data = isJsonApiResponse(resp) ? await resp.json().catch(() => ({})) : null;
      if (resp.ok && data?.success) {
        setDestinations({
          connected: Boolean(data.connected),
          botUsername: String(data.botUsername || ''),
          botUrl: String(data.botUrl || ''),
          superAdminChatId: String(data.superAdminChatId || ''),
          adminChatIds: Array.isArray(data.adminChatIds) ? data.adminChatIds : [],
          moderatorChatIds: Array.isArray(data.moderatorChatIds) ? data.moderatorChatIds : [],
          channelId: String(data.channelId || ''),
          lastTestedAt: data.lastTestedAt || null,
          lastTestMessageBn: data.lastTestMessageBn || null,
          consecutiveFailures: Number(data.health?.consecutiveFailures || 0),
          quietQueueCount: Number(data.quietQueueCount || 0),
        });
        try {
          if (data.botUsername) {
            localStorage.setItem('kenax_telegram_bot_username', String(data.botUsername));
          } else {
            localStorage.removeItem('kenax_telegram_bot_username');
          }
        } catch {}
        setStatusLoaded(true);
        return;
      }
    } catch {}

    // Fallback: canonical channel resolver + Firestore settings
    try {
      const [channelsRes, tgDb] = await Promise.all([
        resolveCanonicalAlertChannels().catch(() => null),
        getTelegramSettingsFromDB().catch(() => null),
      ]);
      const tgCh = channelsRes?.channels?.find((c) => c.channel === 'Telegram');
      const botUsername = String(tgCh?.publicConfig?.botUsername || tgDb?.botUsername || '');
      const superAdminChatId = String(tgCh?.publicConfig?.chatId || tgDb?.superAdminChatId || '');
      setDestinations({
        connected: Boolean(tgCh?.connected),
        botUsername,
        botUrl: botUsername ? `https://t.me/${botUsername.replace(/^@/, '')}` : '',
        superAdminChatId,
        adminChatIds: Array.isArray(tgDb?.adminChatIds) ? tgDb!.adminChatIds! : [],
        moderatorChatIds: Array.isArray(tgDb?.moderatorChatIds) ? tgDb!.moderatorChatIds! : [],
        channelId: String(tgDb?.channelId || ''),
        lastTestedAt: tgCh?.lastTestedAt || null,
        lastTestMessageBn: tgCh?.lastTestMessageBn || null,
        consecutiveFailures: 0,
        quietQueueCount: 0,
      });
    } catch {}
    setStatusLoaded(true);
  }, []);

  const loadLogsAndSummary = useCallback(async () => {
    try {
      const resp = await fetch('/api/telegram/logs/summary', { credentials: 'include' });
      if (!isJsonApiResponse(resp)) return;
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        const fetchedLogs = Array.isArray(data.logs) ? data.logs : [];
        setLogs(fetchedLogs);
        setFigures(data.figures || computeTelegramLogFigures(fetchedLogs));
        if (data.retention) setRetention(data.retention);
        setRetryQueue(Array.isArray(data.retryQueue) ? data.retryQueue : []);
      }
    } catch {}
  }, []);

  const loadBroadcasts = useCallback(async () => {
    try {
      const resp = await fetch('/api/telegram/broadcasts', { credentials: 'include' });
      if (!isJsonApiResponse(resp)) return;
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success && Array.isArray(data.broadcasts)) {
        setBroadcasts(data.broadcasts);
      }
    } catch {}
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const loaded = await getTelegramSettingsFromDB();
        if (mounted && loaded) {
          setSettings({
            ...DEFAULT_TELEGRAM_BOT_SETTINGS,
            ...loaded,
            botToken: '', // Token lives strictly in Integration Vault
          });
        }
      } catch {}
    })();
    loadIntegrationStatus();
    loadLogsAndSummary();
    loadBroadcasts();

    const onIntegSync = () => loadIntegrationStatus();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onIntegSync);
    return () => {
      mounted = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onIntegSync);
    };
  }, [loadIntegrationStatus, loadLogsAndSummary, loadBroadcasts]);

  const handleSaveSettings = async (nextOverride?: TelegramBotSettings) => {
    const toSave = nextOverride || settings;
    setSaving(true);
    try {
      // Never write credentials from this tab — Integration tab owns botToken & IDs
      const sanitized: TelegramBotSettings = {
        ...toSave,
        botToken: '',
        botUsername: destinations.botUsername || toSave.botUsername || '',
        superAdminChatId: destinations.superAdminChatId || toSave.superAdminChatId || '',
        adminChatIds: destinations.adminChatIds.length > 0 ? destinations.adminChatIds : toSave.adminChatIds,
        moderatorChatIds:
          destinations.moderatorChatIds.length > 0
            ? destinations.moderatorChatIds
            : toSave.moderatorChatIds,
        channelId: destinations.channelId || toSave.channelId || '',
      };
      await saveTelegramSettingsToDB(sanitized);
      setSettings(sanitized);
      dispatchIntegrationsUpdated();
      onRecordAudit?.(
        'Telegram Settings Updated',
        'Telegram Bot',
        'telegram_bot_settings',
        'টেলিগ্রাম ট্রিগার, টেমপ্লেট ও অ্যালার্ট সেটিংস সংরক্ষণ করা হয়েছে'
      );
      notify('success', 'টেলিগ্রাম সেটিংস সফলভাবে সংরক্ষিত হয়েছে।');
    } catch (err: any) {
      notify('error', err?.message || 'সেটিংস সংরক্ষণ করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const handleSendMorningBriefing = async () => {
    setSendingBriefing(true);
    try {
      const resp = await fetch('/api/telegram/morning-briefing/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ actorName, actorRole: currentRole }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'সকালের ব্রিফিং পাঠানো যায়নি।');
      }
      notify('success', 'সকালের ব্রিফিং মালিকের টেলিগ্রামে পাঠানো হয়েছে।');
      await loadLogsAndSummary();
    } catch (err: any) {
      notify('error', err?.message || 'সকালের ব্রিফিং পাঠানো ব্যর্থ হয়েছে।');
    } finally {
      setSendingBriefing(false);
    }
  };

  const handleUpdateRetention = async (patch: Partial<TelegramLogRetentionConfig>) => {
    try {
      const resp = await fetch('/api/telegram/logs/retention', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(patch),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        if (data.retention) setRetention(data.retention);
        await loadLogsAndSummary();
        notify('success', 'লগ অটো-ডিলিট সেটিংস আপডেট হয়েছে।');
      }
    } catch {
      notify('error', 'রিটেনশন সেটিংস সংরক্ষণ ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteLogs = async (params: { ids?: string[]; clearAll?: boolean }) => {
    try {
      const resp = await fetch('/api/telegram/logs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(params),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        setLogs(Array.isArray(data.logs) ? data.logs : []);
        if (data.figures) setFigures(data.figures);
        notify('success', `${toBanglaDigits(data.deletedCount || 0)}টি লগ মুছে ফেলা হয়েছে।`);
      }
    } catch {
      notify('error', 'লগ মুছে ফেলা যায়নি।');
    }
  };

  const handleRunRetries = async () => {
    setRunningRetries(true);
    try {
      const resp = await fetch('/api/telegram/retry/run', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        notify(
          'success',
          `রিট্রাই সম্পন্ন: ${toBanglaDigits(data.succeeded || 0)}/${toBanglaDigits(data.retried || 0)} সফল।`
        );
        await loadLogsAndSummary();
      } else {
        throw new Error(data?.error || 'রিট্রাই চালানো যায়নি।');
      }
    } catch (err: any) {
      notify('error', err?.message || 'রিট্রাই ব্যর্থ হয়েছে।');
    } finally {
      setRunningRetries(false);
    }
  };

  const subTabs: Array<{ id: TelegramSubTab; labelBn: string; icon: React.ElementType }> = [
    { id: 'triggers', labelBn: 'ট্রিগার ও টেমপ্লেট', icon: Settings2 },
    { id: 'broadcast', labelBn: 'চ্যানেল ও টু-ওয়ে কমান্ড', icon: Megaphone },
    { id: 'test', labelBn: 'লাইভ টেস্ট', icon: FlaskConical },
    { id: 'logs', labelBn: 'ডিসপ্যাচ লগ', icon: ScrollText },
  ];

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5 bg-[#FFF9EC]/40 min-h-screen">
      {/* Page Header — Single Bangla Title, NO Subtitle, Honest Integration Status + Integration-এ যান */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Send className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 tracking-tight">
                টেলিগ্রাম বট
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-0.5 rounded-lg border ${
                  destinations.connected
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-100 border-slate-200 text-slate-600'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    destinations.connected ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />
                {destinations.connected
                  ? destinations.botUsername
                    ? `সংযুক্ত · @${destinations.botUsername}`
                    : 'সংযুক্ত'
                  : 'সংযুক্ত নয়'}
              </span>
            </div>
            {destinations.botUrl && (
              <div className="mt-1 inline-flex items-center gap-1 text-xs font-mono text-[#0F766E]">
                <Link2 className="w-3.5 h-3.5" />
                <span>{destinations.botUrl}</span>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateToIntegration?.()}
          className="h-9 px-3.5 rounded-xl border border-[#0F766E] bg-white hover:bg-[#0F766E] hover:text-white text-[#0F766E] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0"
        >
          <span>Integration-এ যান</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Single Guided Setup Card when Telegram is not yet connected */}
      {statusLoaded && !destinations.connected && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const token = guideBotToken.trim();
            const chatId = guideChatId.trim();
            if (!token) {
              notify('error', 'প্রথমে BotFather থেকে পাওয়া Telegram Bot Token দিন।');
              return;
            }
            setConnectingBot(true);
            try {
              const res = await connectIntegration(
                'telegram',
                { superAdminChatId: chatId },
                { botToken: token }
              );
              if (res.ok) {
                setGuideBotToken('');
                notify('success', res.result?.messageBn || 'Telegram বট সফলভাবে সংযুক্ত হয়েছে।');
                await loadIntegrationStatus();
              } else {
                notify('error', res.result?.messageBn || res.error || 'Bot Token যাচাই করা যায়নি।');
              }
            } catch (err: any) {
              notify('error', err?.message || 'Telegram সংযুক্ত করা যায়নি।');
            } finally {
              setConnectingBot(false);
            }
          }}
          className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              টেলিগ্রাম সংযুক্ত করুন
            </h2>
            <span className="text-xs font-semibold text-[#0F766E]">
              এক ধাপেই Bot যাচাই ও সেভ হবে
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Telegram Bot Token (মাস্কড)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                value={guideBotToken}
                onChange={(e) => setGuideBotToken(e.target.value)}
                placeholder="123456789:AAH••••••••••••••"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Super Admin Chat ID (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={guideChatId}
                onChange={(e) => setGuideChatId(e.target.value)}
                placeholder="যেমন: 5192837465"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={connectingBot}
              className="h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {connectingBot ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>সংযুক্ত ও যাচাই করুন</span>
            </button>
          </div>
        </form>
      )}

      {/* Inline Toast Notice */}
      {notice && (
        <div
          className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
            notice.tone === 'success'
              ? 'bg-teal-50 border-teal-200 text-[#0F766E]'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {notice.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* §5 Figures, NOT Charts — Simple Honest Text Strip from Dispatch Log */}
      <div className="rounded-2xl bg-white border border-[#EAE0C8] px-4 sm:px-5 py-3.5">
        {figures.totalDispatches === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-600">
            <span>এখনো কোনো প্রোডাকশন ডিসপ্যাচ পাঠানো হয়নি।</span>
            {figures.testCount > 0 && (
              <span className="text-amber-800">
                টেস্ট ডিসপ্যাচ: {toBanglaDigits(figures.testCount)}টি (মূল হিসাবের বাইরে)
              </span>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="space-y-0.5">
              <div className="text-slate-500 font-semibold">মোট dispatch</div>
              <div className="text-base font-extrabold text-slate-900">
                {toBanglaDigits(figures.totalDispatches)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-slate-500 font-semibold">সফল</div>
              <div className="text-base font-extrabold text-[#0F766E]">
                {toBanglaDigits(figures.successCount)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-slate-500 font-semibold">ব্যর্থ</div>
              <div className="text-base font-extrabold text-rose-600">
                {toBanglaDigits(figures.failedCount)}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-slate-500 font-semibold">শেষ dispatch-এর সময়</div>
              <div className="text-xs font-bold text-slate-800 pt-1">
                {figures.lastDispatchAt
                  ? new Date(figures.lastDispatchAt).toLocaleString('bn-BD')
                  : '—'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Sub-Navigation Bar */}
      <div className="flex flex-wrap gap-2">
        {subTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`h-10 px-4 rounded-xl text-xs font-bold border inline-flex items-center gap-2 transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#0F766E] border-[#0F766E] text-white'
                  : 'bg-white border-[#EAE0C8] text-slate-700 hover:bg-[#FFF9EC]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.labelBn}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-Tab Views */}
      {activeSubTab === 'triggers' && (
        <TelegramTriggersTemplatesPanel
          settings={settings}
          destinations={destinations}
          orders={orders}
          saving={saving}
          onChangeSettings={setSettings}
          onSaveSettings={handleSaveSettings}
          onSendMorningBriefing={handleSendMorningBriefing}
          sendingBriefing={sendingBriefing}
        />
      )}

      {activeSubTab === 'broadcast' && (
        <TelegramBroadcastAndCommandsPanel
          settings={settings}
          destinations={destinations}
          currentRole={currentRole}
          currentActorName={actorName}
          broadcasts={broadcasts}
          staffMembers={staffMembers}
          onRefreshBroadcasts={loadBroadcasts}
          onChangeSettings={setSettings}
          onSaveSettings={handleSaveSettings}
          onNotify={notify}
        />
      )}

      {activeSubTab === 'test' && (
        <TelegramLiveTestPanel
          settings={settings}
          destinations={destinations}
          orders={orders}
          currentRole={currentRole}
          currentActorName={actorName}
          onAfterTestDispatch={loadLogsAndSummary}
          onNotify={notify}
        />
      )}

      {activeSubTab === 'logs' && (
        <TelegramDispatchLogsPanel
          logs={logs}
          figures={figures}
          retention={retention}
          retryQueue={retryQueue}
          onRefresh={loadLogsAndSummary}
          onUpdateRetention={handleUpdateRetention}
          onDeleteLogs={handleDeleteLogs}
          onRunRetries={handleRunRetries}
          runningRetries={runningRetries}
        />
      )}
    </div>
  );
};
