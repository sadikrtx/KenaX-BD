import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  FileSearch,
  History,
  Link2,
  MessageSquare,
  Send,
} from 'lucide-react';
import type {
  Order,
  SMSBalanceSnapshot,
  SMSLog,
  SMSLogRetentionConfig,
  SMSMonthlyTally,
  SMSSettings,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types/index.ts';
import {
  getSMSSettingsFromDB,
  saveSMSSettingsToDB,
  getSMSLogsFromDB,
} from '../../lib/firebase.ts';
import {
  DEFAULT_SMS_SETTINGS,
  DEFAULT_SMS_TEMPLATES,
  invalidateSMSCache,
} from '../../lib/smsService.ts';
import {
  computeSmsLogFigures,
  computeSmsMonthlyTally,
  OWNER_AUTHORIZED_ALERT_MOBILE,
} from '../../lib/smsAutomationHelpers.ts';
import {
  dispatchIntegrationsUpdated,
  fetchSendxStatus,
  INTEGRATIONS_UPDATED_EVENT,
  isJsonApiResponse,
} from '../../lib/integrationsApiClient.ts';
import { resolveCanonicalAlertChannels } from '../../lib/notificationChannelsResolver.ts';
import { toBanglaDigits } from '../../utils/orderStatusMachine.ts';
import { SmsBalanceCard } from './sms/SmsBalanceCard.tsx';
import { SmsTriggersAndMappingPanel } from './sms/SmsTriggersAndMappingPanel.tsx';
import {
  SmsLogsPanel,
  SmsNumberResearchPanel,
  SmsTestPanel,
} from './sms/SmsTestLogsAndResearchPanels.tsx';

interface AdminSMSGatewayProps {
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  orders?: Order[];
  siteSettings?: SiteSettings;
  onUpdateSiteSettings?: (patch: Partial<SiteSettings>) => Promise<void> | void;
  onRecordAudit?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: Record<string, unknown>
  ) => void;
  onNavigateToIntegration?: () => void;
  onOpenCourierFraudWithPhone?: (phone: string) => void;
}

type SmsSubTab = 'triggers' | 'test' | 'logs' | 'research';

export const AdminSMSGateway: React.FC<AdminSMSGatewayProps> = ({
  currentStaff,
  orders = [],
  siteSettings,
  onUpdateSiteSettings,
  onRecordAudit,
  onNavigateToIntegration,
  onOpenCourierFraudWithPhone,
}) => {
  const [activeTab, setActiveTab] = useState<SmsSubTab>('triggers');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshingBalance, setRefreshingBalance] = useState(false);
  const [flushingQuiet, setFlushingQuiet] = useState(false);

  const [connected, setConnected] = useState(false);
  const [providerNameBn, setProviderNameBn] = useState('SMS গেটওয়ে');
  const [senderIdLabel, setSenderIdLabel] = useState('');
  const [isSandboxMode, setIsSandboxMode] = useState(false);
  const [balance, setBalance] = useState<SMSBalanceSnapshot | null>(null);
  const [quietQueueCount, setQuietQueueCount] = useState(0);

  const [settings, setSettings] = useState<SMSSettings>(DEFAULT_SMS_SETTINGS);
  const [logs, setLogs] = useState<SMSLog[]>([]);
  const [retention, setRetention] = useState<SMSLogRetentionConfig>({
    autoDeleteEnabled: false,
    retentionDays: 30,
    lastCleanupAt: null,
  });

  const [toast, setToast] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((tone: 'success' | 'error', text: string) => {
    setToast({ tone, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const safeJsonFetch = async (url: string) => {
        try {
          const resp = await fetch(url, { credentials: 'include' });
          if (!isJsonApiResponse(resp)) return null;
          return await resp.json().catch(() => null);
        } catch {
          return null;
        }
      };

      const [statusRes, settingsRes, logsRes, fbSettings, fbLogs, canonicalChannels, sendxStatus] = await Promise.all([
        safeJsonFetch('/api/sms/status'),
        safeJsonFetch('/api/sms/settings'),
        safeJsonFetch('/api/sms/logs/summary'),
        getSMSSettingsFromDB().catch(() => null),
        getSMSLogsFromDB(150).catch(() => []),
        resolveCanonicalAlertChannels().catch(() => null),
        fetchSendxStatus().catch(() => null),
      ]);

      if (statusRes?.success) {
        setConnected(Boolean(statusRes.connected));
        setProviderNameBn(statusRes.integration?.providerNameBn || 'SMS গেটওয়ে');
        setSenderIdLabel(String(statusRes.integration?.senderId || '').trim());
        setIsSandboxMode(Boolean(statusRes.integration?.isSandbox || statusRes.balance?.isSandbox));
        setBalance(statusRes.balance || null);
        setQuietQueueCount(Number(statusRes.quietQueueCount || 0));
      } else {
        const smsCh = canonicalChannels?.channels?.find((c) => c.channel === 'SMS');
        setConnected(Boolean(smsCh?.connected));
        if (smsCh?.providerLabelBn) setProviderNameBn(smsCh.providerLabelBn);
        if (smsCh?.publicConfig?.senderId) setSenderIdLabel(String(smsCh.publicConfig.senderId));
      }

      // SendX Worker status is authoritative when connected (Integrations truth).
      if (sendxStatus?.connected) {
        setConnected(true);
        setProviderNameBn('SendX BD');
        setIsSandboxMode(Boolean(sendxStatus.isSandbox));
        setBalance({
          provider: 'sendx_bd',
          providerNameBn: 'SendX BD',
          integrationId: 'sendx_bd',
          supportsBalanceApi: true,
          balanceBdt: sendxStatus.lastBalanceBdt,
          perSmsRateBdt: null,
          estimatedSmsRemaining: sendxStatus.remainingSms,
          remainingSms: sendxStatus.remainingSms,
          isSandbox: Boolean(sendxStatus.isSandbox),
          gatewayOnline: sendxStatus.gatewayOnline,
          planName: sendxStatus.planName || null,
          lastCheckedAt: new Date().toISOString(),
        });
      }

      // Merge stored Firestore + server SMS settings while correcting legacy alert number
      const serverCfg = settingsRes?.success ? settingsRes.settings || {} : {};
      const mergedRaw: SMSSettings = {
        ...DEFAULT_SMS_SETTINGS,
        ...(fbSettings || {}),
        ...serverCfg,
        templates: {
          ...DEFAULT_SMS_TEMPLATES,
          ...(fbSettings?.templates || {}),
          ...(serverCfg.templates || {}),
        },
      };
      if (!mergedRaw.adminAlertMobile || mergedRaw.adminAlertMobile === '01712345678') {
        mergedRaw.adminAlertMobile = OWNER_AUTHORIZED_ALERT_MOBILE;
      }
      // Respect Order Settings unified confirmation switch if explicitly stored
      if (siteSettings?.orderSecuritySettings?.orderConfirmationSms !== undefined && serverCfg.notifyCustomerOnOrderPlaced === undefined) {
        mergedRaw.notifyCustomerOnOrderPlaced = Boolean(siteSettings.orderSecuritySettings.orderConfirmationSms);
      }
      setSettings(mergedRaw);

      // Combine server logs & Firestore logs cleanly deduplicated by ID
      const serverLogList: SMSLog[] = Array.isArray(logsRes?.logs) ? logsRes.logs : [];
      const seen = new Set<string>();
      const combined: SMSLog[] = [];
      for (const item of [...serverLogList, ...(Array.isArray(fbLogs) ? fbLogs : [])]) {
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        combined.push(item);
      }
      combined.sort(
        (a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime()
      );
      setLogs(combined);

      if (logsRes?.retention) {
        setRetention(logsRes.retention);
      }
    } catch {
      showToast('error', 'SMS তথ্য লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }, [siteSettings?.orderSecuritySettings?.orderConfirmationSms, showToast]);

  useEffect(() => {
    loadAll();
    const onIntegrationChanged = () => loadAll();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onIntegrationChanged);
    return () => window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onIntegrationChanged);
  }, [loadAll]);

  const figures = useMemo(() => computeSmsLogFigures(logs), [logs]);
  const monthlyTally: SMSMonthlyTally = useMemo(
    () => computeSmsMonthlyTally(logs, settings),
    [logs, settings]
  );

  const storeName = siteSettings?.siteName || 'KenaX BD';
  const supportPhone =
    siteSettings?.contactPhone || settings.adminAlertMobile || OWNER_AUTHORIZED_ALERT_MOBILE;

  const handleSaveSettings = async (override?: SMSSettings) => {
    const payload = override || settings;
    setSaving(true);
    try {
      // Never write credentials from this tab — Integration Vault owns API keys
      const sanitized: SMSSettings = {
        ...payload,
        apiKey: '',
        apiSecret: '',
        adminAlertMobile:
          !payload.adminAlertMobile || payload.adminAlertMobile === '01712345678'
            ? OWNER_AUTHORIZED_ALERT_MOBILE
            : payload.adminAlertMobile.trim(),
      };

      const resp = await fetch('/api/sms/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          settings: sanitized,
          actorName: currentStaff?.name || currentStaff?.email || 'Admin',
        }),
      });
      if (isJsonApiResponse(resp)) {
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || !json?.success) {
          throw new Error(json?.error || 'SMS সেটিংস সংরক্ষণ করা যায়নি।');
        }
      }

      await saveSMSSettingsToDB(sanitized).catch(() => {});
      invalidateSMSCache();
      dispatchIntegrationsUpdated();

      // Unify two-way with Order Settings' orderConfirmationSms switch (§2)
      if (onUpdateSiteSettings && siteSettings?.orderSecuritySettings) {
        const nextConfirm = Boolean(sanitized.notifyCustomerOnOrderPlaced);
        if (siteSettings.orderSecuritySettings.orderConfirmationSms !== nextConfirm) {
          await onUpdateSiteSettings({
            orderSecuritySettings: {
              ...siteSettings.orderSecuritySettings,
              orderConfirmationSms: nextConfirm,
            },
          });
        }
      }

      onRecordAudit?.(
        'SMS Settings Updated',
        'sms_gateway',
        'sms_settings',
        'SMS ট্রিগার, টেমপ্লেট ও অ্যালার্ট সেটিংস সংরক্ষণ করা হয়েছে'
      );
      showToast('success', 'SMS সেটিংস সফলভাবে সংরক্ষিত হয়েছে।');
    } catch (err: any) {
      showToast('error', err?.message || 'সেভ করতে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const handleRefreshBalance = async () => {
    setRefreshingBalance(true);
    try {
      const resp = await fetch('/api/sms/balance/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'ব্যালেন্স রিফ্রেশ করা যায়নি।');
      }
      setBalance(data.balance || null);
      showToast('success', 'গেটওয়ে ব্যালেন্স আপডেট করা হয়েছে।');
    } catch (err: any) {
      showToast('error', err?.message || 'ব্যালেন্স যাচাই ব্যর্থ হয়েছে।');
    } finally {
      setRefreshingBalance(false);
    }
  };

  const handleFlushQuietQueue = async () => {
    setFlushingQuiet(true);
    try {
      const resp = await fetch('/api/sms/quiet/flush', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.success) {
        throw new Error(data?.error || 'অপেক্ষমাণ SMS পাঠানো যায়নি।');
      }
      showToast(
        'success',
        `অপেক্ষমাণ ${toBanglaDigits(data.total || 0)} টি SMS থেকে ${toBanglaDigits(data.sent || 0)} টি পাঠানো হয়েছে।`
      );
      await loadAll();
    } catch (err: any) {
      showToast('error', err?.message || 'অপেক্ষমাণ SMS পাঠানো ব্যর্থ হয়েছে।');
    } finally {
      setFlushingQuiet(false);
    }
  };

  const handleUpdateRetention = async (next: {
    autoDeleteEnabled: boolean;
    retentionDays: 7 | 14 | 30 | 60;
  }) => {
    try {
      const resp = await fetch('/api/sms/logs/retention', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(next),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        setRetention(data.retention);
        showToast('success', 'লগ অটো-ডিলিট সেটিংস আপডেট হয়েছে।');
        if (data.deletedCount > 0) await loadAll();
      }
    } catch {
      showToast('error', 'লগ সেটিংস সংরক্ষণ করা যায়নি।');
    }
  };

  const handleDeleteLogs = async (params: { ids?: string[]; clearAll?: boolean }) => {
    try {
      const resp = await fetch('/api/sms/logs', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(params),
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.success) {
        showToast('success', `${toBanglaDigits(data.deletedCount || 0)} টি SMS লগ মুছে ফেলা হয়েছে।`);
        await loadAll();
      }
    } catch {
      showToast('error', 'লগ মুছতে সমস্যা হয়েছে।');
    }
  };

  const subTabs: Array<{ id: SmsSubTab; labelBn: string; icon: React.ElementType }> = [
    { id: 'triggers', labelBn: 'ট্রিগার ও টেমপ্লেট', icon: Bell },
    { id: 'test', labelBn: 'টেস্ট SMS', icon: Send },
    { id: 'logs', labelBn: 'ডেলিভারি লগ', icon: History },
    { id: 'research', labelBn: 'নম্বর Research', icon: FileSearch },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-10">
      {/* Header Row — Single Bangla Title, NO Subtitle, NO Fake "LIVE SYSTEM" Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#0F766E] text-white flex items-center justify-center shadow-xs shrink-0">
            <MessageSquare className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight truncate">
            SMS গেটওয়ে ও অ্যালার্ট
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
              connected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-slate-100 border-slate-200 text-slate-600'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                connected ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
            {connected
              ? `${providerNameBn}${senderIdLabel ? ` · ${senderIdLabel}` : ''}`
              : 'সংযুক্ত নয়'}
          </span>

          {connected && isSandboxMode && (
            <span className="inline-flex items-center px-2.5 py-1.5 rounded-xl text-xs font-bold border bg-amber-50 border-amber-300 text-amber-900">
              স্যান্ডবক্স (TEST)
            </span>
          )}

          {onNavigateToIntegration && (
            <button
              type="button"
              onClick={onNavigateToIntegration}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#FFF9EC] border border-[#EAE0C8] text-xs font-bold text-[#0F766E] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              Integration-এ যান
            </button>
          )}
        </div>
      </div>

      {/* Feedback Toast */}
      {toast && (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 border ${
            toast.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {/* (t) Dedicated Balance / Recharge Card */}
      <SmsBalanceCard
        connected={connected}
        balance={balance}
        monthlyTally={monthlyTally}
        lowThresholdBdt={settings.lowBalanceThresholdBdt}
        refreshing={refreshingBalance}
        onRefreshBalance={handleRefreshBalance}
        onNavigateToIntegration={onNavigateToIntegration}
      />

      {/* Simple Top Figures Strip — ZERO Charts (§4) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">মোট পাঠানো</div>
          <div className="text-2xl font-extrabold text-slate-900 mt-1">
            {toBanglaDigits(figures.totalSent)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">সফল</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">
            {toBanglaDigits(figures.successCount)}
          </div>
          {(figures.simulatedCount ?? 0) > 0 && (
            <div className="text-[11px] font-semibold text-amber-800 mt-0.5">
              স্যান্ডবক্স: {toBanglaDigits(figures.simulatedCount ?? 0)}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">ব্যর্থ</div>
          <div className="text-2xl font-extrabold text-rose-600 mt-1">
            {toBanglaDigits(figures.failedCount)}
          </div>
        </div>

        <div className="rounded-2xl border border-[#EAE0C8] bg-white p-4 shadow-2xs">
          <div className="text-xs font-semibold text-slate-500">মোট পার্ট</div>
          <div className="text-2xl font-extrabold text-[#0F766E] mt-1">
            {toBanglaDigits(figures.totalParts)}
          </div>
        </div>
      </div>

      {/* Clean Navigation Tabs */}
      <div className="flex flex-wrap gap-2 bg-[#FFF9EC] p-1.5 rounded-2xl border border-[#EAE0C8]">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`flex-1 min-w-[130px] min-h-[42px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.labelBn}</span>
            </button>
          );
        })}
      </div>

      {/* Loading Skeleton or Active Panel */}
      {loading ? (
        <div className="rounded-2xl border border-[#EAE0C8] bg-white p-8 text-center text-sm font-semibold text-slate-500">
          লোড হচ্ছে...
        </div>
      ) : (
        <>
          {activeTab === 'triggers' && (
            <SmsTriggersAndMappingPanel
              settings={settings}
              orders={orders}
              monthlyTally={monthlyTally}
              quietQueueCount={quietQueueCount}
              storeName={storeName}
              supportPhone={supportPhone}
              saving={saving}
              flushingQuiet={flushingQuiet}
              onChangeSettings={setSettings}
              onSaveSettings={handleSaveSettings}
              onFlushQuietQueue={handleFlushQuietQueue}
            />
          )}

          {activeTab === 'test' && (
            <SmsTestPanel
              connected={connected}
              settings={settings}
              balance={balance}
              orders={orders}
              ownerPhone={supportPhone}
              storeName={storeName}
              supportPhone={supportPhone}
              onDispatched={loadAll}
            />
          )}

          {activeTab === 'logs' && (
            <SmsLogsPanel
              logs={logs}
              retention={retention}
              onUpdateRetention={handleUpdateRetention}
              onDeleteLogs={handleDeleteLogs}
            />
          )}

          {activeTab === 'research' && (
            <SmsNumberResearchPanel
              logs={logs}
              orders={orders}
              onOpenCourierFraud={onOpenCourierFraudWithPhone}
            />
          )}
        </>
      )}
    </div>
  );
};
