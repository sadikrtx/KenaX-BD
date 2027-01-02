import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Eye,
  EyeOff,
  Loader2,
  PlugZap,
  ScanSearch,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteAiEngineConnection,
  PHOTO_VISION_KEY_SLOT,
  saveAiAssistantProviderKey,
  testAiAssistantConnection,
  type AiProviderKeyStatus,
} from '../../../lib/chatBotApiClient';
import { toBanglaDigits } from '../../../utils/formatters';

interface PhotoVisionKeySectionProps {
  keyStatus?: AiProviderKeyStatus | null;
  loading?: boolean;
  onRefreshStatus?: () => Promise<void>;
}

const PHOTO_VISION_MODEL = 'gemini-4-hydrogen';

export const PhotoVisionKeySection: React.FC<PhotoVisionKeySectionProps> = ({
  keyStatus,
  loading = false,
  onRefreshStatus,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Local mirror synced from server keyStatus so save/delete reflect immediately even before parent refresh resolves
  const [localStatus, setLocalStatus] = useState<{
    hasKey: boolean;
    maskedKey: string;
    updatedAt?: string;
  } | null>(null);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
    latencyMs?: number;
  } | null>(null);
  const [confirmMode, setConfirmMode] = useState<'replace' | 'delete' | null>(null);

  useEffect(() => {
    setLocalStatus(null);
  }, [keyStatus?.configured, keyStatus?.hasKey, keyStatus?.maskedKey, keyStatus?.updatedAt]);

  const serverHasKey = Boolean(keyStatus?.hasKey || keyStatus?.configured);
  const serverMaskedKey = String(keyStatus?.maskedKey || '').trim();
  const serverUpdatedAt = keyStatus?.updatedAt;

  const hasSavedKey = localStatus ? localStatus.hasKey : serverHasKey;
  const maskedKey = localStatus ? localStatus.maskedKey : serverMaskedKey;
  const updatedAt = localStatus ? localStatus.updatedAt : serverUpdatedAt;

  const trimmedInput = apiKeyInput.trim();
  const busy = saving || testing || deleting;

  const formattedUpdatedDate = (() => {
    if (!updatedAt) return '';
    const d = new Date(updatedAt);
    if (Number.isNaN(d.getTime())) return '';
    try {
      return d.toLocaleString('bn-BD', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  })();

  const executeSave = async () => {
    if (!trimmedInput || busy) return;
    if (trimmedInput.length < 8) {
      setNotice({ type: 'err', text: 'সঠিক API কী লিখুন (কমপক্ষে ৮ অক্ষর)' });
      setConfirmMode(null);
      return;
    }

    setSaving(true);
    setNotice(null);
    setTestResult(null);
    try {
      const res = await saveAiAssistantProviderKey({
        provider: PHOTO_VISION_KEY_SLOT,
        model: PHOTO_VISION_MODEL,
        apiKey: trimmedInput,
      });

      if (!res.ok || !res.configured) {
        setNotice({
          type: 'err',
          text: res.error || 'ছবি চেনার কী সংরক্ষণ করা যায়নি',
        });
        return;
      }

      const safeMasked = String(res.maskedKey || '').trim() || '••••';
      setLocalStatus({
        hasKey: true,
        maskedKey: safeMasked,
        updatedAt: res.updatedAt || new Date().toISOString(),
      });
      setApiKeyInput('');
      setShowKey(false);
      setNotice({
        type: 'ok',
        text: 'ছবি চেনার কী নিরাপদে সংরক্ষিত হয়েছে — reply ইঞ্জিনে কোনো প্রভাব পড়েনি।',
      });
      if (onRefreshStatus) {
        await onRefreshStatus().catch(() => {});
      }
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'ছবি চেনার কী সংরক্ষণ করা যায়নি',
      });
    } finally {
      setSaving(false);
      setConfirmMode(null);
    }
  };

  const handleSaveClick = () => {
    if (!trimmedInput) {
      setNotice({ type: 'err', text: 'সংরক্ষণের আগে API কী লিখুন' });
      return;
    }
    if (trimmedInput.length < 8) {
      setNotice({ type: 'err', text: 'সঠিক API কী লিখুন (কমপক্ষে ৮ অক্ষর)' });
      return;
    }
    if (hasSavedKey) {
      setConfirmMode('replace');
      return;
    }
    void executeSave();
  };

  const handleTestConnection = async () => {
    if (busy) return;
    if (!trimmedInput && !hasSavedKey) {
      setTestResult({ ok: false, text: 'ছবি চেনার কী দেওয়া হয়নি' });
      return;
    }

    setTesting(true);
    setNotice(null);
    setTestResult(null);
    try {
      const res = await testAiAssistantConnection({
        provider: PHOTO_VISION_KEY_SLOT,
        model: PHOTO_VISION_MODEL,
        ...(trimmedInput ? { apiKey: trimmedInput } : {}),
      });
      setTestResult({
        ok: Boolean(res.ok),
        text: res.ok
          ? res.message || 'ছবি চেনার কী সফলভাবে কাজ করছে'
          : res.message || 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে',
        latencyMs: res.latencyMs,
      });
    } catch (err: any) {
      setTestResult({
        ok: false,
        text: err?.message || 'সংযোগ পরীক্ষা ব্যর্থ হয়েছে',
      });
    } finally {
      setTesting(false);
    }
  };

  const executeDelete = async () => {
    if (busy) return;
    setDeleting(true);
    setNotice(null);
    setTestResult(null);
    try {
      const res = await deleteAiEngineConnection(PHOTO_VISION_KEY_SLOT);
      if (!res.ok) {
        setNotice({
          type: 'err',
          text: res.error || 'ছবি চেনার কী মুছে ফেলা যায়নি',
        });
        return;
      }
      setLocalStatus({
        hasKey: false,
        maskedKey: '',
        updatedAt: undefined,
      });
      setApiKeyInput('');
      setShowKey(false);
      setNotice({
        type: 'ok',
        text: 'ছবি চেনার কী মুছে ফেলা হয়েছে।',
      });
      if (onRefreshStatus) {
        await onRefreshStatus().catch(() => {});
      }
    } catch (err: any) {
      setNotice({
        type: 'err',
        text: err?.message || 'ছবি চেনার কী মুছে ফেলা যায়নি',
      });
    } finally {
      setDeleting(false);
      setConfirmMode(null);
    }
  };

  return (
    <section
      aria-label="ছবি চেনার কী"
      data-testid="photo-vision-key-section"
      className="space-y-2.5"
    >
      <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/80 dark:border-teal-800/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
              <ScanSearch className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-semibold text-slate-900 dark:text-white leading-[1.35]">
                ছবি চেনার কী
              </h2>
              <p className="mt-0.5 text-[13px] text-slate-600 dark:text-slate-400 leading-[1.45]">
                শুধু customer ছবি পাঠালে product চিনতে ব্যবহার হবে, reply-তে না
              </p>
            </div>
          </div>

          <div className="pl-12 sm:pl-0 shrink-0">
            {loading && !localStatus && !keyStatus ? (
              <span className="text-[12.5px] text-slate-400">লোড হচ্ছে...</span>
            ) : hasSavedKey ? (
              <span
                data-testid="photo-vision-status-badge"
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap"
              >
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
                <span>সংরক্ষিত</span>
              </span>
            ) : (
              <span
                data-testid="photo-vision-status-badge"
                className="inline-flex items-center gap-1.5 text-[13px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap"
              >
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                <span>ছবি চেনার কী দেওয়া হয়নি</span>
              </span>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4">
          {hasSavedKey && (
            <div
              data-testid="photo-vision-saved-summary"
              className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-[13px] text-slate-700 dark:text-slate-300">
                  সংরক্ষিত কী:
                </span>
                <span
                  data-testid="photo-vision-masked-value"
                  className="text-[13px] font-mono font-semibold text-slate-900 dark:text-slate-100 break-all"
                >
                  {maskedKey || '••••'}
                </span>
              </div>
              {formattedUpdatedDate && (
                <span className="text-[12px] text-slate-500 dark:text-slate-400 tabular-nums">
                  আপডেট: {formattedUpdatedDate}
                </span>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor="photo-vision-key-input"
              className="block text-[13px] font-medium text-slate-700 dark:text-slate-200 leading-[1.45] mb-1.5"
            >
              ছবি চেনার API কী
            </label>
            <div className="relative">
              <input
                id="photo-vision-key-input"
                type={showKey ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                data-testid="photo-vision-key-input"
                value={apiKeyInput}
                onChange={(e) => {
                  setApiKeyInput(e.target.value);
                  if (notice) setNotice(null);
                  if (testResult) setTestResult(null);
                }}
                placeholder={
                  hasSavedKey
                    ? `নতুন কী দিতে লিখুন (সংরক্ষিত ${maskedKey || '••••'})`
                    : 'ছবি চেনার API কী দিন'
                }
                disabled={busy}
                className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[14px] text-slate-900 dark:text-slate-100 leading-[1.5] placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 disabled:opacity-60"
              />
              <button
                type="button"
                aria-label={showKey ? 'API কী লুকান' : 'API কী দেখুন'}
                data-testid="photo-vision-key-eye-toggle"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="mt-1.5 text-[12px] text-slate-500 dark:text-slate-400 leading-[1.45]">
              কী শুধু সার্ভারে নিরাপদে সংরক্ষিত থাকে — ব্রাউজারে পুরো কী কখনো দেখানো হয় না।
            </p>
          </div>

          {notice && (
            <div
              role="status"
              data-testid="photo-vision-notice"
              className={`rounded-xl border px-3.5 py-2.5 text-[13px] font-medium flex items-start gap-2 ${
                notice.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800/70 dark:text-emerald-300'
                  : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800/70 dark:text-rose-300'
              }`}
            >
              {notice.type === 'ok' ? (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-[1.45]">{notice.text}</span>
            </div>
          )}

          {testResult && (
            <div
              role="status"
              data-testid="photo-vision-test-result"
              className={`rounded-xl border px-3.5 py-2.5 text-[13px] font-medium flex items-start gap-2 ${
                testResult.ok
                  ? 'bg-teal-50 border-teal-200 text-teal-800 dark:bg-teal-950/40 dark:border-teal-800/70 dark:text-teal-300'
                  : 'bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800/70 dark:text-rose-300'
              }`}
            >
              {testResult.ok ? (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-[1.45]">
                {testResult.text}
                {testResult.ok && typeof testResult.latencyMs === 'number'
                  ? ` (${toBanglaDigits(testResult.latencyMs)} ms)`
                  : ''}
              </span>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-1">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <button
                type="button"
                data-testid="photo-vision-save-btn"
                disabled={busy || !trimmedInput}
                onClick={handleSaveClick}
                className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{hasSavedKey ? 'কী পরিবর্তন করুন' : 'সংরক্ষণ করুন'}</span>
              </button>

              <button
                type="button"
                data-testid="photo-vision-test-btn"
                disabled={busy || (!hasSavedKey && !trimmedInput)}
                onClick={() => void handleTestConnection()}
                className="min-h-[44px] sm:min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[13.5px] font-medium inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                {testing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <PlugZap className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                )}
                <span>সংযোগ পরীক্ষা</span>
              </button>
            </div>

            {hasSavedKey && (
              <button
                type="button"
                data-testid="photo-vision-delete-btn"
                disabled={busy}
                onClick={() => setConfirmMode('delete')}
                className="min-h-[44px] sm:min-h-[40px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-transparent hover:bg-rose-50 dark:hover:bg-rose-950/35 text-rose-700 dark:text-rose-400 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span>মুছে ফেলুন</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Confirm Replace / Delete Modal */}
      {confirmMode && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid={`photo-vision-confirm-${confirmMode}`}
          className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4"
          onClick={() => {
            if (!busy) setConfirmMode(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                {confirmMode === 'delete'
                  ? 'ছবি চেনার কী মুছবেন?'
                  : 'ছবি চেনার কী পরিবর্তন করবেন?'}
              </h3>
              <button
                type="button"
                disabled={busy}
                aria-label="বন্ধ করুন"
                onClick={() => setConfirmMode(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-[13.5px] text-slate-600 dark:text-slate-300 leading-[1.55]">
                {confirmMode === 'delete'
                  ? 'এই কী মুছে ফেললে শুধু ছবি চেনার কী সরানো হবে। আপনার অন্যান্য ইঞ্জিন ও Gemini reply কী অপরিবর্তিত থাকবে।'
                  : 'পুরোনো ছবি চেনার কী বদলে নতুন কী সংরক্ষণ করা হবে। আপনার অন্যান্য ইঞ্জিন ও Gemini reply কী অপরিবর্তিত থাকবে।'}
              </p>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmMode(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[13.5px] font-medium cursor-pointer disabled:opacity-45"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  data-testid={`photo-vision-confirm-${confirmMode}-btn`}
                  disabled={busy}
                  onClick={() => {
                    if (confirmMode === 'delete') {
                      void executeDelete();
                    } else {
                      void executeSave();
                    }
                  }}
                  className={`min-h-[40px] px-4 rounded-xl text-white text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 ${
                    confirmMode === 'delete'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-[#0F766E] hover:bg-[#0D625B]'
                  }`}
                >
                  {(saving || deleting) && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{confirmMode === 'delete' ? 'মুছে ফেলুন' : 'পরিবর্তন করুন'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
