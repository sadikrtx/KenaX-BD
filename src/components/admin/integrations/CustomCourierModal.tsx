import React, { useState } from 'react';
import { X, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { addCustomCourier } from '../../../lib/integrationsApiClient.ts';
import { IntegrationLogo } from './IntegrationLogo.tsx';

interface CustomCourierModalProps {
  onClose: () => void;
  onAdded?: () => void;
}

type CourierConnectMode = 'api_key' | 'client_credentials' | 'webhook' | 'manual';

export const CustomCourierModal: React.FC<CustomCourierModalProps> = ({
  onClose,
  onAdded,
}) => {
  const [name, setName] = useState('');
  const [mode, setMode] = useState<CourierConnectMode>('api_key');

  // API / Webhook fields
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');

  // Manual courier fields (No API fallback)
  const [phone, setPhone] = useState('');
  const [hubAddress, setHubAddress] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !name.trim()) return;

    setSubmitting(true);
    setFeedback(null);
    try {
      if (mode === 'manual') {
        const res = await addCustomCourier({
          entryType: 'manual',
          name: name.trim(),
          phone: phone.trim(),
          hubAddress: hubAddress.trim(),
        });
        if (res.ok) {
          onAdded?.();
          onClose();
        } else {
          setFeedback({
            ok: false,
            text: res.error || 'ম্যানুয়াল কুরিয়ার যোগ করা যায়নি।',
          });
        }
        return;
      }

      const res = await addCustomCourier({
        mode,
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        webhookUrl: webhookUrl.trim(),
        webhookSecret: webhookSecret.trim(),
      });
      const ok = Boolean(res.ok && res.result?.ok);
      if (ok) {
        onAdded?.();
        onClose();
      } else {
        setFeedback({
          ok: false,
          text: res.result?.messageBn || res.error || 'কুরিয়ার পরীক্ষা ব্যর্থ হয়েছে।',
        });
      }
    } catch (err: any) {
      setFeedback({
        ok: false,
        text: err?.message || 'কুরিয়ার যোগ করার সময় ত্রুটি হয়েছে।',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-slate-950/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={submitting ? undefined : onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-[#FFF9EC] rounded-t-3xl sm:rounded-2xl border border-[#EAE0C8] shadow-2xl flex flex-col"
      >
        <div className="sm:hidden pt-2.5 flex justify-center bg-white rounded-t-3xl">
          <span className="w-10 h-1.5 rounded-full bg-[#D9CCA8]" />
        </div>
        <div className="px-4 sm:px-5 pt-3.5 pb-3.5 border-b border-[#EAE0C8] bg-white sm:rounded-t-2xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <IntegrationLogo id="courier" size="sm" />
            <h3 className="text-base font-extrabold text-slate-900 truncate">নতুন কুরিয়ার</h3>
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

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          <div className="rounded-xl bg-white border border-[#EAE0C8] p-3.5 space-y-3">
            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                কুরিয়ারের নাম <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="যেমন: Sundarban Courier, SA Paribahan বা লোকাল কুরিয়ার"
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                কীভাবে সংযুক্ত হবে?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(
                  [
                    { value: 'api_key', label: 'API Key' },
                    { value: 'client_credentials', label: 'Client ID + Secret' },
                    { value: 'webhook', label: 'Webhook URL' },
                    { value: 'manual', label: 'কোনো API নেই — ম্যানুয়াল কুরিয়ার' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMode(opt.value)}
                    className={`px-3 py-2 rounded-xl border text-left text-xs font-bold cursor-pointer transition-colors ${
                      mode === opt.value
                        ? opt.value === 'manual'
                          ? 'bg-amber-50 border-[#F2A007] text-amber-950'
                          : 'bg-teal-50 border-[#0F766E] text-[#0F766E]'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {mode === 'manual' ? (
            <div className="rounded-xl bg-white border border-amber-200 p-3.5 space-y-3">
              <p className="text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                যে কুরিয়ারে কোনো API নেই তা ম্যানুয়াল হিসেবে সংরক্ষিত হবে এবং "ম্যানুয়াল কুরিয়ার (API নেই)" ব্যাজ সহ অর্ডার বুকিং তালিকা ও কুরিয়ার খাতায় দেখাবে।
              </p>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  কুরিয়ার ফোন নম্বর <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  হাব / অফিসের ঠিকানা
                </label>
                <input
                  type="text"
                  value={hubAddress}
                  onChange={(e) => setHubAddress(e.target.value)}
                  placeholder="যেমন: মতিঝিল বুকিং হাব, ঢাকা"
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-white border border-[#EAE0C8] p-3.5 space-y-3">
              {mode !== 'webhook' && (
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    API Base / Health URL <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="url"
                    required
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://api.courier.example/v1"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              )}

              {mode === 'api_key' && (
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    API Key <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="কুরিয়ার প্রদত্ত API Key"
                    className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              )}

              {mode === 'client_credentials' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Client ID <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      placeholder="Client ID"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Client Secret <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="password"
                      required
                      autoComplete="off"
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      placeholder="Client Secret"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </>
              )}

              {mode === 'webhook' && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Webhook URL <span className="text-rose-600">*</span>
                    </label>
                    <input
                      type="url"
                      required
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      placeholder="https://courier.example/webhook"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Webhook Secret (ঐচ্ছিক)
                    </label>
                    <input
                      type="password"
                      autoComplete="off"
                      value={webhookSecret}
                      onChange={(e) => setWebhookSecret(e.target.value)}
                      placeholder="স্বাক্ষর যাচাই সিক্রেট"
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {feedback && (
            <div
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

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#EAE0C8]">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold cursor-pointer"
            >
              {feedback?.ok ? 'বন্ধ করুন' : 'বাতিল'}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>
                {submitting
                  ? 'যাচাই চলছে...'
                  : mode === 'manual'
                    ? 'ম্যানুয়াল কুরিয়ার সংরক্ষণ করুন'
                    : 'পরীক্ষা করে যোগ করুন'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
