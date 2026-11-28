import React, { useMemo, useState } from 'react';
import {
  X,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Download,
  RefreshCw,
  KeyRound,
  Webhook,
  Cloud,
  LogIn,
  ShieldCheck,
} from 'lucide-react';
import {
  generateCustomWorkerTemplate,
  type CustomConnectionType,
  type IntegrationKind,
  type WebhookDirection,
} from '../../../lib/integrationCatalogue.ts';
import { createCustomIntegration } from '../../../lib/integrationsApiClient.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';

interface CustomIntegrationWizardModalProps {
  onClose: () => void;
  onCreated?: (integrationId: string, permissionsSectionKey: string) => void;
}

const KIND_OPTIONS: Array<{ value: IntegrationKind; labelBn: string }> = [
  { value: 'ai', labelBn: 'AI' },
  { value: 'payment', labelBn: 'পেমেন্ট' },
  { value: 'courier', labelBn: 'কুরিয়ার' },
  { value: 'communication', labelBn: 'যোগাযোগ' },
  { value: 'ads', labelBn: 'বিজ্ঞাপন' },
  { value: 'files', labelBn: 'ফাইল' },
  { value: 'security', labelBn: 'নিরাপত্তা' },
];

const CONNECTION_TYPES: Array<{
  id: CustomConnectionType;
  labelBn: string;
  descBn: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'api_key',
    labelBn: 'API Key',
    descBn: 'Endpoint URL ও API Key দিয়ে যুক্ত করুন',
    icon: KeyRound,
  },
  {
    id: 'webhook',
    labelBn: 'Webhook',
    descBn: 'Incoming অথবা Outgoing Webhook সংযোগ',
    icon: Webhook,
  },
  {
    id: 'worker_url_key',
    labelBn: 'Cloudflare Worker',
    descBn: 'Worker URL ও Key দিয়ে নিরাপদ সংযোগ',
    icon: Cloud,
  },
  {
    id: 'oauth_connect',
    labelBn: 'Access Token',
    descBn: 'OAuth Access Token দিয়ে যুক্ত করুন',
    icon: LogIn,
  },
];

function slugifyName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 36);
  return base || 'custom_service';
}

function toPascal(name: string): string {
  return (
    name
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, ' ')
      .split(' ')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('') || 'CustomIntegration'
  );
}

function generateSecureWebhookSecret(): string {
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(28);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  let secret = 'whsec_';
  for (let i = 0; i < arr.length; i++) {
    secret += chars[arr[i] % chars.length];
  }
  return secret;
}

export const CustomIntegrationWizardModal: React.FC<CustomIntegrationWizardModalProps> = ({
  onClose,
  onCreated,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<IntegrationKind>('ai');
  const [connectionType, setConnectionType] = useState<CustomConnectionType>('api_key');

  // Type-specific fields
  const [endpointUrl, setEndpointUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [webhookDirection, setWebhookDirection] = useState<WebhookDirection>('incoming');
  const [outboundWebhookUrl, setOutboundWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState(() => generateSecureWebhookSecret());
  const [workerUrl, setWorkerUrl] = useState('');
  const [workerKey, setWorkerKey] = useState('');
  const [oauthToken, setOauthToken] = useState('');
  const [oauthUserInfoUrl, setOauthUserInfoUrl] = useState('');

  // UI feedback states
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedWebhookUrl, setCopiedWebhookUrl] = useState(false);
  const [copiedWebhookSecret, setCopiedWebhookSecret] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    messageBn: string;
    integrationId?: string;
    permissionsSectionKey?: string;
  } | null>(null);

  const integrationId = useMemo(() => `custom_${slugifyName(name)}`, [name]);
  const permissionsSectionKey = useMemo(() => toPascal(name), [name]);
  const incomingWebhookPath = useMemo(() => `/api/webhooks/custom/${integrationId}`, [integrationId]);
  const incomingWebhookFullUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://your-kenax-domain.com';
    return `${origin}${incomingWebhookPath}`;
  }, [incomingWebhookPath]);

  const workerTemplateCode = useMemo(
    () =>
      generateCustomWorkerTemplate({
        name: name || 'MyIntegration',
        integrationId,
        permissionsSectionKey,
      }),
    [name, integrationId, permissionsSectionKey]
  );

  const copyText = (text: string, onDone: (v: boolean) => void) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    onDone(true);
    setTimeout(() => onDone(false), 1800);
  };

  const handleDownloadWorker = () => {
    const blob = new Blob([workerTemplateCode], { type: 'application/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${integrationId}-worker.js`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const canAdvanceStep2 = (): boolean => {
    if (connectionType === 'api_key') {
      return Boolean(endpointUrl.trim() && apiKey.trim());
    }
    if (connectionType === 'webhook') {
      if (webhookDirection === 'incoming') {
        return webhookSecret.trim().length >= 12;
      }
      return Boolean(outboundWebhookUrl.trim());
    }
    if (connectionType === 'worker_url_key') {
      return true; // Worker URL + Key can be entered in Step 2 or after Step 3 template deploy
    }
    if (connectionType === 'oauth_connect') {
      return Boolean(oauthToken.trim());
    }
    return false;
  };

  const handleStep2Next = () => {
    setTestResult(null);
    if (connectionType === 'worker_url_key') {
      setStep(3);
    } else {
      setStep(4);
    }
  };

  const handleStep4Back = () => {
    setTestResult(null);
    if (connectionType === 'worker_url_key') {
      setStep(3);
    } else {
      setStep(2);
    }
  };

  const handleTestAndConnect = async () => {
    if (submitting) return;
    setSubmitting(true);
    setTestResult(null);

    const publicConfig: Record<string, any> = {};
    const secrets: Record<string, string> = {};

    if (connectionType === 'api_key') {
      publicConfig.endpointUrl = endpointUrl.trim();
      secrets.apiKey = apiKey.trim();
    } else if (connectionType === 'webhook') {
      publicConfig.webhookDirection = webhookDirection;
      if (webhookDirection === 'incoming') {
        publicConfig.incomingWebhookPath = incomingWebhookPath;
        publicConfig.incomingWebhookUrl = incomingWebhookFullUrl;
        secrets.webhookSecret = webhookSecret.trim();
      } else {
        publicConfig.webhookUrl = outboundWebhookUrl.trim();
        if (webhookSecret.trim()) secrets.webhookSecret = webhookSecret.trim();
      }
    } else if (connectionType === 'worker_url_key') {
      publicConfig.workerUrl = workerUrl.trim();
      secrets.workerKey = workerKey.trim();
    } else if (connectionType === 'oauth_connect') {
      if (oauthUserInfoUrl.trim()) publicConfig.endpointUrl = oauthUserInfoUrl.trim();
      secrets.accessToken = oauthToken.trim();
    }

    try {
      const res = await createCustomIntegration({
        name: name.trim(),
        kind,
        connectionType,
        publicConfig,
        secrets,
      });
      const ok = Boolean(res.ok && res.result?.ok);
      setTestResult({
        ok,
        messageBn:
          res.result?.messageBn ||
          res.error ||
          (ok ? 'সংযোগ সফলভাবে যাচাই ও সংরক্ষণ হয়েছে।' : 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে।'),
        integrationId: res.integration?.id || integrationId,
        permissionsSectionKey: res.integration?.permissionsSectionKey || permissionsSectionKey,
      });
      if (ok) {
        onCreated?.(
          res.integration?.id || integrationId,
          res.integration?.permissionsSectionKey || permissionsSectionKey
        );
      }
    } catch (err: any) {
      setTestResult({
        ok: false,
        messageBn: err?.message || 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে — কিছুই সংযুক্ত হিসেবে সেভ হয়নি।',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const stepLabels =
    connectionType === 'worker_url_key'
      ? [
          { num: 1, label: 'নাম ও ধরন' },
          { num: 2, label: 'সংযোগ পদ্ধতি' },
          { num: 3, label: 'Worker সেটআপ' },
          { num: 4, label: 'সংযোগ পরীক্ষা' },
        ]
      : [
          { num: 1, label: 'নাম ও ধরন' },
          { num: 2, label: 'সংযোগ পদ্ধতি' },
          { num: 4, label: 'সংযোগ পরীক্ষা' },
        ];

  return (
    <div
      className="fixed inset-0 z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={submitting ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        {/* Header */}
        <div className="sticky top-0 z-10 px-4 sm:px-6 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id="plug" size="sm" />
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
              নিজস্ব ইন্টিগ্রেশন
            </h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-xl bg-[#FFF9EC] text-slate-700 hover:bg-amber-100 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Guided Step Progress */}
        <div className="px-4 sm:px-6 py-3 bg-white/70 border-b border-[#EAE0C8]">
          <div className="flex flex-wrap items-center gap-2">
            {stepLabels.map((s, idx) => {
              const isCurrent = step === s.num;
              const isDone = step > s.num;
              return (
                <div
                  key={s.num}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                    isCurrent
                      ? 'bg-[#0F766E] text-white border-[#0F766E]'
                      : isDone
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-white text-slate-500 border-slate-200'
                  }`}
                >
                  <span>ধাপ {idx + 1}:</span>
                  <span>{s.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {/* STEP 1 — নাম ও ধরন */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="rounded-xl bg-white border border-[#EAE0C8] p-4 space-y-4">
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1.5">
                    ইন্টিগ্রেশনের নাম <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="যেমন: Nenoba বা Nova"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-2">
                    ধরন নির্বাচন করুন
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {KIND_OPTIONS.map((opt) => {
                      const active = kind === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setKind(opt.value)}
                          className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                              : 'bg-[#FFF9EC] text-slate-700 border-[#EAE0C8] hover:border-[#0F766E]/50'
                          }`}
                        >
                          {opt.labelBn}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={!name.trim()}
                  onClick={() => setStep(2)}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>পরবর্তী ধাপ</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2 — সংযোগ পদ্ধতি (4 ধরন, শুধু নির্বাচিত ধরনের ফিল্ড) */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {CONNECTION_TYPES.map((ct) => {
                  const Icon = ct.icon;
                  const active = connectionType === ct.id;
                  return (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => setConnectionType(ct.id)}
                      className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-teal-50/70 border-[#0F766E] ring-1 ring-[#0F766E]/20'
                          : 'bg-white border-[#EAE0C8] hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#0F766E]' : 'text-slate-500'}`} />
                        <span className="text-xs font-extrabold text-slate-900">{ct.labelBn}</span>
                      </div>
                      <p className="text-[11px] text-slate-600 leading-relaxed">{ct.descBn}</p>
                    </button>
                  );
                })}
              </div>

              {/* ONLY the selected connection type's fields */}
              <div className="rounded-xl bg-white border border-[#EAE0C8] p-4 space-y-3.5">
                {connectionType === 'api_key' && (
                  <>
                    <div>
                      <label className="block text-xs font-extrabold text-slate-800 mb-1">
                        API যাচাই Endpoint URL <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="url"
                        value={endpointUrl}
                        onChange={(e) => setEndpointUrl(e.target.value)}
                        placeholder="https://api.example.com/v1/health"
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-extrabold text-slate-800 mb-1">
                        API Key <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="password"
                        autoComplete="off"
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        placeholder="আপনার গোপন API Key এখানে পেস্ট করুন"
                        className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  </>
                )}

                {connectionType === 'webhook' && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setWebhookDirection('incoming')}
                        className={`flex-1 min-w-[140px] min-h-[40px] px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
                          webhookDirection === 'incoming'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-[#FFF9EC] text-slate-700 border-[#EAE0C8]'
                        }`}
                      >
                        অন্য সার্ভিস আমাদের পাঠাবে
                      </button>
                      <button
                        type="button"
                        onClick={() => setWebhookDirection('outgoing')}
                        className={`flex-1 min-w-[140px] min-h-[40px] px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer ${
                          webhookDirection === 'outgoing'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-[#FFF9EC] text-slate-700 border-[#EAE0C8]'
                        }`}
                      >
                        আমরা অন্য সার্ভিসে পাঠাব
                      </button>
                    </div>

                    {webhookDirection === 'incoming' ? (
                      <div className="space-y-3 pt-1">
                        <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-800">
                              এই দোকানের Incoming Webhook URL
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(incomingWebhookFullUrl, setCopiedWebhookUrl)}
                              className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-[#0F766E] inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedWebhookUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedWebhookUrl ? 'কপি হয়েছে' : 'কপি'}</span>
                            </button>
                          </div>
                          <div className="font-mono text-xs text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-2 break-all">
                            {incomingWebhookFullUrl}
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#FFF9EC] border border-[#EAE0C8] p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-800">
                              Webhook Secret (X-Webhook-Secret হেডারে বসান)
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setWebhookSecret(generateSecureWebhookSecret())}
                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-slate-700 cursor-pointer"
                              >
                                নতুন তৈরি
                              </button>
                              <button
                                type="button"
                                onClick={() => copyText(webhookSecret, setCopiedWebhookSecret)}
                                className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-[#0F766E] inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedWebhookSecret ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                <span>{copiedWebhookSecret ? 'কপি হয়েছে' : 'কপি'}</span>
                              </button>
                            </div>
                          </div>
                          <div className="font-mono text-xs text-slate-800 bg-white border border-slate-200 rounded-lg px-2.5 py-2 break-all">
                            {webhookSecret}
                          </div>
                          <p className="text-[11px] text-amber-900 font-medium">
                            সংরক্ষণ করার পর এই Secret আর পুরো দেখা যাবে না — এখনই কপি করে অন্য সার্ভিসে বসিয়ে নিন।
                          </p>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-3 pt-1">
                        <div>
                          <label className="block text-xs font-extrabold text-slate-800 mb-1">
                            অন্য সার্ভিসের Outgoing Webhook URL <span className="text-rose-600">*</span>
                          </label>
                          <input
                            type="url"
                            value={outboundWebhookUrl}
                            onChange={(e) => setOutboundWebhookUrl(e.target.value)}
                            placeholder="https://hooks.example.com/receive"
                            className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-extrabold text-slate-800 mb-1">
                            Webhook Secret (ঐচ্ছিক)
                          </label>
                          <input
                            type="password"
                            autoComplete="off"
                            value={webhookSecret}
                            onChange={(e) => setWebhookSecret(e.target.value)}
                            placeholder="X-Webhook-Secret হেডারে পাঠানোর গোপন কোড"
                            className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}

                {connectionType === 'worker_url_key' && (
                  <div className="space-y-2 text-xs text-slate-700 leading-relaxed">
                    <p className="font-extrabold text-slate-900">
                      পরবর্তী ধাপে আপনার জন্য প্রস্তুত Cloudflare Worker কোড ও সহজ ধাপ দেখানো হবে।
                    </p>
                    <p>
                      এই টেমপ্লেটটি স্বয়ংক্রিয়ভাবে পারমিশন ট্যাবের <strong>"{name || 'নতুন ইন্টিগ্রেশন'} Permission"</strong> সেকশন ও Disconnect অবস্থা যাচাই করবে।
                    </p>
                  </div>
                )}

                {connectionType === 'oauth_connect' && (
                  <>
                    <div>
                      <label className="block text-xs font-extrabold text-slate-800 mb-1">
                        OAuth Access Token <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="password"
                        autoComplete="off"
                        value={oauthToken}
                        onChange={(e) => setOauthToken(e.target.value)}
                        placeholder="সার্ভিস লগইন থেকে প্রাপ্ত Access Token"
                        className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-extrabold text-slate-800 mb-1">
                        টোকেন যাচাই URL (ঐচ্ছিক)
                      </label>
                      <input
                        type="url"
                        value={oauthUserInfoUrl}
                        onChange={(e) => setOauthUserInfoUrl(e.target.value)}
                        placeholder="https://api.example.com/userinfo"
                        className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>পেছনে</span>
                </button>
                <button
                  type="button"
                  disabled={!canAdvanceStep2()}
                  onClick={handleStep2Next}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>{connectionType === 'worker_url_key' ? 'Worker ধাপ দেখুন' : 'সংযোগ পরীক্ষায় যান'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3 — Cloudflare Worker Guided Setup (ONLY for worker_url_key) */}
          {step === 3 && connectionType === 'worker_url_key' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-white border border-[#EAE0C8] p-4 space-y-2.5">
                <div className="text-xs font-extrabold text-slate-900">
                  সহজ ধাপে Cloudflare Worker চালু করুন (কোনো কোডিং অভিজ্ঞতা লাগবে না):
                </div>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-700 leading-relaxed">
                  <li>
                    <strong>dash.cloudflare.com</strong>-এ লগইন করে বাম মেনু থেকে <strong>Workers &amp; Pages → Create Worker</strong> ক্লিক করুন।
                  </li>
                  <li>
                    Worker-এর নাম দিন (যেমন <code className="font-mono bg-slate-100 px-1 rounded">{integrationId}</code>) এবং <strong>Deploy</strong> করুন।
                  </li>
                  <li>
                    <strong>Edit code</strong> খুলে নিচের প্রস্তুত কোডটি পুরো কপি করে পেস্ট করুন ও <strong>Deploy</strong> চাপুন।
                  </li>
                  <li>
                    Worker-এর <strong>Settings → Variables and Secrets</strong>-এ গিয়ে দুটি Secret যোগ করুন:{' '}
                    <code className="font-mono bg-slate-100 px-1 rounded">WORKER_INTEGRATION_KEY</code> (আপনার নিজের বানানো গোপন কী) এবং{' '}
                    <code className="font-mono bg-slate-100 px-1 rounded">KENAX_API_ORIGIN</code> (এই দোকানের ঠিকানা)।
                  </li>
                  <li>নিচে আপনার Worker URL এবং সেই একই Key বসিয়ে পরের ধাপে সংযোগ পরীক্ষা করুন।</li>
                </ol>
              </div>

              {/* Ready Worker Template with Copy & Download */}
              <div className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <div className="px-3.5 py-2.5 bg-slate-800/90 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-bold text-amber-300">
                    {integrationId}-worker.js
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyText(workerTemplateCode, setCopiedCode)}
                      className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode ? 'কপি হয়েছে' : 'কপি করুন'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadWorker}
                      className="px-2.5 py-1 rounded-lg bg-[#F2A007] hover:bg-amber-500 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>ডাউনলোড</span>
                    </button>
                  </div>
                </div>
                <pre className="p-3.5 text-[11px] font-mono text-slate-100 overflow-x-auto max-h-52 leading-relaxed">
                  {workerTemplateCode}
                </pre>
              </div>

              {/* Worker URL + Key inputs */}
              <div className="rounded-xl bg-white border border-[#EAE0C8] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    Cloudflare Worker URL <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="url"
                    value={workerUrl}
                    onChange={(e) => setWorkerUrl(e.target.value)}
                    placeholder="https://my-worker.workers.dev"
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-800 mb-1">
                    WORKER_INTEGRATION_KEY <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="password"
                    autoComplete="off"
                    value={workerKey}
                    onChange={(e) => setWorkerKey(e.target.value)}
                    placeholder="Worker-এ দেওয়া গোপন কী"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>পেছনে</span>
                </button>
                <button
                  type="button"
                  disabled={!workerUrl.trim() || !workerKey.trim()}
                  onClick={() => setStep(4)}
                  className="min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>সংযোগ পরীক্ষায় যান</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 4 — সংযোগ পরীক্ষা ও সংরক্ষণ */}
          {step === 4 && (
            <div className="space-y-4">
              <div className="rounded-xl bg-white border border-[#EAE0C8] p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                  <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                    সংযোগ সারাংশ — {name}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
                  <div className="rounded-lg bg-[#FFF9EC] px-3 py-2 border border-[#EAE0C8]">
                    <span className="text-slate-500">ধরন: </span>
                    <strong className="text-slate-900">
                      {KIND_OPTIONS.find((k) => k.value === kind)?.labelBn}
                    </strong>
                  </div>
                  <div className="rounded-lg bg-[#FFF9EC] px-3 py-2 border border-[#EAE0C8]">
                    <span className="text-slate-500">সংযোগ পদ্ধতি: </span>
                    <strong className="text-slate-900">
                      {connectionType === 'webhook'
                        ? webhookDirection === 'incoming'
                          ? 'Incoming Webhook'
                          : 'Outgoing Webhook'
                        : CONNECTION_TYPES.find((c) => c.id === connectionType)?.labelBn}
                    </strong>
                  </div>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  পরীক্ষা সফল হলে এটি সংযুক্ত হবে এবং পারমিশন ট্যাবে <strong>"{name} Permission"</strong> সেকশন তৈরি হবে (নিরাপত্তার জন্য শুরুতে সব টগল বন্ধ থাকবে)। পরীক্ষা ব্যর্থ হলে কিছুই সংযুক্ত হিসেবে সংরক্ষিত হবে না।
                </p>
              </div>

              {testResult && (
                <div
                  className={`rounded-xl border p-3.5 text-xs font-semibold flex items-start gap-2.5 ${
                    testResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <p>{testResult.messageBn}</p>
                    {testResult.ok && (
                      <p className="text-[11px] text-emerald-800">
                        পারমিশন ট্যাবে "{name} Permission" যুক্ত হয়েছে (সব টগল বন্ধ আছে — প্রয়োজন অনুযায়ী চালু করুন)।
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleStep4Back}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>পেছনে</span>
                </button>

                {testResult?.ok ? (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-extrabold cursor-pointer"
                  >
                    সম্পন্ন
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleTestAndConnect}
                    className="min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {submitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>{submitting ? 'যাচাই চলছে...' : 'সংযোগ পরীক্ষা করুন ও যুক্ত করুন'}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
