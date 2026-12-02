import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  MessageSquare,
  Radio,
  FileText,
  Send,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Link2,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import type {
  CustomerRecord,
  Order,
  StaffUser,
  UserRole,
  WebhookRetentionConfig,
  WhatsAppMessageRecord,
  WhatsAppSettings,
} from '../../types';
import {
  DEFAULT_WHATSAPP_SETTINGS,
  DEFAULT_WHATSAPP_TEMPLATES,
  getWhatsAppSettingsFromDB,
  groupMessagesIntoConversations,
  saveWhatsAppSettingsToDB,
  subscribeToWhatsAppCustomNames,
  subscribeToWhatsAppMessages,
  subscribeToWhatsAppPinnedChats,
  subscribeToWhatsAppSettings,
  triggerWhatsAppWebhookCleanup,
} from '../../lib/whatsappService';
import { hasPermission } from '../../lib/permissions';
import {
  computeWhatsAppLogFigures,
  detectPlaceholderNumberWarning,
  resolveWhatsAppConnectionState,
  type WhatsAppConfigStatusPayload,
} from '../../lib/whatsappAutomationHelpers';
import {
  dispatchIntegrationsUpdated,
  INTEGRATIONS_UPDATED_EVENT,
  isJsonApiResponse,
  testIntegration,
} from '../../lib/integrationsApiClient';
import { resolveCanonicalAlertChannels } from '../../lib/notificationChannelsResolver';
import { WhatsAppInboxPanel } from './whatsapp/WhatsAppInboxPanel';
import { WhatsAppWebhookLogsPanel, type WebhookLogEntry } from './whatsapp/WhatsAppWebhookLogsPanel';
import { WhatsAppTemplatesPanel } from './whatsapp/WhatsAppTemplatesPanel';
import { WhatsAppQuickSenderPanel } from './whatsapp/WhatsAppQuickSenderPanel';

interface AdminWhatsAppAutomationProps {
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  orders: Order[];
  customers?: CustomerRecord[];
  onRecordAudit?: (action: string, category: string, target: string, details: string) => void;
  onNavigateToIntegration?: () => void;
}

type SubTabId = 'inbox' | 'webhooks' | 'templates' | 'quick-sender';

const DEFAULT_RETENTION: WebhookRetentionConfig = {
  autoDeleteEnabled: false,
  retentionDays: 7,
  lastCleanupAt: null,
};

export const AdminWhatsAppAutomation: React.FC<AdminWhatsAppAutomationProps> = ({
  currentRole,
  currentStaff,
  orders,
  customers = [],
  onRecordAudit,
  onNavigateToIntegration,
}) => {
  const [settings, setSettings] = useState<WhatsAppSettings>(DEFAULT_WHATSAPP_SETTINGS);
  const [activeSubTab, setActiveSubTab] = useState<SubTabId>('inbox');
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Unified message log, webhook audit log, retention config, and real Integration Hub configStatus
  const [liveMessages, setLiveMessages] = useState<WhatsAppMessageRecord[]>([]);
  const [liveWebhooks, setLiveWebhooks] = useState<WebhookLogEntry[]>([]);
  const [webhookRetention, setWebhookRetention] = useState<WebhookRetentionConfig>(DEFAULT_RETENTION);
  const [configStatus, setConfigStatus] = useState<WhatsAppConfigStatusPayload | null>(null);
  const [verifyingToken, setVerifyingToken] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{ ok: boolean; text: string } | null>(null);

  const handleVerifyMetaToken = async () => {
    setVerifyingToken(true);
    setVerifyResult(null);
    try {
      const res = await testIntegration('whatsapp');
      setVerifyResult({
        ok: Boolean(res?.ok),
        text:
          res?.result?.messageBn ||
          res?.error ||
          (res?.ok ? 'WhatsApp Token যাচাই সফল হয়েছে।' : 'WhatsApp Token যাচাই ব্যর্থ হয়েছে।'),
      });
    } catch (err: any) {
      setVerifyResult({
        ok: false,
        text: err?.message || 'WhatsApp Token যাচাই করা যায়নি।',
      });
    } finally {
      setVerifyingToken(false);
    }
  };

  const [pinnedChats, setPinnedChats] = useState<string[]>([]);
  const [customNames, setCustomNames] = useState<Record<string, string>>({});

  const canEdit = useMemo(() => {
    if (currentRole === 'super_admin' || currentRole === 'admin') return true;
    const customPerms = (currentStaff as any)?.customPermissions;
    return hasPermission(currentRole, customPerms, 'manage_orders');
  }, [currentRole, currentStaff]);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/messages');
      if (res.ok && isJsonApiResponse(res)) {
        const data = await res.json();
        if (Array.isArray(data.messages)) {
          setLiveMessages(data.messages);
        }
        if (Array.isArray(data.webhooks)) {
          setLiveWebhooks(data.webhooks);
        }
        if (data.webhookRetention) {
          setWebhookRetention(data.webhookRetention);
        }
        if (data.configStatus) {
          setConfigStatus(data.configStatus);
        }
        return;
      }
    } catch {
      // Fall back to canonical channel state below
    }

    try {
      const channelsRes = await resolveCanonicalAlertChannels().catch(() => null);
      const waCh = channelsRes?.channels?.find((c) => c.channel === 'WhatsApp');
      if (waCh) {
        setConfigStatus({
          isConfigured: Boolean(waCh.connected || waCh.status === 'partial'),
          hasAccessToken: Boolean(waCh.secretMeta?.accessToken?.configured),
          hasPhoneNumberId: Boolean(waCh.publicConfig?.phoneNumberId),
          isDisconnected: waCh.status === 'not_connected' && !waCh.connected,
          lastTestOk: waCh.lastTestOk,
          lastTestedAt: waCh.lastTestedAt,
          lastTestMessageBn: waCh.lastTestMessageBn,
          lastActivityAt: null,
          lastActivitySummary: null,
        });
      }
    } catch {}
  }, []);

  useEffect(() => {
    let mounted = true;

    getWhatsAppSettingsFromDB().then((loaded) => {
      if (mounted && loaded) {
        setSettings({
          ...DEFAULT_WHATSAPP_SETTINGS,
          ...loaded,
          templates: {
            ...DEFAULT_WHATSAPP_TEMPLATES,
            ...(loaded.templates || {}),
          },
        });
      }
    });

    const unsubSettings = subscribeToWhatsAppSettings((loaded) => {
      if (!mounted) return;
      setSettings({
        ...DEFAULT_WHATSAPP_SETTINGS,
        ...loaded,
        templates: {
          ...DEFAULT_WHATSAPP_TEMPLATES,
          ...(loaded.templates || {}),
        },
      });
    });

    const unsubMessages = subscribeToWhatsAppMessages((msgs, webhooks, cfg) => {
      if (!mounted) return;
      setLiveMessages(msgs || []);
      if (Array.isArray(webhooks)) setLiveWebhooks(webhooks);
      if (cfg) setConfigStatus(cfg);
    });

    const unsubPinned = subscribeToWhatsAppPinnedChats((list) => {
      if (mounted) setPinnedChats(list || []);
    });

    const unsubNames = subscribeToWhatsAppCustomNames((map) => {
      if (mounted) setCustomNames(map || {});
    });

    fetchSnapshot();
    const onIntegSync = () => fetchSnapshot();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onIntegSync);

    return () => {
      mounted = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onIntegSync);
      unsubSettings();
      unsubMessages();
      unsubPinned();
      unsubNames();
    };
  }, [fetchSnapshot]);

  // Run honest lazy expiry cleanup when opening the Webhook Audit Logs sub-tab
  useEffect(() => {
    if (activeSubTab !== 'webhooks' || !webhookRetention.autoDeleteEnabled) return;
    triggerWhatsAppWebhookCleanup()
      .then((res) => {
        if (res.success) {
          if (Array.isArray(res.webhooks)) setLiveWebhooks(res.webhooks);
          if (res.webhookRetention) {
            setWebhookRetention((prev) =>
              prev.autoDeleteEnabled === res.webhookRetention.autoDeleteEnabled &&
              prev.retentionDays === res.webhookRetention.retentionDays &&
              prev.lastCleanupAt === res.webhookRetention.lastCleanupAt
                ? prev
                : res.webhookRetention
            );
          }
        }
      })
      .catch(() => {});
  }, [activeSubTab, webhookRetention.autoDeleteEnabled]);

  const connectionState = useMemo(
    () => resolveWhatsAppConnectionState(configStatus),
    [configStatus]
  );

  const figures = useMemo(
    () => computeWhatsAppLogFigures(liveMessages),
    [liveMessages]
  );

  const conversations = useMemo(
    () => groupMessagesIntoConversations(liveMessages, customNames, pinnedChats),
    [liveMessages, customNames, pinnedChats]
  );

  const placeholderWarning = useMemo(
    () => detectPlaceholderNumberWarning(settings.businessNumber),
    [settings.businessNumber]
  );

  const handleSaveSettings = async (override?: WhatsAppSettings) => {
    if (!canEdit) return;
    setSaving(true);
    setSaveSuccess(false);
    const payload = override || settings;
    try {
      await saveWhatsAppSettingsToDB(payload);
      dispatchIntegrationsUpdated();
      setSaveSuccess(true);
      onRecordAudit?.(
        'WhatsApp টেমপ্লেট ও ম্যাপিং সংরক্ষণ',
        'whatsapp',
        'whatsapp_settings_config',
        'হোয়াটসঅ্যাপ টেমপ্লেট ও স্ট্যাটাস ম্যাপিং হালনাগাদ করা হয়েছে'
      );
      setTimeout(() => setSaveSuccess(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleGoToIntegration = () => {
    if (onNavigateToIntegration) {
      onNavigateToIntegration();
      return;
    }
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('view', 'admin');
      url.searchParams.set('tab', 'integration-settings');
      window.history.pushState({}, '', url.toString());
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch {}
  };

  const subTabs: Array<{ id: SubTabId; label: string; icon: React.ReactNode; badge?: number }> = [
    {
      id: 'inbox',
      label: 'ইনবক্স',
      icon: <MessageSquare className="w-4 h-4" />,
      badge: figures.unreadCount > 0 ? figures.unreadCount : undefined,
    },
    {
      id: 'webhooks',
      label: 'ওয়েবহুক লগ',
      icon: <Radio className="w-4 h-4" />,
      badge: liveWebhooks.length > 0 ? liveWebhooks.length : undefined,
    },
    {
      id: 'templates',
      label: 'টেমপ্লেট ও ম্যাপিং',
      icon: <FileText className="w-4 h-4" />,
    },
    {
      id: 'quick-sender',
      label: '১-ক্লিক অর্ডার সেন্ডার',
      icon: <Send className="w-4 h-4" />,
    },
  ];

  return (
    <div className="space-y-5 max-w-full overflow-x-hidden">
      {/* TOP HEADER: Single Title (NO subtitle), Honest Connection Badge, Actual Delivery Mode & Integration Link */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
              হোয়াটসঅ্যাপ অটোমেশন
            </h1>

            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                connectionState.isVerified
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-[#FFF9EC] text-amber-900 border-[#F2A007]/60'
              }`}
              title={connectionState.detailBn}
            >
              {connectionState.isVerified ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-[#F2A007]" />
              )}
              {connectionState.badgeLabelBn}
            </span>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-teal-50 text-[#0F766E] border border-teal-200">
              <Link2 className="w-3.5 h-3.5" />
              {connectionState.deliveryModeLabelBn}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto shrink-0">
            <button
              type="button"
              onClick={handleVerifyMetaToken}
              disabled={verifyingToken}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
            >
              {verifyingToken ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>টোকেন যাচাই করুন</span>
            </button>

            <button
              type="button"
              onClick={handleGoToIntegration}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0F766E] text-[#0F766E] hover:bg-[#FFF9EC] text-xs font-bold transition-colors cursor-pointer"
            >
              <span>Integration-এ যান</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {verifyResult && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-start gap-2 ${
              verifyResult.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-700'
            }`}
          >
            {verifyResult.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{verifyResult.text}</span>
          </div>
        )}

        {/* Non-destructive warning if stored businessNumber is a placeholder */}
        {placeholderWarning && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/60 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#F2A007] shrink-0 mt-0.5" />
            <span>{placeholderWarning}</span>
          </div>
        )}

        {/* PLAIN TEXT FIGURES FROM REAL MESSAGE LOG (ZERO CHARTS) */}
        <div className="pt-3 border-t border-slate-100">
          {!figures.hasAnyActivity ? (
            <p className="text-xs font-medium text-slate-600">
              এখনো কোনো মেসেজ লগ নেই — আজ পাঠানো ০ · আজ এসেছে ০ · মোট conversation ০ · পড়া হয়নি ০
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70">
                <span className="block text-[11px] font-medium text-slate-500">আজ পাঠানো</span>
                <span className="text-base font-bold text-slate-900 tabular-nums">{figures.sentToday}</span>
              </div>
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70">
                <span className="block text-[11px] font-medium text-slate-500">আজ এসেছে</span>
                <span className="text-base font-bold text-slate-900 tabular-nums">{figures.receivedToday}</span>
              </div>
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70">
                <span className="block text-[11px] font-medium text-slate-500">মোট conversation</span>
                <span className="text-base font-bold text-slate-900 tabular-nums">{figures.totalConversations}</span>
              </div>
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/70">
                <span className="block text-[11px] font-medium text-slate-500">পড়া হয়নি</span>
                <span className="text-base font-bold text-[#0F766E] tabular-nums">{figures.unreadCount}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* CLEAN 4-TAB NAVIGATION (Webhook Audit Logs directly beside Inbox; NO Settings/Credentials tab) */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-xs">
        {subTabs.map((tab) => {
          const isActive = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#0F766E] text-white shadow-2xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* SUB-TAB CONTENT */}
      {activeSubTab === 'inbox' && (
        <WhatsAppInboxPanel
          conversations={conversations}
          customers={customers}
          settings={settings}
          connectionState={connectionState}
          pinnedChats={pinnedChats}
          customNames={customNames}
          currentStaff={currentStaff}
          canEdit={canEdit}
          onRefresh={fetchSnapshot}
          onPinnedChange={setPinnedChats}
          onCustomNameChange={(phone, name) =>
            setCustomNames((prev) => ({ ...prev, [phone]: name }))
          }
        />
      )}

      {activeSubTab === 'webhooks' && (
        <WhatsAppWebhookLogsPanel
          webhooks={liveWebhooks}
          retention={webhookRetention}
          canEdit={canEdit}
          onWebhooksChange={(nextHooks, nextRet) => {
            setLiveWebhooks(nextHooks);
            if (nextRet) setWebhookRetention(nextRet);
          }}
          onRefresh={fetchSnapshot}
        />
      )}

      {activeSubTab === 'templates' && (
        <WhatsAppTemplatesPanel
          settings={settings}
          connectionState={connectionState}
          canEdit={canEdit}
          saving={saving}
          saveSuccess={saveSuccess}
          onSettingsChange={setSettings}
          onSaveSettings={handleSaveSettings}
        />
      )}

      {activeSubTab === 'quick-sender' && (
        <WhatsAppQuickSenderPanel
          orders={orders}
          settings={settings}
          connectionState={connectionState}
          currentStaff={currentStaff}
          canEdit={canEdit}
          onRefresh={fetchSnapshot}
        />
      )}
    </div>
  );
};
