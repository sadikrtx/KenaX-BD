import React, { useEffect, useState } from 'react';
import {
  X,
  KeyRound,
  Send,
  RefreshCw,
  Unplug,
  CheckCircle2,
  AlertTriangle,
  Eye,
  EyeOff,
  FlaskConical,
  Webhook,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { IntegrationPublicState } from '../../../lib/integrationCatalogue.ts';
import {
  connectIntegration,
  disconnectIntegration,
  dispatchIntegrationsUpdated,
  replaceIntegrationKey,
  sendSendxTestSms,
} from '../../../lib/integrationsApiClient.ts';
import { saveSMSLogToDB } from '../../../lib/firebase.ts';
import { IS_TEST_ENV } from '../../../lib/appEnv.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';
import { toBanglaDigits } from '../../../utils/orderStatusMachine.ts';

interface SendXBdConnectDialogProps {
  currentState?: IntegrationPublicState | null;
  onClose: () => void;
  onChanged?: () => Promise<void> | void;
  onOpenSmsPage?: () => void;
}

const SENDX_BASE_DISPLAY = 'https://sendxbd.sadikulislam45974.workers.dev';

export const SendXBdConnectDialog: React.FC<SendXBdConnectDialogProps> = ({
  currentState,
  onClose,
  onChanged,
  onOpenSmsPage,
}) => {
  const isConnected = Boolean(
    currentState && !currentState.disconnected && currentState.status === 'connected'
  );
  const keyMeta = currentState?.secretMeta?.apiKey;
  const hasSavedKey = Boolean(keyMeta?.configured);
  const pub = currentState?.publicConfig || {};
  const isSandbox = Boolean(pub.isSandbox ?? currentState?.extraMetrics?.isSandbox);
  const balanceBdt =
    typeof pub.lastBalanceBdt === 'number' && Number.isFinite(pub.lastBalanceBdt)
      ? pub.lastBalanceBdt
      : null;
  const remainingSms =
    typeof pub.remainingSms === 'number' && Number.isFinite(pub.remainingSms)
      ? pub.remainingSms
      : null;
  const gatewayOnline =
    typeof pub.gatewayOnline === 'boolean' ? pub.gatewayOnline : null;
  const gatewayDeviceLabel =
    typeof pub.gatewayDeviceLabel === 'string' && pub.gatewayDeviceLabel.trim()
      ? pub.gatewayDeviceLabel.trim()
      : null;
  const planName =
    typeof pub.planName === 'string' && pub.planName.trim() ? pub.planName.trim() : null;

  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [senderId, setSenderId] = useState(String(pub.senderId || ''));
  const [mode, setMode] = useState<'view' | 'connect' | 'replace_key'>(() =>
    isConnected ? 'view' : 'connect'
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Sender ID lookup
  const [senderIds, setSenderIds] = useState<string[]>([]);
  const [loadingSenders, setLoadingSenders] = useState(false);

  // Inline Test SMS
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState(
    'KenaX BD SendX BD টেস্ট মেসেজ — সংযোগ যাচাই।'
  );
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string; isSandbox?: boolean } | null>(null);

  // Webhook test
  const [testingWebhook, setTestingWebhook] = useState(false);

  // Inline Disconnect confirm
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  useEffect(() => {
    setSenderId(String(currentState?.publicConfig?.senderId || ''));
    if (isConnected && mode === 'connect') {
      setMode('view');
    }
    if (!isConnected && mode === 'view') {
      setMode('connect');
    }
  }, [currentState?.publicConfig?.senderId, isConnected, mode]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      setFeedback({ ok: false, text: 'SendX BD API Key দিন।' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await connectIntegration(
        'sendx_bd',
        { senderId: senderId.trim(), apiUrl: SENDX_BASE_DISPLAY },
        { apiKey: cleanKey }
      );
      if (res.ok && res.result?.ok) {
        setApiKey('');
        setShowApiKey(false);
        setMode('view');
        setFeedback({
          ok: true,
          text:
            res.result.messageBn ||
            'SendX BD যাচাইকৃত ও সংযুক্ত হয়েছে।',
        });
        await onChanged?.();
      } else {
        setFeedback({
          ok: false,
          text:
            res.result?.messageBn ||
            res.error ||
            'SendX BD API Key যাচাই ব্যর্থ হয়েছে — সংযুক্ত করা হয়নি।',
        });
      }
    } catch (err: any) {
      setFeedback({
        ok: false,
        text: err?.message || 'SendX BD সংযোগে সমস্যা হয়েছে।',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReplaceKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      setFeedback({ ok: false, text: 'নতুন SendX BD API Key দিন।' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await replaceIntegrationKey('sendx_bd', { apiKey: cleanKey });
      if (res.ok && res.result?.ok) {
        setApiKey('');
        setShowApiKey(false);
        setMode('view');
        setFeedback({
          ok: true,
          text: res.result.messageBn || 'নতুন SendX BD API Key যাচাই করে বদলানো হয়েছে।',
        });
        await onChanged?.();
      } else {
        setFeedback({
          ok: false,
          text:
            res.result?.messageBn ||
            res.error ||
            'নতুন Key যাচাই ব্যর্থ — পুরোনো Key অপরিবর্তিত আছে।',
        });
      }
    } catch (err: any) {
      setFeedback({
        ok: false,
        text: err?.message || 'Key বদলানো যায়নি — পুরোনো Key অপরিবর্তিত আছে।',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setFeedback(null);
    try {
      const res = await disconnectIntegration('sendx_bd');
      if (res.ok) {
        setConfirmDisconnect(false);
        setMode('connect');
        setTestResult(null);
        setFeedback({
          ok: true,
          text: 'SendX BD সংযোগ বিচ্ছিন্ন করা হয়েছে — SMS পাঠানো বন্ধ আছে।',
        });
        await onChanged?.();
      } else {
        setFeedback({
          ok: false,
          text: res.error || 'সংযোগ বিচ্ছিন্ন করা যায়নি।',
        });
      }
    } catch (err: any) {
      setFeedback({ ok: false, text: err?.message || 'সংযোগ বিচ্ছিন্ন করতে সমস্যা হয়েছে।' });
    } finally {
      setDisconnecting(false);
    }
  };

  const handleLoadSenderIds = async () => {
    setLoadingSenders(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/sms/sendx/sender-ids', { credentials: 'include' });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.ok && Array.isArray(data.senderIds)) {
        setSenderIds(data.senderIds);
        if (data.senderIds.length === 0) {
          setFeedback({ ok: true, text: 'কোনো আলাদা Sender ID পাওয়া যায়নি — খালি রাখলেও চলবে।' });
        }
      } else {
        setFeedback({ ok: false, text: data?.errorBn || data?.error || 'Sender ID আনা যায়নি।' });
      }
    } catch {
      setFeedback({ ok: false, text: 'Sender ID যাচাইয়ে নেটওয়ার্ক ত্রুটি হয়েছে।' });
    } finally {
      setLoadingSenders(false);
    }
  };

  const handleSendTestSms = async () => {
    const cleanPhone = testPhone.trim();
    if (!cleanPhone) {
      setTestResult({ ok: false, text: 'টেস্ট SMS পাঠাতে একটি মোবাইল নম্বর দিন।' });
      return;
    }
    setSendingTest(true);
    setTestResult(null);
    try {
      const data: any = await sendSendxTestSms(cleanPhone, testMessage.trim() || 'KenaX BD SendX BD টেস্ট মেসেজ।');
      if (data?.success) {
        await saveSMSLogToDB({
          id: 'sendx-test-' + Date.now(),
          phone: cleanPhone,
          recipientPhone: cleanPhone,
          message: testMessage.trim(),
          status: data.isSandbox ? 'simulated' : 'sent',
          provider: 'SendX BD',
          eventType: 'test_sms',
          isTest: true,
          isSandbox: Boolean(data.isSandbox),
          messageId: data.messageId || '',
          timestamp: new Date().toISOString(),
        } as any).catch(() => false);
      }
      setTestResult({
        ok: Boolean(data?.success),
        isSandbox: Boolean(data?.isSandbox || data?.status === 'simulated'),
        text: data?.message || data?.error || (data?.success ? 'টেস্ট SMS সম্পন্ন হয়েছে।' : 'টেস্ট SMS পাঠানো যায়নি।'),
      });
      dispatchIntegrationsUpdated();
      await onChanged?.();
    } catch (err: any) {
      setTestResult({ ok: false, text: err?.message || 'টেস্ট SMS সার্ভার ত্রুটি।' });
    } finally {
      setSendingTest(false);
    }
  };

  const handleTestWebhook = async () => {
    setTestingWebhook(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/sms/sendx/webhook-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({}),
      });
      const data = await resp.json().catch(() => ({}));
      setFeedback({
        ok: Boolean(resp.ok && data?.ok),
        text: data?.messageBn || data?.error || 'ওয়েবহুক টেস্ট সম্পন্ন হয়েছে।',
      });
    } catch {
      setFeedback({ ok: false, text: 'ওয়েবহুক টেস্টে নেটওয়ার্ক ত্রুটি হয়েছে।' });
    } finally {
      setTestingWebhook(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sendx-modal-title"
    >
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111827] border border-[#EAE0C8] dark:border-slate-700 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 dark:border-slate-800 sticky top-0 bg-white dark:bg-[#111827] z-10">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id="sendx_bd" size="md" uniform />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="sendx-modal-title"
                  className="text-base font-extrabold text-slate-900 dark:text-slate-100"
                >
                  SendX BD
                </h2>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                    isConnected
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : 'bg-slate-100 border-slate-200 text-slate-600'
                  }`}
                >
                  {isConnected ? 'সংযুক্ত' : 'সংযুক্ত নয়'}
                </span>
                {isConnected && isSandbox && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 border border-amber-300 text-amber-900">
                    <FlaskConical className="w-3 h-3" />
                    স্যান্ডবক্স (TEST)
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 mt-0.5 font-mono truncate">
                {SENDX_BASE_DISPLAY} · Bearer Auth
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Honest TEST / Sandbox Notice */}
          {(IS_TEST_ENV || isSandbox) && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2.5">
              <FlaskConical className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <strong>TEST পরিবেশ:</strong> এখানে শুধু স্যান্ডবক্স API Key ব্যবহার করুন। স্যান্ডবক্স মোডে ডেলিভারি সিমুলেটেড হয় — আসল SMS যায় না এবং ব্যালেন্স কাটা হয় না। প্রোডাকশন কী এখানে কখনো ব্যবহার হয় না।
              </div>
            </div>
          )}

          {/* Feedback */}
          {feedback && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2 ${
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

          {/* Connected Summary Card */}
          {isConnected && mode === 'view' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#EAE0C8] bg-[#FFF9EC]/50 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">সংরক্ষিত API Key</div>
                    <div className="font-mono font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      {hasSavedKey ? `••••••••${keyMeta?.last4 || ''}` : 'কনফিগার করা আছে'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">ব্যালেন্স / বাকি SMS</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {isSandbox
                        ? 'স্যান্ডবক্স (ব্যালেন্স কাটা হয় না)'
                        : balanceBdt !== null
                          ? `৳${toBanglaDigits(balanceBdt.toFixed(2))}`
                          : remainingSms !== null
                            ? `${toBanglaDigits(remainingSms)} টি SMS`
                            : 'SendX থেকে তথ্য আসেনি'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Sender ID (ঐচ্ছিক)</div>
                    <div className="font-semibold text-slate-900 mt-0.5">
                      {pub.senderId ? String(pub.senderId) : 'ডিফল্ট (সেট করা হয়নি)'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">প্ল্যান / গেটওয়ে ফোন</div>
                    <div className="font-semibold text-slate-900 mt-0.5 flex flex-wrap items-center gap-1.5">
                      {gatewayOnline === true && (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <Wifi className="w-3.5 h-3.5" />
                          অনলাইন{gatewayDeviceLabel ? ` (${gatewayDeviceLabel})` : ''}
                        </span>
                      )}
                      {gatewayOnline === false && (
                        <span className="inline-flex items-center gap-1 text-rose-700">
                          <WifiOff className="w-3.5 h-3.5" />
                          অফলাইন{gatewayDeviceLabel ? ` (${gatewayDeviceLabel})` : ''}
                        </span>
                      )}
                      {gatewayOnline === null && (
                        <span>{planName || 'API থেকে তথ্য পাওয়া যায়নি'}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#EAE0C8]">
                  <button
                    type="button"
                    onClick={() => {
                      setApiKey('');
                      setFeedback(null);
                      setMode('replace_key');
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Key বদলান
                  </button>
                  <button
                    type="button"
                    disabled={testingWebhook}
                    onClick={handleTestWebhook}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Webhook className="w-3.5 h-3.5" />
                    {testingWebhook ? 'টেস্ট হচ্ছে...' : 'ওয়েবহুক টেস্ট'}
                  </button>
                  {onOpenSmsPage && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSmsPage();
                      }}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#0F766E]/10 hover:bg-[#0F766E]/15 text-xs font-bold text-[#0F766E] cursor-pointer"
                    >
                      SMS পেজ খুলুন
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(true)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-xs font-bold text-rose-700 inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    বিচ্ছিন্ন করুন
                  </button>
                </div>

                {/* Inline disconnect confirmation */}
                {confirmDisconnect && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <span className="text-xs font-semibold text-rose-900">
                      SendX BD বিচ্ছিন্ন করলে SMS পাঠানো বন্ধ হবে। নিশ্চিত?
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmDisconnect(false)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        বাতিল
                      </button>
                      <button
                        type="button"
                        disabled={disconnecting}
                        onClick={handleDisconnect}
                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {disconnecting ? 'হচ্ছে...' : 'হ্যাঁ, বিচ্ছিন্ন করুন'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Inline Test SMS Section */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Send className="w-4 h-4 text-[#0F766E]" />
                    টেস্ট SMS পাঠান
                  </h3>
                  {isSandbox && (
                    <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md">
                      সিমুলেটেড (ব্যালেন্স কাটবে না)
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      প্রাপক মোবাইল নম্বর
                    </label>
                    <input
                      type="tel"
                      value={testPhone}
                      onChange={(e) => setTestPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-full h-10 rounded-xl border border-slate-300 px-3 text-sm font-medium text-slate-900 focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      টেস্ট মেসেজ
                    </label>
                    <input
                      type="text"
                      value={testMessage}
                      onChange={(e) => setTestMessage(e.target.value)}
                      className="w-full h-10 rounded-xl border border-slate-300 px-3 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>

                {testResult && (
                  <div
                    className={`rounded-xl px-3 py-2 text-xs font-semibold border flex items-start gap-2 ${
                      testResult.ok
                        ? testResult.isSandbox
                          ? 'bg-amber-50 border-amber-200 text-amber-950'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    {testResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{testResult.text}</span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={sendingTest || !testPhone.trim()}
                    onClick={handleSendTestSms}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingTest ? 'পাঠানো হচ্ছে...' : 'টেস্ট SMS পাঠান'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Connect or Replace Key Form */}
          {(mode === 'connect' || mode === 'replace_key') && (
            <form
              onSubmit={mode === 'replace_key' ? handleReplaceKey : handleConnect}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  {mode === 'replace_key' ? 'নতুন SendX API Key' : 'SendX API Key'}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      IS_TEST_ENV
                        ? 'স্যান্ডবক্স API Key দিন (সেভের পর মাস্ক থাকবে)'
                        : 'SendX BD API Key দিন (সেভের পর মাস্ক থাকবে)'
                    }
                    className="w-full h-11 rounded-xl border border-slate-300 pl-3.5 pr-10 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    aria-label={showApiKey ? 'লুকান' : 'দেখুন'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  সেভ করার পর Key সার্ভারে নিরাপদে মাস্ক করে রাখা হয় — ব্রাউজারে আর কখনো দেখানো হয় না।
                </p>
              </div>

              {mode === 'connect' && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="text-xs font-bold text-slate-800">
                      Sender ID / নম্বর (ঐচ্ছিক)
                    </label>
                    {isConnected && (
                      <button
                        type="button"
                        disabled={loadingSenders}
                        onClick={handleLoadSenderIds}
                        className="text-[11px] font-semibold text-[#0F766E] hover:underline cursor-pointer"
                      >
                        {loadingSenders ? 'লোড হচ্ছে...' : 'অনুমোদিত তালিকা দেখুন'}
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={senderId}
                    onChange={(e) => setSenderId(e.target.value)}
                    placeholder="প্রয়োজন হলে লিখুন (খালি রাখলেও চলবে)"
                    className="w-full h-11 rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:outline-none focus:border-[#0F766E]"
                  />
                  {senderIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {senderIds.map((sid) => (
                        <button
                          key={sid}
                          type="button"
                          onClick={() => setSenderId(sid)}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold border border-slate-200 bg-slate-50 hover:border-[#0F766E] cursor-pointer"
                        >
                          {sid}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11px] text-slate-600 space-y-1 font-mono">
                <div>API Base: {SENDX_BASE_DISPLAY}</div>
                <div>Verify: GET /api/v1/balance (Authorization: Bearer API_KEY)</div>
                <div>Send: POST /api/v1/sms/send</div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {mode === 'replace_key' && (
                  <button
                    type="button"
                    onClick={() => {
                      setApiKey('');
                      setShowApiKey(false);
                      setFeedback(null);
                      setMode('view');
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    বাতিল
                  </button>
                )}
                <button
                  type="submit"
                  disabled={busy || !apiKey.trim()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  {busy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {mode === 'replace_key'
                    ? busy
                      ? 'যাচাই হচ্ছে...'
                      : 'যাচাই করে Key বদলান'
                    : busy
                      ? 'যাচাই হচ্ছে...'
                      : 'সংযুক্ত ও যাচাই করুন'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
