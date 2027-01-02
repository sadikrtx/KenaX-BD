import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import type { AiCustomEngineProviderType, CustomAiEngineConfig } from '../../../types';
import {
  createCustomEngineId,
  CUSTOM_PROVIDER_OPTIONS,
  getCustomProviderMeta,
  maskApiKeyLast4Only,
} from '../../../lib/channelEngineRouting';
import {
  saveAiAssistantProviderKey,
  testAiAssistantConnection,
  type CustomEngineProviderParam,
} from '../../../lib/chatBotApiClient';
import { IntegrationLogo } from '../integrations/IntegrationLogo';

interface AddEditCustomEngineModalProps {
  open: boolean;
  editingEngine?: CustomAiEngineConfig | null;
  onClose: () => void;
  onSaveEngine: (engine: CustomAiEngineConfig, infoNotice?: string) => void;
}

const PROVIDER_LOGO_ID: Record<AiCustomEngineProviderType, string> = {
  gemini: 'gemini_ai',
  openai: 'openai',
  grok: 'xai_grok',
  claude: 'claude',
  custom: 'muse_ai',
};

export const AddEditCustomEngineModal: React.FC<AddEditCustomEngineModalProps> = ({
  open,
  editingEngine,
  onClose,
  onSaveEngine,
}) => {
  const isEditing = Boolean(editingEngine);

  const [name, setName] = useState('');
  const [providerType, setProviderType] = useState<AiCustomEngineProviderType>('gemini');
  const [model, setModel] = useState('');
  const [customApiEndpoint, setCustomApiEndpoint] = useState('');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [enabled, setEnabled] = useState(true);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingEngine) {
      const meta = getCustomProviderMeta(editingEngine.providerType);
      setName(editingEngine.name || '');
      setProviderType(editingEngine.providerType || 'gemini');
      setModel(editingEngine.model || meta.defaultModel);
      setCustomApiEndpoint(editingEngine.customApiEndpoint || '');
      setApiKeyInput('');
      setShowKey(false);
      setEnabled(editingEngine.enabled !== false);
    } else {
      const meta = getCustomProviderMeta('gemini');
      setName('');
      setProviderType('gemini');
      setModel(meta.defaultModel);
      setCustomApiEndpoint('');
      setApiKeyInput('');
      setShowKey(false);
      setEnabled(true);
    }
    setTestResult(null);
    setErrorMsg(null);
    setSaving(false);
    setTesting(false);
  }, [open, editingEngine]);

  if (!open) return null;

  const activeMeta = getCustomProviderMeta(providerType);
  const existingMaskedLast4 = editingEngine
    ? maskApiKeyLast4Only(editingEngine.maskedKey)
    : '';

  const handleSelectProvider = (nextType: AiCustomEngineProviderType) => {
    setProviderType(nextType);
    const meta = getCustomProviderMeta(nextType);
    setModel(meta.defaultModel);
    if (nextType !== 'custom') {
      setCustomApiEndpoint('');
    }
    setTestResult(null);
    setErrorMsg(null);
  };

  const handleRunTest = async () => {
    const cleanKey = apiKeyInput.trim();
    if (!cleanKey && !(isEditing && editingEngine?.hasKey)) {
      setErrorMsg('কানেকশন টেস্ট করার জন্য আগে API কী লিখুন।');
      return;
    }
    if (activeMeta.needsEndpoint && !customApiEndpoint.trim()) {
      setErrorMsg('কাস্টম প্রোভাইডারের জন্য HTTPS Endpoint URL দিন।');
      return;
    }
    setErrorMsg(null);
    setTesting(true);
    setTestResult(null);
    try {
      const probeProvider = (editingEngine?.id ||
        `customEngine_probe_${providerType}`) as CustomEngineProviderParam;
      const res = await testAiAssistantConnection({
        provider: probeProvider,
        providerType,
        engineName: name.trim() || activeMeta.label,
        model: model.trim() || activeMeta.defaultModel,
        ...(cleanKey ? { apiKey: cleanKey } : {}),
        ...(customApiEndpoint.trim()
          ? { customApiEndpoint: customApiEndpoint.trim() }
          : {}),
      });
      setTestResult({
        ok: res.ok,
        message: res.message,
        latencyMs: res.latencyMs,
      });
    } catch (err: any) {
      setTestResult({
        ok: false,
        message: err?.message || 'কানেকশন টেস্ট ব্যর্থ হয়েছে।',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setErrorMsg('ইঞ্জিনের একটি নাম লিখুন (যেমন: মেসেঞ্জার Gemini Pro)।');
      return;
    }
    const cleanKey = apiKeyInput.trim();
    if (!isEditing && !cleanKey) {
      setErrorMsg('নতুন ইঞ্জিনের জন্য API কী দিন।');
      return;
    }
    if (cleanKey && cleanKey.length < 8) {
      setErrorMsg('সঠিক API কী দিন (কমপক্ষে ৮ অক্ষর)।');
      return;
    }
    if (activeMeta.needsEndpoint && !customApiEndpoint.trim()) {
      setErrorMsg('কাস্টম Endpoint URL দিন (HTTPS)।');
      return;
    }

    setErrorMsg(null);
    setSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const engineId = editingEngine?.id || createCustomEngineId(cleanName);
      let nextHasKey = Boolean(editingEngine?.hasKey);
      let nextMaskedLast4 = existingMaskedLast4;
      let infoNotice: string | undefined;

      if (cleanKey) {
        const saveRes = await saveAiAssistantProviderKey({
          provider: engineId as CustomEngineProviderParam,
          providerType,
          engineName: cleanName,
          model: model.trim() || activeMeta.defaultModel,
          apiKey: cleanKey,
          ...(customApiEndpoint.trim()
            ? { customApiEndpoint: customApiEndpoint.trim() }
            : {}),
        });
        if (saveRes.ok) {
          nextHasKey = true;
          nextMaskedLast4 = maskApiKeyLast4Only(saveRes.maskedKey || cleanKey);
        } else {
          // Worker vault route may still be pending deployment on TEST preview; keep profile with honest warning and NEVER store raw key
          nextHasKey = false;
          nextMaskedLast4 = maskApiKeyLast4Only(cleanKey);
          infoNotice = `${cleanName} যোগ হয়েছে — সার্ভার কী ভল্ট আপডেট বাকি থাকায় (${saveRes.error || 'অস্থায়ী'}), পরে কী পুনরায় সেভ করতে হতে পারে।`;
        }
      }

      const nextEngine: CustomAiEngineConfig = {
        id: engineId,
        name: cleanName.slice(0, 60),
        providerType,
        model: model.trim() || activeMeta.defaultModel,
        ...(customApiEndpoint.trim()
          ? { customApiEndpoint: customApiEndpoint.trim() }
          : {}),
        enabled,
        hasKey: nextHasKey,
        ...(nextMaskedLast4 ? { maskedKey: nextMaskedLast4 } : {}),
        ...(testResult
          ? {
              lastTestedAt: nowIso,
              lastTestOk: testResult.ok,
              lastTestMessage: testResult.message,
            }
          : editingEngine?.lastTestedAt
            ? {
                lastTestedAt: editingEngine.lastTestedAt,
                lastTestOk: editingEngine.lastTestOk,
                lastTestMessage: editingEngine.lastTestMessage,
              }
            : {}),
        createdAt: editingEngine?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      // Clear raw key from state immediately
      setApiKeyInput('');
      setShowKey(false);
      onSaveEngine(nextEngine, infoNotice);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'ইঞ্জিন সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-custom-engine-title"
      data-testid="add-edit-custom-engine-modal"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      onClick={() => !saving && onClose()}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-teal-50/75 via-white to-slate-50/80 dark:from-teal-950/40 dark:via-[#111827] dark:to-slate-900 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3
                id="add-custom-engine-title"
                className="text-[15.5px] font-bold text-slate-900 dark:text-white truncate"
              >
                {isEditing ? 'AI ইঞ্জিন সম্পাদনা' : 'নতুন AI ইঞ্জিন যোগ করুন'}
              </h3>
              <p className="text-[12px] text-slate-600 dark:text-slate-400 truncate">
                API কী সংরক্ষণের পর শুধুমাত্র শেষ ৪ অক্ষর দেখানো হবে
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="বন্ধ করুন"
            disabled={saving}
            onClick={onClose}
            className="w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-[13px] font-medium text-rose-700 dark:text-rose-300 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* 1. Engine Name */}
          <div>
            <label
              htmlFor="custom-engine-name-input"
              className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
            >
              ইঞ্জিনের নাম <span className="text-rose-600">*</span>
            </label>
            <input
              id="custom-engine-name-input"
              type="text"
              required
              data-testid="custom-engine-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="যেমন: মেসেঞ্জার ফাস্ট Gemini বা সেলস OpenAI"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[14px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
            />
          </div>

          {/* 2. Provider Selector */}
          <div>
            <span className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200 mb-2">
              প্রোভাইডার ধরন
            </span>
            <div
              role="radiogroup"
              aria-label="প্রোভাইডার ধরন"
              className="grid grid-cols-1 sm:grid-cols-2 gap-2"
            >
              {CUSTOM_PROVIDER_OPTIONS.map((opt) => {
                const selected = providerType === opt.type;
                return (
                  <button
                    key={opt.type}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    data-testid={`custom-provider-option-${opt.type}`}
                    onClick={() => handleSelectProvider(opt.type)}
                    className={`p-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-all cursor-pointer ${
                      selected
                        ? 'border-[#0F766E] bg-teal-50/70 dark:bg-teal-950/40 ring-1 ring-[#0F766E]/30'
                        : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0B1120] hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    <IntegrationLogo id={PROVIDER_LOGO_ID[opt.type]} size="xs" />
                    <div className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                        {opt.labelBn}
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate font-mono">
                        {opt.defaultModel}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Model */}
          <div>
            <label
              htmlFor="custom-engine-model-input"
              className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
            >
              মডেল
            </label>
            <input
              id="custom-engine-model-input"
              type="text"
              data-testid="custom-engine-model-input"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={activeMeta.defaultModel}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[13.5px] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
            />
            <div className="flex flex-wrap gap-1.5 mt-2">
              {activeMeta.models.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModel(m)}
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] font-mono border cursor-pointer transition-colors ${
                    model === m
                      ? 'bg-[#0F766E] border-[#0F766E] text-white'
                      : 'bg-slate-50 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-[#0F766E]/50'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {/* 4. Custom Endpoint (if custom provider) */}
          {activeMeta.needsEndpoint && (
            <div>
              <label
                htmlFor="custom-engine-endpoint-input"
                className="block text-[13px] font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                Custom API Endpoint URL <span className="text-rose-600">*</span>
              </label>
              <input
                id="custom-engine-endpoint-input"
                type="url"
                data-testid="custom-engine-endpoint-input"
                value={customApiEndpoint}
                onChange={(e) => setCustomApiEndpoint(e.target.value)}
                placeholder="https://api.example.com/v1"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[13.5px] font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
            </div>
          )}

          {/* 5. API Key (Masked last 4 only after save!) */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label
                htmlFor="custom-engine-apikey-input"
                className="text-[13px] font-semibold text-slate-800 dark:text-slate-200"
              >
                API কী {!isEditing && <span className="text-rose-600">*</span>}
              </label>
              {existingMaskedLast4 && (
                <span className="inline-flex items-center gap-1 text-[12px] font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  সংরক্ষিত: {existingMaskedLast4}
                </span>
              )}
            </div>

            <div className="relative">
              <input
                id="custom-engine-apikey-input"
                type={showKey ? 'text' : 'password'}
                autoComplete="new-password"
                data-testid="custom-engine-apikey-input"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  existingMaskedLast4
                    ? `নতুন কী দিলে আগেরটি বদলাবে (বর্তমান ${existingMaskedLast4})`
                    : activeMeta.keyHintBn
                }
                className="w-full min-h-[42px] pl-3.5 pr-11 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[13.5px] font-mono text-slate-900 dark:text-slate-100 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
              <button
                type="button"
                aria-label={showKey ? 'API কী লুকান' : 'API কী দেখুন'}
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1.5">
              সেভ করার পর সম্পূর্ণ কী কখনোই প্রদর্শিত হবে না — শুধুমাত্র শেষ ৪টি অক্ষর (যেমন ••••1234) দেখা যাবে।
            </p>
          </div>

          {/* 6. Inline Connection Test + ON/OFF */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-[#0B1120]/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <label className="inline-flex items-center gap-2.5 cursor-pointer">
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  data-testid="custom-engine-enabled-switch"
                  onClick={() => setEnabled((v) => !v)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    enabled ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      enabled ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
                <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                  ইঞ্জিন অবস্থা: {enabled ? 'চালু (ON)' : 'বন্ধ (OFF)'}
                </span>
              </label>

              <button
                type="button"
                disabled={testing || saving}
                data-testid="custom-engine-test-btn"
                onClick={() => void handleRunTest()}
                className="min-h-[36px] px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {testing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
                ) : (
                  <Wifi className="w-3.5 h-3.5 text-[#0F766E] dark:text-teal-400" />
                )}
                <span>কানেকশন টেস্ট</span>
              </button>
            </div>

            {testResult && (
              <div
                data-testid="custom-engine-test-result"
                className={`rounded-lg px-3 py-2 text-[12.5px] font-medium flex items-start gap-2 ${
                  testResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800'
                }`}
              >
                {testResult.ok ? (
                  <Check className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="break-words">
                  {testResult.message}
                  {typeof testResult.latencyMs === 'number' && testResult.latencyMs > 0
                    ? ` (${testResult.latencyMs}ms)`
                    : ''}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#0B1120]/90 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[13.5px] font-semibold cursor-pointer disabled:opacity-50"
          >
            বাতিল
          </button>
          <button
            type="submit"
            disabled={saving}
            data-testid="custom-engine-save-btn"
            className="min-h-[40px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isEditing ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
