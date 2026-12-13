import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  doc,
  collection,
  onSnapshot,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  deleteField,
} from 'firebase/firestore';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  Bell,
  Mail,
  MessageCircle,
  Send,
  Radio,
  Plus,
  Pencil,
  Trash2,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Clock,
  LogIn,
  RefreshCw,
  Settings2,
  Copy,
  Zap,
} from 'lucide-react';
import { db, auth, logActivityToDB, OperationType } from '../../lib/firebase';
import { IS_TEST_ENV } from '../../lib/appEnv';
import { useLanguage } from '../../context/LanguageContext';
import { StaffUser, UserRole, SiteSettings } from '../../types';
import type {
  AlertChannelId,
  AlertChannelPublicState,
  AlertWarningEntry,
} from '../../lib/integrationCatalogue';
import {
  fetchAlertWarnings,
  resolveAlertWarning,
  deleteAlertWarning,
  configureAlertChannel,
  toggleAlertChannel,
  testAlertChannel,
  dispatchAlertRule,
  INTEGRATIONS_UPDATED_EVENT,
} from '../../lib/integrationsApiClient';
import { GMAIL_CONNECTION_UPDATED_EVENT } from '../../lib/emailService';
import {
  getChannelStatusLabelBn,
  resolveCanonicalAlertChannels,
} from '../../lib/notificationChannelsResolver';

// ============================================================================
// TYPES & CONSTANTS (Backward-compatible with existing Email Alert Rules)
// ============================================================================

export type AlertChannel = AlertChannelId;

export type AlertEventType =
  | 'New Order'
  | 'Order Status Change'
  | 'Low Stock'
  | 'Out of Stock'
  | 'New Customer'
  | 'Incomplete Orders Digest'
  | 'Daily Sales Summary';

export type AlertFrequency = 'Instant' | 'Batch' | 'Daily';

export interface AlertSettingsDoc {
  sendEmailAlerts: boolean;
  sendWhatsAppAlerts?: boolean;
  sendTelegramAlerts?: boolean;
  sendSmsAlerts?: boolean;
  checkIntervalMinutes: number;
  updatedAt?: unknown;
  updatedBy?: string;
}

export interface AlertRuleDoc {
  id: string;
  name: string;
  channel: AlertChannel;
  channels?: AlertChannel[];
  eventType: AlertEventType;
  frequency: AlertFrequency;
  intervalMinutes?: number;
  dailyTime?: string;
  enabled: boolean;
}

export interface AdminAlertCenterProps {
  settings?: SiteSettings;
  currentUserRole?: UserRole;
  currentStaff?: StaffUser | null;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: Record<string, any>
  ) => void;
  onNavigateToIntegration?: () => void;
}

const ALL_CHANNELS: AlertChannel[] = ['Email', 'WhatsApp', 'Telegram', 'SMS'];

const EVENT_TYPE_OPTIONS: Array<{ value: AlertEventType; labelBn: string }> = [
  { value: 'New Order', labelBn: 'নতুন অর্ডার' },
  { value: 'Order Status Change', labelBn: 'অর্ডারের স্ট্যাটাস পরিবর্তন' },
  { value: 'Low Stock', labelBn: 'স্টক কম' },
  { value: 'Out of Stock', labelBn: 'স্টক শেষ' },
  { value: 'New Customer', labelBn: 'নতুন কাস্টমার' },
  { value: 'Incomplete Orders Digest', labelBn: 'অসম্পূর্ণ অর্ডার সারাংশ' },
  { value: 'Daily Sales Summary', labelBn: 'দৈনিক বিক্রয় সারাংশ' },
];

const FREQUENCY_OPTIONS: Array<{ value: AlertFrequency; labelBn: string }> = [
  { value: 'Instant', labelBn: 'তাৎক্ষণিক' },
  { value: 'Batch', labelBn: 'নির্দিষ্ট পর পর' },
  { value: 'Daily', labelBn: 'দৈনিক নির্দিষ্ট সময়ে' },
];

const MASTER_CHECK_INTERVAL_OPTIONS = [
  { value: 5, label: 'প্রতি ৫ মিনিট' },
  { value: 15, label: 'প্রতি ১৫ মিনিট' },
  { value: 30, label: 'প্রতি ৩০ মিনিট' },
  { value: 60, label: 'প্রতি ১ ঘণ্টা' },
  { value: 120, label: 'প্রতি ২ ঘণ্টা' },
  { value: 360, label: 'প্রতি ৬ ঘণ্টা' },
];

const RULE_BATCH_INTERVAL_OPTIONS = [
  { value: 15, label: 'প্রতি ১৫ মিনিট' },
  { value: 30, label: 'প্রতি ৩০ মিনিট' },
  { value: 60, label: 'প্রতি ১ ঘণ্টা' },
  { value: 120, label: 'প্রতি ২ ঘণ্টা' },
  { value: 360, label: 'প্রতি ৬ ঘণ্টা' },
];

const DEFAULT_ALERT_SETTINGS: AlertSettingsDoc = {
  sendEmailAlerts: true,
  checkIntervalMinutes: 15,
};

const VALID_EVENT_TYPES = new Set<AlertEventType>(EVENT_TYPE_OPTIONS.map((o) => o.value));
const VALID_CHANNELS = new Set<AlertChannel>(ALL_CHANNELS);

const toBn = (n: number | string) =>
  String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);

function formatBnTime(iso?: string | null): string {
  if (!iso) return 'কখনো নয়';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'অজানা';
  return d.toLocaleString('bn-BD', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getRuleChannels(rule: Pick<AlertRuleDoc, 'channel' | 'channels'>): AlertChannel[] {
  if (Array.isArray(rule.channels) && rule.channels.length > 0) {
    const valid = rule.channels.filter((c): c is AlertChannel => VALID_CHANNELS.has(c));
    if (valid.length > 0) return Array.from(new Set(valid));
  }
  if (rule.channel && VALID_CHANNELS.has(rule.channel)) return [rule.channel];
  return ['Email'];
}

function getChannelLabelBn(ch: AlertChannel): string {
  if (ch === 'Email') return 'ইমেইল';
  if (ch === 'WhatsApp') return 'হোয়াটসঅ্যাপ';
  if (ch === 'Telegram') return 'টেলিগ্রাম';
  return 'এসএমএস';
}

function getChannelIcon(ch: AlertChannel) {
  if (ch === 'Email') return Mail;
  if (ch === 'WhatsApp') return MessageCircle;
  if (ch === 'Telegram') return Send;
  return Radio;
}

function getEventLabelBn(ev: AlertEventType): string {
  return EVENT_TYPE_OPTIONS.find((e) => e.value === ev)?.labelBn || ev;
}

function formatRuleScheduleBn(rule: AlertRuleDoc): string {
  if (rule.frequency === 'Instant') return 'তাৎক্ষণিক';
  if (rule.frequency === 'Batch') {
    const mins = Number(rule.intervalMinutes) || 60;
    if (mins >= 60 && mins % 60 === 0) {
      return `প্রতি ${toBn(mins / 60)} ঘণ্টা`;
    }
    return `প্রতি ${toBn(mins)} মিনিট`;
  }
  const timeStr = rule.dailyTime || '22:00';
  return `প্রতিদিন ${timeStr}`;
}

function logFirestoreError(error: unknown, op: OperationType, path: string) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType: op,
    path,
    uid: auth.currentUser?.uid || null,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
}

function formatFirestoreErrBn(error: unknown): string {
  const code = String((error as any)?.code || '').toLowerCase();
  if (code.includes('permission-denied')) {
    return 'Firestore অ্যাক্সেস অনুমোদিত নয় — সুপার অ্যাডমিন Google অ্যাকাউন্ট দিয়ে সাইন-ইন করুন।';
  }
  return (error as any)?.message || 'Firestore-এ সংরক্ষণ ব্যর্থ হয়েছে।';
}

// ============================================================================
// CHANNEL CONFIG MODAL
// ============================================================================

interface ChannelConfigModalProps {
  channelState: AlertChannelPublicState;
  defaultEmail: string;
  defaultPhone: string;
  whatsappSnippet: string;
  onClose: () => void;
  onSaved: (channels: AlertChannelPublicState[]) => void;
}

const ChannelConfigModal: React.FC<ChannelConfigModalProps> = ({
  channelState,
  defaultEmail,
  defaultPhone,
  whatsappSnippet,
  onClose,
  onSaved,
}) => {
  const ch = channelState.channel;
  const pub = channelState.publicConfig || {};
  const meta = channelState.secretMeta || {};

  // Email fields
  const [recipientEmail, setRecipientEmail] = useState(String(pub.recipientEmail || defaultEmail || ''));
  const [testRecipientEmail, setTestRecipientEmail] = useState(String(pub.testRecipientEmail || ''));
  const [fromEmail, setFromEmail] = useState(String(pub.fromEmail || 'alerts@kenaxbd.com'));
  const [resendApiKey, setResendApiKey] = useState('');

  // WhatsApp fields (Meta Cloud API)
  const [phoneNumberId, setPhoneNumberId] = useState(String(pub.phoneNumberId || ''));
  const [waAccessToken, setWaAccessToken] = useState('');
  const [templateName, setTemplateName] = useState(String(pub.templateName || 'kenax_alert_notice'));
  const [templateLanguage, setTemplateLanguage] = useState(String(pub.templateLanguage || 'en_US'));
  const [waRecipientPhone, setWaRecipientPhone] = useState(String(pub.recipientPhone || defaultPhone || ''));
  const [waTestRecipientPhone, setWaTestRecipientPhone] = useState(String(pub.testRecipientPhone || ''));

  // Telegram fields
  const [tgBotToken, setTgBotToken] = useState('');
  const [tgChatId, setTgChatId] = useState(String(pub.chatId || ''));
  const [tgTestChatId, setTgTestChatId] = useState(String(pub.testChatId || ''));

  // SMS fields
  const [smsProvider, setSmsProvider] = useState(String(pub.provider || 'bulksmsbd'));
  const [smsApiKey, setSmsApiKey] = useState('');
  const [smsSenderId, setSmsSenderId] = useState(String(pub.senderId || ''));
  const [smsCustomEndpoint, setSmsCustomEndpoint] = useState(String(pub.customEndpoint || ''));
  const [smsRecipientPhone, setSmsRecipientPhone] = useState(String(pub.recipientPhone || defaultPhone || ''));
  const [smsTestRecipientPhone, setSmsTestRecipientPhone] = useState(String(pub.testRecipientPhone || ''));

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSnippet, setCopiedSnippet] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      let publicConfig: Record<string, any> = {};
      let secrets: Record<string, string> = {};

      if (ch === 'Email') {
        publicConfig = {
          recipientEmail: recipientEmail.trim(),
          testRecipientEmail: testRecipientEmail.trim(),
          fromEmail: fromEmail.trim() || 'alerts@kenaxbd.com',
        };
        if (resendApiKey.trim()) secrets.resendApiKey = resendApiKey.trim();
      } else if (ch === 'WhatsApp') {
        if (!phoneNumberId.trim()) {
          setErrorMsg('Meta WhatsApp Cloud API-এর Phone Number ID দিন।');
          setSaving(false);
          return;
        }
        if (!waAccessToken.trim() && !meta.accessToken?.configured) {
          setErrorMsg('Meta WhatsApp Access Token দিন।');
          setSaving(false);
          return;
        }
        publicConfig = {
          phoneNumberId: phoneNumberId.trim(),
          templateName: templateName.trim() || 'kenax_alert_notice',
          templateLanguage: templateLanguage.trim() || 'en_US',
          recipientPhone: waRecipientPhone.trim(),
          testRecipientPhone: waTestRecipientPhone.trim(),
        };
        if (waAccessToken.trim()) secrets.accessToken = waAccessToken.trim();
      } else if (ch === 'Telegram') {
        if (!tgChatId.trim()) {
          setErrorMsg('Telegram Chat ID দিন।');
          setSaving(false);
          return;
        }
        if (!tgBotToken.trim() && !meta.botToken?.configured) {
          setErrorMsg('Telegram Bot Token দিন।');
          setSaving(false);
          return;
        }
        publicConfig = { chatId: tgChatId.trim(), testChatId: tgTestChatId.trim() };
        if (tgBotToken.trim()) secrets.botToken = tgBotToken.trim();
      } else if (ch === 'SMS') {
        if (!smsApiKey.trim() && !meta.apiKey?.configured) {
          setErrorMsg('SMS গেটওয়ে API Key দিন।');
          setSaving(false);
          return;
        }
        publicConfig = {
          provider: smsProvider,
          senderId: smsSenderId.trim(),
          customEndpoint: smsCustomEndpoint.trim(),
          recipientPhone: smsRecipientPhone.trim(),
          testRecipientPhone: smsTestRecipientPhone.trim(),
        };
        if (smsApiKey.trim()) secrets.apiKey = smsApiKey.trim();
      }

      const res = await configureAlertChannel(ch, {
        publicConfig,
        secrets,
        enabled: true,
      });
      if (res.ok) {
        onSaved(res.channels);
        onClose();
      } else {
        setErrorMsg('চ্যানেল সেটিংস সংরক্ষণ করা যায়নি।');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'সংরক্ষণে সমস্যা হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  const Icon = getChannelIcon(ch);

  return (
    <div
      className="fixed inset-0 z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={saving ? undefined : onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sticky top-0 z-10 px-4 sm:px-5 pt-4 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Icon className="w-4 h-4" />
            </span>
            <h3 className="text-base font-extrabold text-slate-900">
              {channelState.nameBn} সেটআপ
            </h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-4 sm:p-5 space-y-4">
          <div className="rounded-xl bg-white border border-[#EAE0C8] p-4 space-y-3">
            {ch === 'Email' && (
              <>
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    মালিকের অ্যালার্ট ইমেইল (LIVE)
                  </label>
                  <input
                    type="email"
                    value={recipientEmail}
                    onChange={(e) => setRecipientEmail(e.target.value)}
                    placeholder="owner@kenaxbd.com"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-amber-900 mb-1">
                    টেস্ট অ্যালার্ট ইমেইল (TEST মোডের জন্য)
                  </label>
                  <input
                    type="email"
                    value={testRecipientEmail}
                    onChange={(e) => setTestRecipientEmail(e.target.value)}
                    placeholder="test-alerts@example.com"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-amber-200 bg-amber-50/40 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    প্রেরক ইমেইল
                  </label>
                  <input
                    type="email"
                    value={fromEmail}
                    onChange={(e) => setFromEmail(e.target.value)}
                    placeholder="alerts@kenaxbd.com"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-extrabold text-slate-800">
                      Resend API Key (সরাসরি টেস্ট পাঠাতে)
                    </label>
                    {meta.resendApiKey?.configured && (
                      <span className="text-[11px] font-mono font-bold text-[#0F766E]">
                        সংরক্ষিত: ••••{meta.resendApiKey.last4}
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    autoComplete="off"
                    value={resendApiKey}
                    onChange={(e) => setResendApiKey(e.target.value)}
                    placeholder={meta.resendApiKey?.configured ? 'বদলাতে চাইলে নতুন Key দিন' : 're_...'}
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </>
            )}

            {ch === 'WhatsApp' && (
              <>
                <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3 text-xs text-slate-700 space-y-1">
                  <div className="font-extrabold text-slate-900">Meta WhatsApp Cloud API ধাপ:</div>
                  <ol className="list-decimal list-inside space-y-0.5 text-[11px]">
                    <li>developers.facebook.com → আপনার WhatsApp অ্যাপ → API Setup খুলুন।</li>
                    <li>Phone Number ID ও Permanent System User Access Token কপি করে নিচে দিন।</li>
                    <li>Meta-তে অনুমোদিত Template নাম (যেমন kenax_alert_notice বা hello_world) দিন।</li>
                  </ol>
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    Phone Number ID <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={phoneNumberId}
                    onChange={(e) => setPhoneNumberId(e.target.value)}
                    placeholder="যেমন: 109283746501928"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-extrabold text-slate-800">
                      Access Token {!meta.accessToken?.configured && <span className="text-rose-600">*</span>}
                    </label>
                    {meta.accessToken?.configured && (
                      <span className="text-[11px] font-mono font-bold text-[#0F766E]">
                        সংরক্ষিত: ••••{meta.accessToken.last4}
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    autoComplete="off"
                    value={waAccessToken}
                    onChange={(e) => setWaAccessToken(e.target.value)}
                    placeholder={meta.accessToken?.configured ? 'বদলাতে চাইলে নতুন Token দিন' : 'EAAG...'}
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      Template নাম
                    </label>
                    <input
                      type="text"
                      value={templateName}
                      onChange={(e) => setTemplateName(e.target.value)}
                      placeholder="kenax_alert_notice"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      ভাষা কোড
                    </label>
                    <input
                      type="text"
                      value={templateLanguage}
                      onChange={(e) => setTemplateLanguage(e.target.value)}
                      placeholder="en_US"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    মালিকের WhatsApp নম্বর (LIVE)
                  </label>
                  <input
                    type="text"
                    value={waRecipientPhone}
                    onChange={(e) => setWaRecipientPhone(e.target.value)}
                    placeholder="017XXXXXXXX বা 88017XXXXXXXX"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-amber-900 mb-1">
                    টেস্ট WhatsApp নম্বর (TEST মোডের জন্য)
                  </label>
                  <input
                    type="text"
                    value={waTestRecipientPhone}
                    onChange={(e) => setWaTestRecipientPhone(e.target.value)}
                    placeholder="শুধুমাত্র TEST অর্ডার অ্যালার্টের নম্বর"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-amber-200 bg-amber-50/40 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                {/* Sibling Cloudflare Worker OWNER ACTION snippet */}
                {whatsappSnippet && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-amber-950">
                        OWNER ACTION — Cloudflare Worker থেকে WhatsApp পাঠাতে:
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(whatsappSnippet).catch(() => {});
                          setCopiedSnippet(true);
                          setTimeout(() => setCopiedSnippet(false), 1600);
                        }}
                        className="px-2 py-1 rounded-lg bg-white border border-amber-300 text-[10px] font-bold text-amber-900 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedSnippet ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedSnippet ? 'কপি হয়েছে' : 'কপি'}</span>
                      </button>
                    </div>
                    <pre className="text-[10px] font-mono bg-white border border-amber-200 rounded-lg p-2 overflow-x-auto max-h-36 text-slate-800 whitespace-pre-wrap">
                      {whatsappSnippet}
                    </pre>
                  </div>
                )}
              </>
            )}

            {ch === 'Telegram' && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-extrabold text-slate-800">
                      Telegram Bot Token {!meta.botToken?.configured && <span className="text-rose-600">*</span>}
                    </label>
                    {meta.botToken?.configured && (
                      <span className="text-[11px] font-mono font-bold text-[#0F766E]">
                        সংরক্ষিত: ••••{meta.botToken.last4}
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    autoComplete="off"
                    value={tgBotToken}
                    onChange={(e) => setTgBotToken(e.target.value)}
                    placeholder="@BotFather থেকে পাওয়া টোকেন"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    মালিকের Chat ID (LIVE) <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={tgChatId}
                    onChange={(e) => setTgChatId(e.target.value)}
                    placeholder="যেমন: 123456789"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-amber-900 mb-1">
                    টেস্ট Telegram Chat ID (TEST মোডের জন্য)
                  </label>
                  <input
                    type="text"
                    value={tgTestChatId}
                    onChange={(e) => setTgTestChatId(e.target.value)}
                    placeholder="শুধুমাত্র TEST অ্যালার্টের Chat ID"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-amber-200 bg-amber-50/40 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </>
            )}

            {ch === 'SMS' && (
              <>
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    SMS প্রোভাইডার
                  </label>
                  <select
                    value={smsProvider}
                    onChange={(e) => setSmsProvider(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  >
                    <option value="bulksmsbd">BulkSMSBD</option>
                    <option value="greenweb">GreenWeb BD</option>
                    <option value="custom">কাস্টম SMS API</option>
                  </select>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-extrabold text-slate-800">
                      API Key {!meta.apiKey?.configured && <span className="text-rose-600">*</span>}
                    </label>
                    {meta.apiKey?.configured && (
                      <span className="text-[11px] font-mono font-bold text-[#0F766E]">
                        সংরক্ষিত: ••••{meta.apiKey.last4}
                      </span>
                    )}
                  </div>
                  <input
                    type="password"
                    autoComplete="off"
                    value={smsApiKey}
                    onChange={(e) => setSmsApiKey(e.target.value)}
                    placeholder="SMS গেটওয়ে API Key"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      Sender ID
                    </label>
                    <input
                      type="text"
                      value={smsSenderId}
                      onChange={(e) => setSmsSenderId(e.target.value)}
                      placeholder="যেমন: 8809617611061"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      মালিকের ফোন নম্বর (LIVE)
                    </label>
                    <input
                      type="text"
                      value={smsRecipientPhone}
                      onChange={(e) => setSmsRecipientPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-amber-900 mb-1">
                    টেস্ট SMS নম্বর (TEST মোডের জন্য)
                  </label>
                  <input
                    type="text"
                    value={smsTestRecipientPhone}
                    onChange={(e) => setSmsTestRecipientPhone(e.target.value)}
                    placeholder="শুধুমাত্র TEST অ্যালার্টের নম্বর"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-amber-200 bg-amber-50/40 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                {smsProvider === 'custom' && (
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      কাস্টম Endpoint URL
                    </label>
                    <input
                      type="url"
                      value={smsCustomEndpoint}
                      onChange={(e) => setSmsCustomEndpoint(e.target.value)}
                      placeholder="https://sms-provider.com/api/send"
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-900">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE0C8]">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold cursor-pointer"
            >
              বাতিল
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
            >
              {saving && <RefreshCw className="w-4 h-4 animate-spin" />}
              <span>সংরক্ষণ করুন</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// MAIN COMPONENT — ALERT CENTER (MULTI-CHANNEL)
// ============================================================================

export const AdminAlertCenter: React.FC<AdminAlertCenterProps> = ({
  settings: storeSettings,
  currentUserRole,
  currentStaff,
  onRecordAuditLog,
  onNavigateToIntegration,
}) => {
  const isStrictSuperAdmin = currentUserRole === 'super_admin' || currentStaff?.role === 'super_admin';

  // Store Profile defaults for owner test alerts
  const ownerDefaultEmail = String(
    (storeSettings as any)?.storeProfile?.email ||
      (storeSettings as any)?.email ||
      currentStaff?.email ||
      ''
  ).trim();
  const ownerDefaultPhone = String(
    (storeSettings as any)?.storeProfile?.whatsapp ||
      (storeSettings as any)?.storeProfile?.phone ||
      (storeSettings as any)?.whatsappNumber ||
      (storeSettings as any)?.phone ||
      ''
  ).trim();

  // Firebase Auth + Firestore state
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [authReady, setAuthReady] = useState(false);
  const [isConnectingGoogle, setIsConnectingGoogle] = useState(false);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [alertSettings, setAlertSettings] = useState<AlertSettingsDoc | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [savingMasterToggle, setSavingMasterToggle] = useState(false);
  const [savingInterval, setSavingInterval] = useState(false);

  const [rules, setRules] = useState<AlertRuleDoc[]>([]);
  const [rulesLoading, setRulesLoading] = useState(true);
  const [togglingRuleIds, setTogglingRuleIds] = useState<Record<string, boolean>>({});
  const [firingRuleId, setFiringRuleId] = useState<string | null>(null);

  // Multi-Channel state (Top Channels Row)
  const [channels, setChannels] = useState<AlertChannelPublicState[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [whatsappSnippet, setWhatsappSnippet] = useState('');
  const [testingChannel, setTestingChannel] = useState<AlertChannel | null>(null);
  const [togglingChannel, setTogglingChannel] = useState<AlertChannel | null>(null);
  const [configModalChannel, setConfigModalChannel] = useState<AlertChannel | null>(null);

  const { t } = useLanguage();

  // System Warnings state (Part 1 + Part 3 failures, synced across Express API + Firestore)
  const [warnings, setWarnings] = useState<AlertWarningEntry[]>([]);
  const [firestoreWarnings, setFirestoreWarnings] = useState<AlertWarningEntry[]>([]);
  const [busyWarningId, setBusyWarningId] = useState<string | null>(null);

  // Rule Add/Edit Modal state
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [ruleChannels, setRuleChannels] = useState<AlertChannel[]>(['Email']);
  const [ruleEventType, setRuleEventType] = useState<AlertEventType>('New Order');
  const [ruleFrequency, setRuleFrequency] = useState<AlertFrequency>('Instant');
  const [ruleIntervalMinutes, setRuleIntervalMinutes] = useState<number>(60);
  const [ruleDailyTime, setRuleDailyTime] = useState<string>('22:00');
  const [ruleEnabled, setRuleEnabled] = useState<boolean>(true);
  const [ruleFormError, setRuleFormError] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<AlertRuleDoc | null>(null);
  const [deletingRule, setDeletingRule] = useState(false);

  // Banner / Toast
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const bootstrapAttemptedRef = useRef(false);

  const showBanner = useCallback((ok: boolean, text: string) => {
    setBanner({ ok, text });
    if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), ok ? 4500 : 7000);
  }, []);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const actorLabel =
    firebaseUser?.email || currentStaff?.email || currentStaff?.name || 'Super Admin';

  // Load Channels + System Warnings from Single Canonical Source (with 6s timeout failsafe)
  const loadChannelsAndWarnings = useCallback(async () => {
    const withTimeout = <T,>(promise: Promise<T>, ms = 6000): Promise<T | null> =>
      Promise.race([
        promise.catch(() => null),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), ms)),
      ]);

    try {
      const [chRes, warnRes] = await Promise.all([
        withTimeout(resolveCanonicalAlertChannels()),
        withTimeout(fetchAlertWarnings()),
      ]);
      if (chRes?.ok && Array.isArray(chRes.channels)) {
        setChannels(chRes.channels);
        if (chRes.whatsappWorkerSnippet) setWhatsappSnippet(chRes.whatsappWorkerSnippet);
      }
      if (warnRes?.ok && Array.isArray(warnRes.warnings)) {
        setWarnings(warnRes.warnings);
      }
    } finally {
      setChannelsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isStrictSuperAdmin) return;
    loadChannelsAndWarnings();
    const failsafeTimer = window.setTimeout(() => {
      setChannelsLoading(false);
    }, 6500);
    const onSync = () => loadChannelsAndWarnings();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, onSync);
    window.addEventListener(GMAIL_CONNECTION_UPDATED_EVENT, onSync);
    return () => {
      window.clearTimeout(failsafeTimer);
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, onSync);
      window.removeEventListener(GMAIL_CONNECTION_UPDATED_EVENT, onSync);
    };
  }, [isStrictSuperAdmin, loadChannelsAndWarnings]);

  // Real-time Firestore subscriptions for settings/alertSettings and alertRules
  useEffect(() => {
    if (!isStrictSuperAdmin || !authReady) return;
    bootstrapAttemptedRef.current = false;

    if (!firebaseUser) {
      setAlertSettings((prev) => prev ?? DEFAULT_ALERT_SETTINGS);
      setSettingsLoading(false);
      setRulesLoading(false);
      setFirestoreError(
        'ফায়ারবেস সুপার অ্যাডমিন সেশন সক্রিয় নয় — রুল দেখতে ও সেভ করতে Google দিয়ে সাইন-ইন করুন।'
      );
      return;
    }

    setSettingsLoading(true);
    setRulesLoading(true);
    setFirestoreError(null);

    const firestoreTimeout = window.setTimeout(() => {
      setAlertSettings((prev) => prev ?? DEFAULT_ALERT_SETTINGS);
      setSettingsLoading(false);
      setRulesLoading(false);
    }, 6500);

    const settingsRef = doc(db, 'settings', 'alertSettings');
    const unsubSettings = onSnapshot(
      settingsRef,
      (snap) => {
        setFirestoreError(null);
        if (!snap.exists()) {
          setAlertSettings(DEFAULT_ALERT_SETTINGS);
          setSettingsLoading(false);
          if (!bootstrapAttemptedRef.current) {
            bootstrapAttemptedRef.current = true;
            setDoc(
              settingsRef,
              {
                ...DEFAULT_ALERT_SETTINGS,
                updatedAt: serverTimestamp(),
                updatedBy: actorLabel,
              },
              { merge: true }
            ).catch((err) => {
              logFirestoreError(err, OperationType.WRITE, 'settings/alertSettings');
              setFirestoreError(formatFirestoreErrBn(err));
            });
          }
          return;
        }
        const data = snap.data() || {};
        setAlertSettings({
          sendEmailAlerts: typeof data.sendEmailAlerts === 'boolean' ? data.sendEmailAlerts : true,
          sendWhatsAppAlerts: typeof data.sendWhatsAppAlerts === 'boolean' ? data.sendWhatsAppAlerts : false,
          sendTelegramAlerts: typeof data.sendTelegramAlerts === 'boolean' ? data.sendTelegramAlerts : false,
          sendSmsAlerts: typeof data.sendSmsAlerts === 'boolean' ? data.sendSmsAlerts : false,
          checkIntervalMinutes:
            typeof data.checkIntervalMinutes === 'number' &&
            MASTER_CHECK_INTERVAL_OPTIONS.some((o) => o.value === data.checkIntervalMinutes)
              ? data.checkIntervalMinutes
              : 15,
          updatedAt: data.updatedAt,
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
        });
        setSettingsLoading(false);
      },
      (err) => {
        logFirestoreError(err, OperationType.GET, 'settings/alertSettings');
        setFirestoreError(formatFirestoreErrBn(err));
        setAlertSettings((prev) => prev ?? DEFAULT_ALERT_SETTINGS);
        setSettingsLoading(false);
      }
    );

    const rulesCol = collection(db, 'alertRules');
    const unsubRules = onSnapshot(
      rulesCol,
      (snap) => {
        const list: AlertRuleDoc[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() || {};
          const rawEvent = String(d.eventType || 'New Order') as AlertEventType;
          const rawFreq = String(d.frequency || 'Instant') as AlertFrequency;
          const rawChannel = VALID_CHANNELS.has(d.channel) ? (d.channel as AlertChannel) : 'Email';
          const migratedChannels = getRuleChannels({
            channel: rawChannel,
            channels: Array.isArray(d.channels) ? d.channels : undefined,
          });
          list.push({
            id: docSnap.id,
            name: String(d.name || 'অ্যালার্ট রুল'),
            channel: migratedChannels[0],
            channels: migratedChannels,
            eventType: VALID_EVENT_TYPES.has(rawEvent) ? rawEvent : 'New Order',
            frequency:
              rawFreq === 'Instant' || rawFreq === 'Batch' || rawFreq === 'Daily'
                ? rawFreq
                : 'Instant',
            intervalMinutes:
              typeof d.intervalMinutes === 'number' ? d.intervalMinutes : undefined,
            dailyTime: typeof d.dailyTime === 'string' ? d.dailyTime : undefined,
            enabled: typeof d.enabled === 'boolean' ? d.enabled : false,
          });
        });
        list.sort((a, b) => a.name.localeCompare(b.name));
        setRules(list);
        setRulesLoading(false);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'alertRules');
        setFirestoreError(formatFirestoreErrBn(err));
        setRulesLoading(false);
      }
    );

    const warningsCol = collection(db, 'alertWarnings');
    const unsubWarnings = onSnapshot(
      warningsCol,
      (snap) => {
        const list: AlertWarningEntry[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() || {};
          if (!d.messageBn && !d.integrationName) return;
          list.push({
            id: String(d.id || docSnap.id),
            integrationId: String(d.integrationId || ''),
            integrationName: String(d.integrationName || 'ইন্টিগ্রেশন'),
            kind: (d.kind || 'communication') as AlertWarningEntry['kind'],
            messageBn: String(d.messageBn || ''),
            details: typeof d.details === 'string' ? d.details : undefined,
            createdAt:
              typeof d.createdAt === 'string'
                ? d.createdAt
                : typeof d.createdAt?.toDate === 'function'
                ? d.createdAt.toDate().toISOString()
                : new Date().toISOString(),
            resolved: Boolean(d.resolved),
            resolvedAt: typeof d.resolvedAt === 'string' ? d.resolvedAt : null,
            actor: typeof d.actor === 'string' ? d.actor : undefined,
          });
        });
        list.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        setFirestoreWarnings(list);
      },
      () => {
        // Non-blocking: Express /api/admin/alert-warnings remains primary when running
      }
    );

    return () => {
      window.clearTimeout(firestoreTimeout);
      unsubSettings();
      unsubRules();
      unsubWarnings();
    };
  }, [isStrictSuperAdmin, authReady, firebaseUser, actorLabel]);

  const channelMap = React.useMemo(() => {
    const map: Record<string, AlertChannelPublicState> = {};
    for (const c of channels) map[c.channel] = c;
    return map;
  }, [channels]);

  const isChannelConnected = useCallback(
    (ch: AlertChannel): boolean => {
      const state = channelMap[ch];
      return Boolean(state?.connected);
    },
    [channelMap]
  );

  // Google Sign-In helper for Firestore Super Admin access
  const handleGoogleSignIn = async () => {
    if (isConnectingGoogle) return;
    setIsConnectingGoogle(true);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
      setFirestoreError(null);
      showBanner(true, 'সুপার অ্যাডমিন সেশন সংযুক্ত হয়েছে।');
    } catch (err: any) {
      showBanner(false, err?.message || 'Google সাইন-ইন সম্পন্ন হয়নি।');
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  // Channel Actions
  const handleToggleChannel = async (chState: AlertChannelPublicState) => {
    if (togglingChannel) return;
    const nextEnabled = !chState.enabled;
    if (nextEnabled && !chState.connected) {
      showBanner(false, `${chState.nameBn} এখনো সংযুক্ত নয় — চালু করার আগে কনফিগার করুন।`);
      setConfigModalChannel(chState.channel);
      return;
    }
    setTogglingChannel(chState.channel);
    try {
      const res = await toggleAlertChannel(chState.channel, nextEnabled);
      if (res.ok && res.channels) {
        setChannels(res.channels);
        showBanner(true, `${chState.nameBn} ${nextEnabled ? 'চালু' : 'বন্ধ'} হয়েছে।`);
      } else {
        showBanner(false, res.error || 'চ্যানেল স্ট্যাটাস পরিবর্তন করা যায়নি।');
      }
    } catch (err: any) {
      showBanner(false, err?.message || 'চ্যানেল স্ট্যাটাস পরিবর্তন ব্যর্থ।');
    } finally {
      setTogglingChannel(null);
    }
  };

  const handleTestChannel = async (chState: AlertChannelPublicState) => {
    if (testingChannel) return;
    setTestingChannel(chState.channel);
    const recipient = IS_TEST_ENV
      ? chState.channel === 'Email'
        ? chState.publicConfig?.testRecipientEmail || ''
        : chState.channel === 'WhatsApp' || chState.channel === 'SMS'
        ? chState.publicConfig?.testRecipientPhone || ''
        : chState.publicConfig?.testChatId || ''
      : chState.channel === 'Email'
      ? chState.publicConfig?.recipientEmail || ownerDefaultEmail
      : chState.channel === 'WhatsApp' || chState.channel === 'SMS'
      ? chState.publicConfig?.recipientPhone || ownerDefaultPhone
      : chState.publicConfig?.chatId || '';

    try {
      const res = await testAlertChannel(chState.channel, recipient);
      if (res.channels) setChannels(res.channels);
      if (res.warnings) setWarnings(res.warnings);
      const ok = Boolean(res.ok && res.result?.ok);
      showBanner(
        ok,
        res.result?.messageBn ||
          res.error ||
          (ok ? `${chState.nameBn} টেস্ট পাঠানো হয়েছে।` : `${chState.nameBn} টেস্ট ব্যর্থ হয়েছে।`)
      );
    } catch (err: any) {
      showBanner(false, err?.message || `${chState.nameBn} টেস্ট পাঠানো যায়নি।`);
      await loadChannelsAndWarnings();
    } finally {
      setTestingChannel(null);
    }
  };

  // Master Alert Settings Actions (Existing Email master toggle & polling interval intact)
  const handleToggleMasterEmail = async () => {
    if (!alertSettings || savingMasterToggle) return;
    if (!firebaseUser) {
      showBanner(false, 'সংরক্ষণ করতে আগে Google দিয়ে সাইন-ইন করুন।');
      return;
    }
    const next = !alertSettings.sendEmailAlerts;
    setSavingMasterToggle(true);
    setAlertSettings((p) => (p ? { ...p, sendEmailAlerts: next } : p));
    try {
      await setDoc(
        doc(db, 'settings', 'alertSettings'),
        {
          sendEmailAlerts: next,
          checkIntervalMinutes: alertSettings.checkIntervalMinutes,
          updatedAt: serverTimestamp(),
          updatedBy: actorLabel,
        },
        { merge: true }
      );
      onRecordAuditLog?.(
        'Alert Master Toggle',
        'Settings',
        'alertSettings',
        `ইমেইল অ্যালার্ট মাস্টার সুইচ ${next ? 'চালু' : 'বন্ধ'} করা হয়েছে`
      );
      showBanner(true, `ইমেইল অ্যালার্ট ${next ? 'চালু' : 'বন্ধ'} হয়েছে।`);
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'settings/alertSettings');
      setAlertSettings((p) => (p ? { ...p, sendEmailAlerts: !next } : p));
      showBanner(false, formatFirestoreErrBn(err));
    } finally {
      setSavingMasterToggle(false);
    }
  };

  const handleIntervalChange = async (nextMins: number) => {
    if (!alertSettings || savingInterval) return;
    if (!firebaseUser) {
      showBanner(false, 'সংরক্ষণ করতে আগে Google দিয়ে সাইন-ইন করুন।');
      return;
    }
    const prevMins = alertSettings.checkIntervalMinutes;
    setSavingInterval(true);
    setAlertSettings((p) => (p ? { ...p, checkIntervalMinutes: nextMins } : p));
    try {
      await setDoc(
        doc(db, 'settings', 'alertSettings'),
        {
          sendEmailAlerts: alertSettings.sendEmailAlerts,
          checkIntervalMinutes: nextMins,
          updatedAt: serverTimestamp(),
          updatedBy: actorLabel,
        },
        { merge: true }
      );
      showBanner(true, 'চেক ইন্টারভাল সংরক্ষিত হয়েছে।');
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'settings/alertSettings');
      setAlertSettings((p) => (p ? { ...p, checkIntervalMinutes: prevMins } : p));
      showBanner(false, formatFirestoreErrBn(err));
    } finally {
      setSavingInterval(false);
    }
  };

  // Multi-Channel Rule Modal Helpers
  const openAddRuleModal = () => {
    setEditingRuleId(null);
    setRuleName('');
    setRuleChannels(['Email']);
    setRuleEventType('New Order');
    setRuleFrequency('Instant');
    setRuleIntervalMinutes(60);
    setRuleDailyTime('22:00');
    setRuleEnabled(true);
    setRuleFormError(null);
    setShowRuleModal(true);
  };

  const openEditRuleModal = (rule: AlertRuleDoc) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleChannels(getRuleChannels(rule));
    setRuleEventType(rule.eventType);
    setRuleFrequency(rule.frequency);
    setRuleIntervalMinutes(rule.intervalMinutes || 60);
    setRuleDailyTime(rule.dailyTime || '22:00');
    setRuleEnabled(rule.enabled);
    setRuleFormError(null);
    setShowRuleModal(true);
  };

  const toggleRuleChannelChip = (ch: AlertChannel) => {
    setRuleFormError(null);
    setRuleChannels((prev) => {
      if (prev.includes(ch)) {
        return prev.length > 1 ? prev.filter((c) => c !== ch) : prev;
      }
      return [...prev, ch];
    });
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRule) return;
    if (!firebaseUser) {
      setRuleFormError('সংরক্ষণ করতে আগে Google দিয়ে সাইন-ইন করুন।');
      return;
    }
    const trimmedName = ruleName.trim();
    if (!trimmedName) {
      setRuleFormError('রুলের নাম লিখুন।');
      return;
    }
    if (ruleChannels.length === 0) {
      setRuleFormError('কমপক্ষে একটি অ্যালার্ট চ্যানেল নির্বাচন করুন।');
      return;
    }

    // Strict Honesty Guard: cannot save an enabled rule pointing at an unconnected channel
    const unconnectedSelected = ruleChannels.filter((ch) => !isChannelConnected(ch));
    if (ruleEnabled && unconnectedSelected.length > 0) {
      setRuleFormError(
        `সংযোগবিহীন চ্যানেল (${unconnectedSelected.map(getChannelLabelBn).join(', ')}) চালু থাকা রুলে সেভ করা যাবে না — আগে চ্যানেলটি সংযুক্ত করুন বা রুলটি বন্ধ রাখুন।`
      );
      return;
    }

    setSavingRule(true);
    setRuleFormError(null);

    const payload: Record<string, any> = {
      name: trimmedName,
      channel: ruleChannels[0],
      channels: ruleChannels,
      eventType: ruleEventType,
      frequency: ruleFrequency,
      enabled: ruleEnabled,
    };

    if (ruleFrequency === 'Batch') {
      payload.intervalMinutes = ruleIntervalMinutes;
    } else if (ruleFrequency === 'Daily') {
      payload.dailyTime = ruleDailyTime;
    }

    try {
      if (editingRuleId) {
        const updatePayload: Record<string, any> = { ...payload };
        if (ruleFrequency !== 'Batch') updatePayload.intervalMinutes = deleteField();
        if (ruleFrequency !== 'Daily') updatePayload.dailyTime = deleteField();
        await updateDoc(doc(db, 'alertRules', editingRuleId), updatePayload);
        showBanner(true, `"${trimmedName}" রুল আপডেট হয়েছে।`);
      } else {
        await addDoc(collection(db, 'alertRules'), payload);
        showBanner(true, `"${trimmedName}" নতুন রুল যোগ হয়েছে।`);
      }

      try {
        await logActivityToDB({
          staffId: currentStaff?.id || 'super-admin',
          staffName: actorLabel,
          staffRole: 'super_admin',
          action: editingRuleId ? 'Alert Rule Updated' : 'Alert Rule Created',
          module: 'Settings',
          targetId: editingRuleId || trimmedName,
          entityType: 'setting',
          entityId: editingRuleId || trimmedName,
          source: 'admin',
          details: `${trimmedName} (${ruleChannels.join(', ')})`,
        });
      } catch {}

      setShowRuleModal(false);
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'alertRules');
      setRuleFormError(formatFirestoreErrBn(err));
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleEnabled = async (rule: AlertRuleDoc) => {
    if (togglingRuleIds[rule.id]) return;
    if (!firebaseUser) {
      showBanner(false, 'পরিবর্তন করতে আগে Google দিয়ে সাইন-ইন করুন।');
      return;
    }
    const nextEnabled = !rule.enabled;
    const ruleChs = getRuleChannels(rule);
    const unconnected = ruleChs.filter((ch) => !isChannelConnected(ch));
    if (nextEnabled && unconnected.length > 0) {
      showBanner(
        false,
        `"${rule.name}" চালু করা যাবে না — ${unconnected.map(getChannelLabelBn).join(', ')} এখনো সংযুক্ত নয়।`
      );
      return;
    }

    setTogglingRuleIds((p) => ({ ...p, [rule.id]: true }));
    try {
      await updateDoc(doc(db, 'alertRules', rule.id), { enabled: nextEnabled });
      showBanner(true, `"${rule.name}" ${nextEnabled ? 'চালু' : 'বন্ধ'} হয়েছে।`);
    } catch (err) {
      logFirestoreError(err, OperationType.UPDATE, `alertRules/${rule.id}`);
      showBanner(false, formatFirestoreErrBn(err));
    } finally {
      setTogglingRuleIds((p) => {
        const copy = { ...p };
        delete copy[rule.id];
        return copy;
      });
    }
  };

  const handleFireRuleTest = async (rule: AlertRuleDoc) => {
    if (firingRuleId) return;
    setFiringRuleId(rule.id);
    const ruleChs = getRuleChannels(rule);
    try {
      const res = await dispatchAlertRule({
        ruleName: rule.name,
        eventType: rule.eventType,
        channels: ruleChs,
        recipients: {
          Email: channelMap.Email?.publicConfig?.recipientEmail || ownerDefaultEmail,
          WhatsApp: channelMap.WhatsApp?.publicConfig?.recipientPhone || ownerDefaultPhone,
          Telegram: channelMap.Telegram?.publicConfig?.chatId || '',
          SMS: channelMap.SMS?.publicConfig?.recipientPhone || ownerDefaultPhone,
        },
      });
      if (res.warnings) setWarnings(res.warnings);
      const summary = res.deliveries
        .map((d) => `${getChannelLabelBn(d.channel)}: ${d.ok ? 'সফল' : 'ব্যর্থ'}`)
        .join(' · ');
      showBanner(res.ok, `"${rule.name}" টেস্ট — ${summary}`);
    } catch (err: any) {
      showBanner(false, err?.message || 'রুল টেস্ট ব্যর্থ হয়েছে।');
      await loadChannelsAndWarnings();
    } finally {
      setFiringRuleId(null);
    }
  };

  const handleConfirmDeleteRule = async () => {
    if (!deleteTarget || deletingRule) return;
    setDeletingRule(true);
    try {
      await deleteDoc(doc(db, 'alertRules', deleteTarget.id));
      showBanner(true, `"${deleteTarget.name}" রুল মুছে ফেলা হয়েছে।`);
      setDeleteTarget(null);
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, `alertRules/${deleteTarget.id}`);
      showBanner(false, formatFirestoreErrBn(err));
    } finally {
      setDeletingRule(false);
    }
  };

  // System Warnings Actions (Express API + Firestore fallback)
  const handleResolveWarning = async (id: string) => {
    if (busyWarningId) return;
    setBusyWarningId(id);
    const now = new Date().toISOString();
    try {
      const res = await resolveAlertWarning(id).catch(() => null);
      if (res?.ok && Array.isArray(res.warnings)) {
        setWarnings(res.warnings);
      } else {
        setWarnings((prev) =>
          prev.map((w) => (w.id === id ? { ...w, resolved: true, resolvedAt: now } : w))
        );
      }
      if (firebaseUser) {
        await setDoc(
          doc(db, 'alertWarnings', id),
          { resolved: true, resolvedAt: now },
          { merge: true }
        ).catch(() => {});
      }
    } finally {
      setBusyWarningId(null);
    }
  };

  const handleDeleteWarning = async (id: string) => {
    if (busyWarningId) return;
    setBusyWarningId(id);
    try {
      const res = await deleteAlertWarning(id).catch(() => null);
      if (res?.ok && Array.isArray(res.warnings)) {
        setWarnings(res.warnings);
      } else {
        setWarnings((prev) => prev.filter((w) => w.id !== id));
      }
      if (firebaseUser) {
        await deleteDoc(doc(db, 'alertWarnings', id)).catch(() => {});
      }
    } finally {
      setBusyWarningId(null);
    }
  };

  const mergedWarnings = React.useMemo(() => {
    const byId = new Map<string, AlertWarningEntry>();
    for (const w of firestoreWarnings) {
      if (w?.id) byId.set(w.id, w);
    }
    for (const w of warnings) {
      if (w?.id) byId.set(w.id, w);
    }
    return Array.from(byId.values()).sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
    );
  }, [warnings, firestoreWarnings]);

  interface AlertHealthIssue {
    id: string;
    severity: 'error' | 'warning';
    channel?: AlertChannel;
    titleBn: string;
    titleEn: string;
    detailBn: string;
    detailEn: string;
    actionType: 'configure_channel' | 'enable_channel' | 'enable_master' | 'go_integrations';
  }

  const healthIssues = React.useMemo<AlertHealthIssue[]>(() => {
    if (channelsLoading || rulesLoading || settingsLoading) return [];
    const issues: AlertHealthIssue[] = [];
    const channelsWithRuleIssue = new Set<AlertChannel>();

    const enabledRules = rules.filter((r) => r.enabled);
    for (const rule of enabledRules) {
      const ruleChs = getRuleChannels(rule);
      for (const ch of ruleChs) {
        const chState = channelMap[ch];
        const chLabelBn = getChannelLabelBn(ch);

        if (!chState || !chState.connected || chState.status === 'not_connected') {
          channelsWithRuleIssue.add(ch);
          issues.push({
            id: `rule-${rule.id}-${ch}-unconnected`,
            severity: 'error',
            channel: ch,
            titleBn: `সক্রিয় রুল "${rule.name}" — ${chLabelBn} সংযুক্ত নয়`,
            titleEn: `Active rule "${rule.name}" — ${ch} is not connected`,
            detailBn: `${chLabelBn} চ্যানেল কনফিগার না থাকায় এই রুলটি অ্যালার্ট পাঠাতে পারবে না।`,
            detailEn: `${ch} is not configured, so this enabled rule cannot deliver alerts.`,
            actionType: 'configure_channel',
          });
        } else if (chState.status === 'error' || chState.lastTestOk === false) {
          channelsWithRuleIssue.add(ch);
          issues.push({
            id: `rule-${rule.id}-${ch}-error`,
            severity: 'error',
            channel: ch,
            titleBn: `সক্রিয় রুল "${rule.name}" — ${chLabelBn} চ্যানেলে ত্রুটি`,
            titleEn: `Active rule "${rule.name}" — ${ch} channel error`,
            detailBn:
              chState.lastTestMessageBn ||
              `${chLabelBn} চ্যানেলের শেষ টেস্ট ব্যর্থ হয়েছে — সেটিংস যাচাই করুন।`,
            detailEn: chState.lastTestMessageBn || `${ch} last test failed — verify credentials.`,
            actionType: 'configure_channel',
          });
        } else if (chState.status === 'partial') {
          channelsWithRuleIssue.add(ch);
          issues.push({
            id: `rule-${rule.id}-${ch}-partial`,
            severity: 'warning',
            channel: ch,
            titleBn: `সক্রিয় রুল "${rule.name}" — ${chLabelBn} আংশিক সেটআপ`,
            titleEn: `Active rule "${rule.name}" — ${ch} setup incomplete`,
            detailBn:
              chState.lastTestMessageBn ||
              `${chLabelBn} চ্যানেলের প্রয়োজনীয় তথ্য সম্পূর্ণ নয়।`,
            detailEn: chState.lastTestMessageBn || `${ch} setup is incomplete.`,
            actionType: 'configure_channel',
          });
        } else if (chState.status === 'unverified') {
          channelsWithRuleIssue.add(ch);
          issues.push({
            id: `rule-${rule.id}-${ch}-unverified`,
            severity: 'warning',
            channel: ch,
            titleBn: `সক্রিয় রুল "${rule.name}" — ${chLabelBn} যাচাই হয়নি`,
            titleEn: `Active rule "${rule.name}" — ${ch} is unverified`,
            detailBn: `${chLabelBn} এখনো লাইভ টেস্ট দ্বারা যাচাই হয়নি — একটি টেস্ট পাঠিয়ে নিশ্চিত করুন।`,
            detailEn: `${ch} has not passed a live test yet — send a test message to verify.`,
            actionType: 'configure_channel',
          });
        } else if (!chState.enabled) {
          channelsWithRuleIssue.add(ch);
          issues.push({
            id: `rule-${rule.id}-${ch}-disabled`,
            severity: 'warning',
            channel: ch,
            titleBn: `সক্রিয় রুল "${rule.name}" — ${chLabelBn} চ্যানেল বন্ধ আছে`,
            titleEn: `Active rule "${rule.name}" — ${ch} channel is disabled`,
            detailBn: `চ্যানেলটি সংযুক্ত থাকলেও টগল সুইচ বন্ধ রয়েছে, তাই অ্যালার্ট যাবে না।`,
            detailEn: `${ch} is connected but toggled OFF, so notifications are paused.`,
            actionType: 'enable_channel',
          });
        }

        if (ch === 'Email' && alertSettings && alertSettings.sendEmailAlerts === false) {
          issues.push({
            id: `rule-${rule.id}-email-master-off`,
            severity: 'warning',
            channel: 'Email',
            titleBn: `সক্রিয় রুল "${rule.name}" — মাস্টার ইমেইল সুইচ বন্ধ`,
            titleEn: `Active rule "${rule.name}" — Email Master Switch is OFF`,
            detailBn: `ইমেইল রুল চালু থাকলেও মাস্টার অ্যালার্ট সুইচ বন্ধ থাকায় কোনো ইমেইল যাবে না।`,
            detailEn: `The Email rule is enabled, but the Master Alert Switch is turned OFF.`,
            actionType: 'enable_master',
          });
        }
      }
    }

    for (const chState of channels) {
      if (channelsWithRuleIssue.has(chState.channel)) continue;
      const chLabelBn = getChannelLabelBn(chState.channel);
      if (chState.status === 'error' || (chState.connected && chState.lastTestOk === false)) {
        issues.push({
          id: `channel-${chState.channel}-error`,
          severity: 'error',
          channel: chState.channel,
          titleBn: `${chLabelBn} চ্যানেলে ত্রুটি রয়েছে`,
          titleEn: `${chState.channel} channel has an error`,
          detailBn:
            chState.lastTestMessageBn || `${chLabelBn} কানেকশন টেস্ট ব্যর্থ হয়েছে।`,
          detailEn: chState.lastTestMessageBn || `${chState.channel} connection test failed.`,
          actionType: 'configure_channel',
        });
      } else if (chState.status === 'partial') {
        issues.push({
          id: `channel-${chState.channel}-partial`,
          severity: 'warning',
          channel: chState.channel,
          titleBn: `${chLabelBn} চ্যানেল আংশিক সেটআপ`,
          titleEn: `${chState.channel} setup incomplete`,
          detailBn:
            chState.lastTestMessageBn || `${chLabelBn} কনফিগারেশন সম্পন্ন করা বাকি।`,
          detailEn: chState.lastTestMessageBn || `${chState.channel} setup is incomplete.`,
          actionType: 'configure_channel',
        });
      } else if (chState.status === 'unverified') {
        issues.push({
          id: `channel-${chState.channel}-unverified`,
          severity: 'warning',
          channel: chState.channel,
          titleBn: `${chLabelBn} চ্যানেল যাচাই হয়নি`,
          titleEn: `${chState.channel} channel is unverified`,
          detailBn: `${chLabelBn} কনফিগার করা আছে, কিন্তু এখনো টেস্ট করে যাচাই করা হয়নি।`,
          detailEn: `${chState.channel} is configured but has not been verified with a test.`,
          actionType: 'configure_channel',
        });
      }
    }

    return issues;
  }, [
    channelsLoading,
    rulesLoading,
    settingsLoading,
    rules,
    channelMap,
    channels,
    alertSettings,
  ]);

  if (!isStrictSuperAdmin) {
    return (
      <div className="rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] p-6 text-center text-sm font-bold text-slate-700">
        এই পেজটি শুধুমাত্র সুপার অ্যাডমিনের জন্য।
      </div>
    );
  }

  const activeConfigChannelState = configModalChannel
    ? channels.find((c) => c.channel === configModalChannel) || null
    : null;
  const activeChannelCount = channels.filter((c) => c.connected && c.enabled).length;
  const hasZeroActiveChannels = !channelsLoading && activeChannelCount === 0;
  const unresolvedWarningsCount = mergedWarnings.filter((w) => !w.resolved).length;
  const totalAttentionCount = unresolvedWarningsCount + healthIssues.length;

  return (
    <div className="w-full max-w-6xl mx-auto pb-12">
      <div className="rounded-2xl sm:rounded-3xl bg-[#FFF9EC] border border-[#EAE0C8] p-4 sm:p-6 space-y-6 shadow-xs">
        {/* Top Bar (NO SUBTITLES) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Bell className="w-5 h-5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 truncate">
              অ্যালার্ট সেন্টার
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openAddRuleModal}
              className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>নতুন রুল যোগ করুন</span>
            </button>
            <button
              type="button"
              onClick={loadChannelsAndWarnings}
              className="min-h-[40px] px-3 rounded-xl bg-white border border-[#EAE0C8] hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${channelsLoading ? 'animate-spin' : ''}`} />
              <span>রিফ্রেশ</span>
            </button>
          </div>
        </div>

        {/* Feedback Banner */}
        {banner && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
              banner.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs font-bold underline cursor-pointer shrink-0"
            >
              বন্ধ
            </button>
          </div>
        )}

        {/* Firestore Auth Notice (only when needed) */}
        {firestoreError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2 text-xs font-semibold text-rose-900">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{firestoreError}</span>
            </div>
            {!firebaseUser && (
              <button
                type="button"
                disabled={isConnectingGoogle}
                onClick={handleGoogleSignIn}
                className="min-h-[36px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{isConnectingGoogle ? 'সাইন-ইন হচ্ছে...' : 'Google সাইন-ইন'}</span>
              </button>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* 1. TOP CHANNELS ROW (Email, WhatsApp, Telegram, SMS)              */}
        {/* ================================================================= */}
        <section className="space-y-3" data-testid="alert-channels-row">
          <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
            অ্যালার্ট চ্যানেলসমূহ
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {(channels.length > 0
              ? channels
              : ALL_CHANNELS.map((ch) => ({
                  channel: ch,
                  nameBn: getChannelLabelBn(ch),
                  providerLabelBn: 'কনফিগার বাকি',
                  connected: false,
                  enabled: false,
                  status: 'not_connected' as any,
                  publicConfig: {},
                  secretMeta: {},
                  lastTestedAt: null,
                  lastTestOk: null,
                  lastTestMessageBn: null,
                }))
            ).map((chState) => {
              const Icon = getChannelIcon(chState.channel);
              const statusBadge =
                chState.status === 'error'
                  ? { label: 'সমস্যা আছে', cls: 'bg-rose-50 text-rose-800 border-rose-200' }
                  : chState.status === 'partial' || chState.status === 'unverified'
                  ? { label: getChannelStatusLabelBn(chState.status), cls: 'bg-amber-50 text-amber-900 border-amber-200' }
                  : chState.connected
                  ? { label: 'সংযুক্ত', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
                  : { label: 'সংযোগ বাকি', cls: 'bg-amber-50 text-amber-900 border-amber-200' };

              return (
                <div
                  key={chState.channel}
                  data-testid={`alert-channel-card-${chState.channel.toLowerCase()}`}
                  className="rounded-2xl bg-white border border-[#EAE0C8] p-4 shadow-2xs flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                            chState.connected
                              ? 'bg-teal-50 text-[#0F766E] border border-teal-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="text-sm font-extrabold text-slate-900 truncate">
                            {chState.nameBn}
                          </h3>
                          <div className="text-[11px] font-medium text-slate-500 truncate">
                            {chState.providerLabelBn}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={chState.enabled}
                        aria-label={`${chState.nameBn} চালু/বন্ধ`}
                        disabled={togglingChannel === chState.channel}
                        onClick={() => handleToggleChannel(chState)}
                        className={`relative inline-flex h-5 w-10 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          chState.enabled && chState.connected ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                            chState.enabled && chState.connected ? 'translate-x-5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${statusBadge.cls}`}
                      >
                        {statusBadge.label}
                      </span>
                      {chState.lastTestedAt && (
                        <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                          {formatBnTime(chState.lastTestedAt)}
                        </span>
                      )}
                    </div>

                    {chState.lastTestMessageBn && (
                      <p
                        className={`text-[11px] leading-snug line-clamp-2 ${
                          chState.lastTestOk === false ? 'text-rose-700 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        {chState.lastTestMessageBn}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setConfigModalChannel(chState.channel)}
                      className="flex-1 min-h-[34px] px-2.5 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] hover:border-[#0F766E] text-slate-800 text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Settings2 className="w-3.5 h-3.5 text-[#0F766E]" />
                      <span>{chState.connected ? 'কনফিগার' : 'যোগ করুন'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={testingChannel === chState.channel}
                      onClick={() => handleTestChannel(chState)}
                      className="flex-1 min-h-[34px] px-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      {testingChannel === chState.channel ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>টেস্ট পাঠান</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ================================================================= */}
        {/* 2. MASTER TOGGLE & CHECK SCHEDULE (Preserves settings/alertSettings) */}
        {/* ================================================================= */}
        <section className="rounded-2xl bg-white border border-[#EAE0C8] p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(alertSettings?.sendEmailAlerts)}
                aria-label="ইমেইল অ্যালার্ট মাস্টার সুইচ"
                disabled={settingsLoading || savingMasterToggle}
                onClick={handleToggleMasterEmail}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                  alertSettings?.sendEmailAlerts ? 'bg-[#0F766E]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                    alertSettings?.sendEmailAlerts ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  মাস্টার অ্যালার্ট সুইচ (
                  {hasZeroActiveChannels
                    ? 'কোনো চ্যানেল সক্রিয় নয়'
                    : alertSettings?.sendEmailAlerts
                    ? 'চালু আছে'
                    : 'বন্ধ আছে'}
                  )
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="alert-check-interval"
                className="text-xs font-extrabold text-slate-700 inline-flex items-center gap-1.5"
              >
                <Clock className="w-4 h-4 text-[#0F766E]" />
                <span>চেক ইন্টারভাল:</span>
              </label>
              <select
                id="alert-check-interval"
                disabled={settingsLoading || savingInterval}
                value={alertSettings?.checkIntervalMinutes || 15}
                onChange={(e) => handleIntervalChange(Number(e.target.value))}
                className="min-h-[38px] px-3 py-1.5 text-xs sm:text-sm font-bold rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] text-slate-900 focus:outline-none focus:border-[#0F766E] cursor-pointer"
              >
                {MASTER_CHECK_INTERVAL_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {hasZeroActiveChannels && (
            <div
              data-testid="alert-no-active-channel-warning"
              className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-amber-950"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  সতর্কতা: কোনো চ্যানেল সক্রিয় নয় — উপরে কমপক্ষে একটি চ্যানেল সংযুক্ত ও চালু না করা পর্যন্ত অ্যালার্ট পাঠানো হবে না।
                </span>
              </div>
            </div>
          )}
        </section>

        {/* ================================================================= */}
        {/* 3. MULTI-CHANNEL ALERT RULES LIST                                 */}
        {/* ================================================================= */}
        <section className="space-y-3" data-testid="alert-rules-section">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
              অ্যালার্ট রুলসমূহ
            </h2>
            <span className="px-2.5 py-1 rounded-lg bg-white border border-[#EAE0C8] text-xs font-bold text-slate-700 tabular-nums">
              {toBn(rules.length)}টি রুল
            </span>
          </div>

          {rulesLoading ? (
            <div className="rounded-2xl bg-white border border-[#EAE0C8] p-6 text-center text-xs font-semibold text-slate-500">
              অ্যালার্ট রুল লোড হচ্ছে...
            </div>
          ) : rules.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#EAE0C8] p-6 text-center space-y-3">
              <p className="text-xs sm:text-sm font-semibold text-slate-600">
                এখনো কোনো অ্যালার্ট রুল তৈরি করা হয়নি।
              </p>
              <button
                type="button"
                onClick={openAddRuleModal}
                className="min-h-[38px] px-4 rounded-xl bg-[#0F766E] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>প্রথম রুল যোগ করুন</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {rules.map((rule) => {
                const ruleChs = getRuleChannels(rule);
                const ruleChannelGaps = ruleChs.filter((c) => {
                  const st = channelMap[c];
                  if (!st || !st.connected || st.status !== 'connected' || !st.enabled) return true;
                  if (c === 'Email' && alertSettings && alertSettings.sendEmailAlerts === false) return true;
                  return false;
                });
                const hasRuleGap = ruleChannelGaps.length > 0;
                return (
                  <div
                    key={rule.id}
                    className="rounded-2xl bg-white border border-[#EAE0C8] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900">{rule.name}</span>
                        <span className="px-2 py-0.5 rounded-md bg-[#FFF9EC] border border-[#EAE0C8] text-[11px] font-bold text-slate-800">
                          {getEventLabelBn(rule.eventType)}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-bold">
                          {formatRuleScheduleBn(rule)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {ruleChs.map((ch) => {
                          const st = channelMap[ch];
                          const conn = Boolean(st?.connected);
                          const masterOff =
                            ch === 'Email' && Boolean(alertSettings && alertSettings.sendEmailAlerts === false);
                          const healthy =
                            conn && st?.enabled && st?.status === 'connected' && !masterOff;
                          const suffix = !conn
                            ? ` (${t('সংযোগ বাকি', 'Not Connected')})`
                            : st?.status === 'error' || st?.lastTestOk === false
                            ? ` (${t('সমস্যা আছে', 'Error')})`
                            : st?.status === 'partial'
                            ? ` (${t('আংশিক সেটআপ', 'Partial')})`
                            : st?.status === 'unverified'
                            ? ` (${t('যাচাই হয়নি', 'Unverified')})`
                            : !st?.enabled
                            ? ` (${t('বন্ধ আছে', 'Disabled')})`
                            : masterOff
                            ? ` (${t('মাস্টার সুইচ বন্ধ', 'Master Off')})`
                            : '';
                          return (
                            <span
                              key={ch}
                              className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                                healthy
                                  ? 'bg-teal-50 text-[#0F766E] border-teal-200'
                                  : st?.status === 'error' || st?.lastTestOk === false
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : 'bg-amber-50 text-amber-900 border-amber-300'
                              }`}
                            >
                              {getChannelLabelBn(ch)}
                              {suffix}
                            </span>
                          );
                        })}
                        {hasRuleGap && (
                          <span className="text-[11px] font-semibold text-amber-800">
                            — {t('চ্যানেল সম্পূর্ণ সক্রিয় না হওয়া পর্যন্ত নির্ভরযোগ্য অ্যালার্ট যাবে না', 'Alerts will not deliver reliably until all channels are connected & enabled')}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        aria-label={`${rule.name} চালু/বন্ধ`}
                        disabled={Boolean(togglingRuleIds[rule.id])}
                        onClick={() => handleToggleRuleEnabled(rule)}
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                          rule.enabled ? 'bg-[#0F766E]' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                            rule.enabled ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        disabled={firingRuleId === rule.id}
                        onClick={() => handleFireRuleTest(rule)}
                        className="min-h-[34px] px-2.5 rounded-xl border border-[#EAE0C8] bg-[#FFF9EC] hover:border-[#0F766E] text-[#0F766E] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        {firingRuleId === rule.id ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Zap className="w-3.5 h-3.5" />
                        )}
                        <span>টেস্ট</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditRuleModal(rule)}
                        aria-label={`${rule.name} সম্পাদনা`}
                        className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 inline-flex items-center cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget(rule)}
                        aria-label={`${rule.name} মুছুন`}
                        className="min-h-[34px] px-2.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 inline-flex items-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ================================================================= */}
        {/* 4. SYSTEM WARNINGS & HEALTH CARD (Rule + Channel Parity)          */}
        {/* ================================================================= */}
        <section className="space-y-3 pt-2 border-t border-[#EAE0C8]" data-testid="system-warnings-section">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#F2A007]" />
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                {t('সিস্টেম সতর্কতা ও চ্যানেল স্বাস্থ্য', 'System Warnings & Channel Health')}
              </h2>
              {totalAttentionCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200 text-xs font-extrabold tabular-nums">
                  {toBn(totalAttentionCount)}{t('টি মনোযোগ প্রয়োজন', ' attention needed')}
                </span>
              )}
            </div>
            {onNavigateToIntegration && (
              <button
                type="button"
                onClick={onNavigateToIntegration}
                className="text-xs font-bold text-[#0F766E] hover:underline cursor-pointer"
              >
                {t('ইন্টিগ্রেশন ট্যাবে যান →', 'Go to Integrations →')}
              </button>
            )}
          </div>

          {channelsLoading || rulesLoading || settingsLoading ? (
            <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 text-xs font-semibold text-slate-600 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#0F766E] shrink-0" />
              <span>{t('চ্যানেল ও রুল স্বাস্থ্য যাচাই করা হচ্ছে...', 'Checking channel and rule health...')}</span>
            </div>
          ) : firestoreError ? (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs font-semibold text-amber-900 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {t(
                  'ফায়ারবেস রুল অ্যাক্সেস না থাকায় সিস্টেম স্বাস্থ্য সম্পূর্ণ যাচাই করা যায়নি।',
                  'Cannot fully verify system health without Firestore rule access.'
                )}
              </span>
            </div>
          ) : healthIssues.length === 0 && mergedWarnings.length === 0 ? (
            <div className="rounded-2xl bg-white border border-[#EAE0C8] p-4 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{t('কোনো ইন্টিগ্রেশন বা চ্যানেল ত্রুটি নেই।', 'No integration or channel errors.')}</span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {healthIssues.map((issue) => (
                <div
                  key={issue.id}
                  data-testid={`alert-health-issue-${issue.id}`}
                  className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    issue.severity === 'error'
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-amber-50/80 border-amber-200'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold border ${
                          issue.severity === 'error'
                            ? 'bg-rose-100 text-rose-800 border-rose-200'
                            : 'bg-amber-100 text-amber-900 border-amber-300'
                        }`}
                      >
                        {issue.severity === 'error' ? t('ত্রুটি', 'Error') : t('সতর্কতা', 'Warning')}
                      </span>
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                        {t(issue.titleBn, issue.titleEn)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 font-medium break-words">
                      {t(issue.detailBn, issue.detailEn)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {issue.actionType === 'enable_master' && (
                      <button
                        type="button"
                        disabled={savingMasterToggle}
                        onClick={handleToggleMasterEmail}
                        className="min-h-[34px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                      >
                        {t('মাস্টার সুইচ চালু করুন', 'Enable Master Switch')}
                      </button>
                    )}
                    {issue.actionType === 'enable_channel' && issue.channel && channelMap[issue.channel] && (
                      <button
                        type="button"
                        disabled={togglingChannel === issue.channel}
                        onClick={() => handleToggleChannel(channelMap[issue.channel])}
                        className="min-h-[34px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                      >
                        {t('চ্যানেল চালু করুন', 'Enable Channel')}
                      </button>
                    )}
                    {issue.actionType === 'configure_channel' && issue.channel && (
                      <button
                        type="button"
                        onClick={() => setConfigModalChannel(issue.channel!)}
                        className="min-h-[34px] px-3 rounded-xl bg-white border border-[#EAE0C8] hover:border-[#0F766E] text-[#0F766E] text-xs font-bold cursor-pointer"
                      >
                        {t('চ্যানেল সেটআপ', 'Setup Channel')}
                      </button>
                    )}
                    {onNavigateToIntegration && (
                      <button
                        type="button"
                        onClick={onNavigateToIntegration}
                        className="min-h-[34px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                      >
                        {t('ইন্টিগ্রেশন', 'Integrations')}
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {mergedWarnings.map((w) => (
                <div
                  key={w.id}
                  className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    w.resolved
                      ? 'bg-white/70 border-slate-200 opacity-75'
                      : 'bg-white border-rose-200 shadow-2xs'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                        {w.integrationName}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          w.resolved
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-rose-50 text-rose-800 border border-rose-200'
                        }`}
                      >
                        {w.resolved ? 'সমাধানকৃত' : 'ত্রুটি'}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                        {formatBnTime(w.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 font-medium break-words">{w.messageBn}</p>
                    {w.details && (
                      <p className="text-[11px] text-slate-500 break-words">{w.details}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!w.resolved && (
                      <button
                        type="button"
                        disabled={busyWarningId === w.id}
                        onClick={() => handleResolveWarning(w.id)}
                        className="min-h-[34px] px-3 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold cursor-pointer"
                      >
                        সমাধান
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyWarningId === w.id}
                      onClick={() => handleDeleteWarning(w.id)}
                      aria-label="সতর্কতা মুছুন"
                      className="min-h-[34px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Channel Setup Modal */}
      {activeConfigChannelState && (
        <ChannelConfigModal
          channelState={activeConfigChannelState}
          defaultEmail={ownerDefaultEmail}
          defaultPhone={ownerDefaultPhone}
          whatsappSnippet={whatsappSnippet}
          onClose={() => setConfigModalChannel(null)}
          onSaved={(nextChannels) => {
            setChannels(nextChannels);
            showBanner(true, `${activeConfigChannelState.nameBn} কনফিগারেশন সংরক্ষিত হয়েছে।`);
          }}
        />
      )}

      {/* Add / Edit Multi-Channel Rule Modal */}
      {showRuleModal && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={savingRule ? undefined : () => setShowRuleModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
          >
            <div className="sticky top-0 z-10 px-4 sm:px-5 pt-4 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
              <h3 className="text-base font-extrabold text-slate-900">
                {editingRuleId ? 'অ্যালার্ট রুল সম্পাদনা' : 'নতুন অ্যালার্ট রুল'}
              </h3>
              <button
                type="button"
                disabled={savingRule}
                onClick={() => setShowRuleModal(false)}
                aria-label="বন্ধ করুন"
                className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="p-4 sm:p-5 space-y-4">
              <div className="rounded-xl bg-white border border-[#EAE0C8] p-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    রুলের নাম <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={ruleName}
                    onChange={(e) => setRuleName(e.target.value)}
                    placeholder="যেমন: নতুন অর্ডার অ্যালার্ট"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
                    কোন চ্যানেলে পাঠাবে (একাধিক নির্বাচন করা যাবে)
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {ALL_CHANNELS.map((ch) => {
                      const selected = ruleChannels.includes(ch);
                      const conn = isChannelConnected(ch);
                      const Icon = getChannelIcon(ch);
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => toggleRuleChannelChip(ch)}
                          className={`min-h-[42px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                            selected
                              ? conn
                                ? 'bg-teal-50 border-[#0F766E] text-[#0F766E]'
                                : 'bg-amber-50 border-amber-400 text-amber-950'
                              : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span className="text-xs font-extrabold truncate">
                              {getChannelLabelBn(ch)}
                            </span>
                          </div>
                          <span className="text-[10px] font-bold shrink-0">
                            {conn ? (selected ? '✓' : 'সংযুক্ত') : 'বাকি'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    ইভেন্ট ধরন
                  </label>
                  <select
                    value={ruleEventType}
                    onChange={(e) => setRuleEventType(e.target.value as AlertEventType)}
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  >
                    {EVENT_TYPE_OPTIONS.map((ev) => (
                      <option key={ev.value} value={ev.value}>
                        {ev.labelBn}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    সময়সূচি
                  </label>
                  <select
                    value={ruleFrequency}
                    onChange={(e) => setRuleFrequency(e.target.value as AlertFrequency)}
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  >
                    {FREQUENCY_OPTIONS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.labelBn}
                      </option>
                    ))}
                  </select>
                </div>

                {ruleFrequency === 'Batch' && (
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      কত সময় পর পর
                    </label>
                    <select
                      value={ruleIntervalMinutes}
                      onChange={(e) => setRuleIntervalMinutes(Number(e.target.value))}
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    >
                      {RULE_BATCH_INTERVAL_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {ruleFrequency === 'Daily' && (
                  <div>
                    <label className="block text-xs font-extrabold text-slate-800 mb-1">
                      দৈনিক সময় (২৪-ঘণ্টা ফরম্যাট)
                    </label>
                    <input
                      type="time"
                      value={ruleDailyTime}
                      onChange={(e) => setRuleDailyTime(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                )}

                <label className="flex items-center justify-between gap-3 pt-1 cursor-pointer">
                  <span className="text-xs font-extrabold text-slate-800">রুলটি চালু রাখুন</span>
                  <input
                    type="checkbox"
                    checked={ruleEnabled}
                    onChange={(e) => {
                      setRuleEnabled(e.target.checked);
                      setRuleFormError(null);
                    }}
                    className="w-4 h-4 accent-[#0F766E] rounded cursor-pointer"
                  />
                </label>
              </div>

              {ruleFormError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-semibold text-rose-900">
                  {ruleFormError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAE0C8]">
                <button
                  type="button"
                  disabled={savingRule}
                  onClick={() => setShowRuleModal(false)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="min-h-[40px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  {savingRule && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>সংরক্ষণ করুন</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Rule Confirm Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={deletingRule ? undefined : () => setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl border border-[#EAE0C8] p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-extrabold text-slate-900">
              "{deleteTarget.name}" মুছে ফেলবেন?
            </h3>
            <p className="text-xs text-slate-600">
              এই অ্যালার্ট রুলটি স্থায়ীভাবে মুছে যাবে।
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingRule}
                onClick={() => setDeleteTarget(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deletingRule}
                onClick={handleConfirmDeleteRule}
                className="min-h-[38px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer"
              >
                {deletingRule ? 'মুছছে...' : 'মুছে ফেলুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
