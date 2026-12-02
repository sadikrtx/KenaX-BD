import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Wrench,
  CheckCircle2,
  AlertTriangle,
  Eye,
  Save,
  ChevronDown,
  ChevronUp,
  Monitor,
  Smartphone,
  Calendar,
  X,
  Phone,
  MessageCircle,
  Lock,
  PowerOff,
  Users,
  ShoppingBag,
} from 'lucide-react';
import type {
  MaintenanceModeSettings,
  MaintenanceOperatingMode,
  Order,
  SiteSettings,
  StaffUser,
  UserRole,
} from '../../types/index.ts';
import { saveSettingsToDB } from '../../lib/firebase.ts';
import { MaintenanceModal } from '../MaintenanceModal.tsx';
import {
  MAINTENANCE_READY_SENTENCES,
  ONE_TAP_DURATION_OPTIONS,
  computeOneTapDurationEndIso,
  migrateMaintenanceSettings,
  formatMaintenanceBanglaDateTime,
  toBanglaDigits,
  countRealPendingOrders,
  formatPendingOrderWarningBn,
  getMaintenanceStoreProfileContact,
  type OneTapDurationKey,
} from '../../utils/maintenanceEngine.ts';

interface AdminMaintenanceSettingsProps {
  settings: SiteSettings;
  orders?: Order[];
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  currentUserRole?: UserRole;
  currentStaff?: StaffUser | null;
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: {
      before?: Record<string, any> | string | number | boolean | null;
      after?: Record<string, any> | string | number | boolean | null;
      entityType?: string;
      entityId?: string;
      entityLabel?: string;
    }
  ) => void;
}

function isoToDatetimeLocalValue(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

function datetimeLocalToIso(localVal: string): string {
  if (!localVal) return '';
  try {
    const d = new Date(localVal);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString();
  } catch {
    return '';
  }
}

export const AdminMaintenanceSettings: React.FC<AdminMaintenanceSettingsProps> = ({
  settings,
  orders = [],
  onUpdateSettings,
  currentUserRole = 'admin',
  currentStaff,
  onRecordAuditLog,
}) => {
  const isSuperAdmin =
    currentUserRole === 'super_admin' ||
    currentStaff?.role === 'super_admin';

  const migrated = useMemo(
    () => migrateMaintenanceSettings(settings.maintenanceMode),
    [settings.maintenanceMode]
  );

  const initial = migrated.after;

  const [enabled, setEnabled] = useState<boolean>(Boolean(initial.enabled));
  const [mode, setMode] = useState<MaintenanceOperatingMode>(
    initial.mode === 'order_only' ? 'order_only' : 'full'
  );
  const [title, setTitle] = useState<string>(initial.title || '');
  const [message, setMessage] = useState<string>(
    initial.message || initial.bengaliMessage || ''
  );
  const [isSuggestedText, setIsSuggestedText] = useState<boolean>(
    Boolean(initial.isSuggestedText)
  );
  const [expectedReturnAt, setExpectedReturnAt] = useState<string>(
    initial.expectedReturnAt || ''
  );
  const [scheduleStart, setScheduleStart] = useState<string>(
    initial.scheduleStart || ''
  );
  const [scheduleEnd, setScheduleEnd] = useState<string>(
    initial.scheduleEnd || ''
  );
  const [selectedDurationChip, setSelectedDurationChip] =
    useState<OneTapDurationKey | null>(null);

  // AA1: Scheduling and preview folded under an "আরও" expander
  const [showMoreExpanded, setShowMoreExpanded] = useState<boolean>(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>(
    'desktop'
  );

  // Turn-ON confirmation dialog with thumbnail + AA5 real Pending orders count
  const [showTurnOnConfirm, setShowTurnOnConfirm] = useState<boolean>(false);

  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [returnTimeError, setReturnTimeError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Sync local state when external settings change (e.g., auto-schedule turn on/off)
  useEffect(() => {
    setEnabled(Boolean(initial.enabled));
    setMode(initial.mode === 'order_only' ? 'order_only' : 'full');
    setTitle(initial.title || '');
    setMessage(initial.message || initial.bengaliMessage || '');
    setIsSuggestedText(Boolean(initial.isSuggestedText));
    setExpectedReturnAt(initial.expectedReturnAt || '');
    setScheduleStart(initial.scheduleStart || '');
    setScheduleEnd(initial.scheduleEnd || '');
  }, [
    initial.enabled,
    initial.mode,
    initial.title,
    initial.message,
    initial.bengaliMessage,
    initial.isSuggestedText,
    initial.expectedReturnAt,
    initial.scheduleStart,
    initial.scheduleEnd,
  ]);

  const realPendingOrdersCount = useMemo(
    () => countRealPendingOrders(orders),
    [orders]
  );

  const storeProfileContact = useMemo(
    () => getMaintenanceStoreProfileContact(settings),
    [settings]
  );

  const hasValidReturnTime = useCallback(
    (ret?: string, end?: string) => {
      const r = String(ret ?? expectedReturnAt ?? '').trim();
      const s = String(end ?? scheduleEnd ?? '').trim();
      const rValid = Boolean(r && !Number.isNaN(Date.parse(r)));
      const sValid = Boolean(s && !Number.isNaN(Date.parse(s)));
      return rValid || sValid;
    },
    [expectedReturnAt, scheduleEnd]
  );

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ type, text });
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 3800);
  };

  if (!isSuperAdmin) {
    return (
      <div className="p-8 rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] text-center max-w-lg mx-auto my-6 space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h3 className="text-base font-bold text-slate-900">
          শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত
        </h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          সিস্টেম মেইনটেনেন্স নিয়ন্ত্রণ শুধুমাত্র সুপার অ্যাডমিন ব্যবহার করতে পারবেন।
        </p>
      </div>
    );
  }

  const persistMaintenancePayload = async (
    nextEnabled: boolean,
    overrides?: Partial<MaintenanceModeSettings>,
    reasonLabel?: string
  ) => {
    setIsSaving(true);
    try {
      const prevEnabled = Boolean(settings.maintenanceMode?.enabled);
      const staffIdentity =
        currentStaff?.name?.trim() ||
        currentStaff?.email?.trim() ||
        'সুপার অ্যাডমিন';
      const nowIso = new Date().toISOString();

      // When turning ON: record activatedAt & activatedBy, reset currentSessionVisitCount to 0
      // When turning OFF from ON: carry currentSessionVisitCount over into lastSessionVisitCount
      const nextRet =
        overrides?.expectedReturnAt !== undefined
          ? overrides.expectedReturnAt
          : expectedReturnAt;
      const nextEnd =
        overrides?.scheduleEnd !== undefined
          ? overrides.scheduleEnd
          : scheduleEnd;

      if (nextEnabled) {
        const retValid = Boolean(String(nextRet || '').trim() && !Number.isNaN(Date.parse(String(nextRet))));
        const endValid = Boolean(String(nextEnd || '').trim() && !Number.isNaN(Date.parse(String(nextEnd))));
        if (!retValid && !endValid) {
          setReturnTimeError(
            'মেইনটেনেন্স চালু করার আগে অবশ্যই ফেরার সময় ("আশা করা যায় ফিরবে" বা সময়সীমা) নির্ধারণ করুন।'
          );
          showToast('মেইনটেনেন্স চালু করতে ফেরার সময় নির্ধারণ করুন', 'error');
          setIsSaving(false);
          return;
        }
      }

      const prevCurrentVisits =
        typeof settings.maintenanceMode?.currentSessionVisitCount === 'number'
          ? settings.maintenanceMode.currentSessionVisitCount
          : 0;
      const prevLastVisits = settings.maintenanceMode?.lastSessionVisitCount;

      const cleanTitle =
        (overrides?.title ?? title).trim() ||
        'দোকানে কিছুক্ষণ রক্ষণাবেক্ষণের কাজ চলছে';
      const cleanMessage =
        (overrides?.message ?? message).trim() ||
        'আপনাদের আরও ভালো অভিজ্ঞতা দিতে আমরা দোকানে সংক্ষিপ্ত কাজ করছি। খুব শীঘ্রই আমরা আবার ফিরছি — আমাদের সাথে থাকার জন্য ধন্যবাদ।';

      const payload: MaintenanceModeSettings = {
        enabled: nextEnabled,
        mode: overrides?.mode ?? mode,
        title: cleanTitle,
        message: cleanMessage,
        bengaliMessage: cleanMessage,
        isSuggestedText:
          overrides?.isSuggestedText !== undefined
            ? overrides.isSuggestedText
            : isSuggestedText,
        expectedReturnAt:
          overrides?.expectedReturnAt !== undefined
            ? overrides.expectedReturnAt
            : expectedReturnAt,
        scheduleStart:
          overrides?.scheduleStart !== undefined
            ? overrides.scheduleStart
            : scheduleStart,
        scheduleEnd:
          overrides?.scheduleEnd !== undefined
            ? overrides.scheduleEnd
            : scheduleEnd,
        activatedAt: nextEnabled
          ? prevEnabled && settings.maintenanceMode?.activatedAt
            ? settings.maintenanceMode.activatedAt
            : nowIso
          : settings.maintenanceMode?.activatedAt,
        activatedBy: nextEnabled
          ? prevEnabled && settings.maintenanceMode?.activatedBy
            ? settings.maintenanceMode.activatedBy
            : staffIdentity
          : settings.maintenanceMode?.activatedBy,
        currentSessionVisitCount: nextEnabled
          ? prevEnabled
            ? prevCurrentVisits
            : 0
          : 0,
        lastSessionVisitCount:
          !nextEnabled && prevEnabled
            ? prevCurrentVisits
            : prevLastVisits,
        allowStaffBypass: true,
      };

      await saveSettingsToDB({ maintenanceMode: payload });
      await onUpdateSettings({ maintenanceMode: payload });
      setEnabled(nextEnabled);

      // Every on/off or update writes an Activity Log entry
      if (onRecordAuditLog) {
        const toggled = prevEnabled !== nextEnabled;
        const modeLabelBn =
          payload.mode === 'order_only' ? 'শুধু অর্ডার বন্ধ' : 'পূর্ণ বন্ধ';
        onRecordAuditLog(
          toggled
            ? nextEnabled
              ? 'Maintenance Mode Enabled'
              : 'Maintenance Mode Disabled'
            : 'Maintenance Settings Updated',
          'Maintenance',
          'system-maintenance',
          toggled
            ? `সিস্টেম মেইনটেনেন্স ${prevEnabled ? 'চালু' : 'বন্ধ'} → ${
                nextEnabled ? 'চালু' : 'বন্ধ'
              } (${modeLabelBn})${reasonLabel ? ` · ${reasonLabel}` : ''}`
            : `সিস্টেম মেইনটেনেন্স সেটিংস হালনাগাদ (${
                nextEnabled ? 'চালু' : 'বন্ধ'
              } · ${modeLabelBn})`,
          {
            before: {
              enabled: prevEnabled,
              mode: settings.maintenanceMode?.mode || 'full',
              title: settings.maintenanceMode?.title || '',
              scheduleStart: settings.maintenanceMode?.scheduleStart || '',
              scheduleEnd: settings.maintenanceMode?.scheduleEnd || '',
            },
            after: {
              enabled: nextEnabled,
              mode: payload.mode,
              title: payload.title,
              scheduleStart: payload.scheduleStart,
              scheduleEnd: payload.scheduleEnd,
            },
            entityType: 'maintenance',
            entityId: 'system-maintenance',
            entityLabel: 'সিস্টেম মেইনটেনেন্স',
          }
        );
      }

      showToast(
        nextEnabled
          ? 'মেইনটেনেন্স চালু হয়েছে'
          : 'মেইনটেনেন্স বন্ধ — দোকান সবার জন্য খোলা'
      );
    } catch {
      showToast('সেটিংস সংরক্ষণ করা যায়নি, আবার চেষ্টা করুন', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Switch handler: Turning ON requires return time and shows confirmation with thumbnail + AA5 pending order warning
  const handleToggleSwitchClick = () => {
    if (!enabled) {
      if (!hasValidReturnTime()) {
        setReturnTimeError(
          'মেইনটেনেন্স চালু করার আগে অবশ্যই ফেরার সময় ("আশা করা যায় ফিরবে" বা সময়সীমা) নির্ধারণ করুন।'
        );
        showToast('মেইনটেনেন্স চালু করতে ফেরার সময় নির্ধারণ করুন', 'error');
        return;
      }
      setReturnTimeError(null);
      setShowTurnOnConfirm(true);
    } else {
      setReturnTimeError(null);
      persistMaintenancePayload(
        false,
        { scheduleEnd: '' },
        'ম্যানুয়ালি বন্ধ করা হয়েছে'
      );
      setSelectedDurationChip(null);
      setScheduleEnd('');
    }
  };

  // AA2. One-Tap Duration chip handler (sets scheduleEnd — one mechanism, no second timer)
  const handleSelectOneTapDuration = (key: OneTapDurationKey) => {
    const endIso = computeOneTapDurationEndIso(key, new Date());
    setSelectedDurationChip(key);
    setScheduleEnd(endIso);
    setExpectedReturnAt(endIso);
    setReturnTimeError(null);
  };

  // AA3. Ready Sentences handler
  const handleSelectReadySentence = (
    presetTitle: string,
    presetMessage: string
  ) => {
    setTitle(presetTitle);
    setMessage(presetMessage);
    setIsSuggestedText(false);
  };

  // Cancel scheduled window
  const handleCancelSchedule = async () => {
    setScheduleStart('');
    setScheduleEnd('');
    setSelectedDurationChip(null);
    await persistMaintenancePayload(
      enabled,
      { scheduleStart: '', scheduleEnd: '' },
      'নির্ধারিত সময়সূচি বাতিল করা হয়েছে'
    );
    showToast('নির্ধারিত সময়সূচি বাতিল করা হয়েছে');
  };

  const storedActivatedAt = settings.maintenanceMode?.activatedAt;
  const storedActivatedBy = settings.maintenanceMode?.activatedBy;
  const lastVisitCount = settings.maintenanceMode?.lastSessionVisitCount;
  const currentVisitCount =
    settings.maintenanceMode?.currentSessionVisitCount || 0;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-16">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          className={`fixed top-5 right-5 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-bold ${
            toastMessage.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-[#0F766E] border-teal-800 text-white'
          }`}
        >
          {toastMessage.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toastMessage.text}</span>
        </div>
      )}

      {/* Page Heading (No subtitles anywhere per §1 & §3) */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            সিস্টেম মেইনটেনেন্স
          </h1>
        </div>
      </div>

      {/* AA1. ONE MAIN CARD: Status, Switch, Mode, Message — with Scheduling & Preview folded under "আরও" */}
      <div
        data-testid="system-maintenance-main-card"
        className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden"
      >
        {/* 1. STATUS BANNER & SWITCH AT TOP */}
        <div
          className={`p-5 sm:p-6 border-b transition-colors ${
            enabled
              ? 'bg-[#FFF9EC] border-[#F2A007]/40'
              : 'bg-teal-50/40 border-slate-200'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`w-3 h-3 rounded-full shrink-0 ${
                    enabled ? 'bg-[#F2A007] animate-pulse' : 'bg-[#0F766E]'
                  }`}
                />
                <h2
                  data-testid="maintenance-honest-status-heading"
                  className="text-lg sm:text-xl font-extrabold text-slate-900"
                >
                  {enabled
                    ? 'মেইনটেনেন্স চালু আছে'
                    : 'মেইনটেনেন্স বন্ধ — দোকান সবার জন্য খোলা'}
                </h2>
                {enabled && (
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#F2A007] text-slate-950 text-xs font-extrabold">
                    {mode === 'order_only' ? 'শুধু অর্ডার বন্ধ' : 'পূর্ণ বন্ধ'}
                  </span>
                )}
              </div>

              {/* Since-when and who turned it on (strictly from the stored record; never invented) */}
              {enabled && (storedActivatedAt || storedActivatedBy) && (
                <p
                  data-testid="maintenance-activated-record"
                  className="text-xs font-semibold text-amber-950 flex flex-wrap items-center gap-x-3 gap-y-1"
                >
                  {storedActivatedAt && (
                    <span>
                      শুরু হয়েছে: {formatMaintenanceBanglaDateTime(storedActivatedAt)}
                    </span>
                  )}
                  {storedActivatedBy && (
                    <span>চালু করেছেন: {storedActivatedBy}</span>
                  )}
                </p>
              )}

              {/* AA6. VISIT COUNTER: shown while active and afterwards ("গতবার M জন এসে এই পেজ দেখেছেন") */}
              <div className="flex flex-wrap items-center gap-3 pt-0.5">
                {enabled && (
                  <span
                    data-testid="maintenance-current-visit-counter"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E]"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      এই সেশনে {toBanglaDigits(currentVisitCount)} জন ভিজিটর পেজটি দেখেছেন
                    </span>
                  </span>
                )}
                {!enabled && typeof lastVisitCount === 'number' && (
                  <span
                    data-testid="maintenance-last-visit-counter"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 bg-white px-2.5 py-1 rounded-lg border border-slate-200"
                  >
                    <Users className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>
                      গতবার {toBanglaDigits(lastVisitCount)} জন এসে এই পেজ দেখেছেন
                    </span>
                  </span>
                )}
              </div>

              {/* Plain schedule summary if a schedule is currently active */}
              {(scheduleStart || scheduleEnd) && (
                <div
                  data-testid="maintenance-active-schedule-summary"
                  className="mt-2 inline-flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-amber-300 text-xs font-bold text-amber-950"
                >
                  <Calendar className="w-3.5 h-3.5 text-[#F2A007]" />
                  <span>
                    নির্ধারিত সময়:{' '}
                    {scheduleStart
                      ? `${formatMaintenanceBanglaDateTime(scheduleStart)} থেকে `
                      : ''}
                    {scheduleEnd
                      ? `${formatMaintenanceBanglaDateTime(scheduleEnd)} পর্যন্ত`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelSchedule}
                    className="ml-1 px-2 py-0.5 rounded-md bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-bold cursor-pointer"
                  >
                    বাতিল করুন
                  </button>
                </div>
              )}
            </div>

            {/* One Clear Switch */}
            <div className="shrink-0">
              <button
                type="button"
                role="switch"
                aria-checked={enabled}
                data-testid="maintenance-master-switch"
                disabled={isSaving}
                onClick={handleToggleSwitchClick}
                className={`w-full sm:w-auto inline-flex items-center justify-center gap-3 px-5 py-3 rounded-xl font-extrabold text-sm transition-all cursor-pointer shadow-xs min-h-[46px] ${
                  enabled
                    ? 'bg-red-600 hover:bg-red-700 text-white'
                    : 'bg-[#0F766E] hover:bg-teal-800 text-white'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full border-2 border-white ${
                    enabled ? 'bg-[#F2A007]' : 'bg-transparent'
                  }`}
                />
                <span>
                  {enabled ? 'মেইনটেনেন্স বন্ধ করুন' : 'মেইনটেনেন্স চালু করুন'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* MAIN BODY: Mode Choice, AA2 One-Tap Durations, AA3 Ready Sentences, Message Editor */}
        <div className="p-5 sm:p-6 space-y-6">
          {/* 2. MODE CHOICE: Clean Icon + Label Cards (NO letter markers, NO subtitles) */}
          <div className="space-y-2.5">
            <label className="block text-sm font-bold text-slate-900">
              মেইনটেনেন্স মোড
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                data-testid="maintenance-mode-full"
                onClick={() => setMode('full')}
                className={`min-h-[56px] p-4 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  mode === 'full'
                    ? 'border-[#0F766E] bg-teal-50/60'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      mode === 'full'
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <PowerOff className="w-4 h-4" />
                  </span>
                  <span className="text-sm font-extrabold text-slate-900 truncate">
                    পূর্ণ বন্ধ
                  </span>
                </div>
                <span
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    mode === 'full'
                      ? 'border-[#0F766E] bg-[#0F766E] text-white'
                      : 'border-slate-300'
                  }`}
                >
                  {mode === 'full' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </span>
              </button>

              <button
                type="button"
                data-testid="maintenance-mode-order-only"
                onClick={() => setMode('order_only')}
                className={`min-h-[56px] p-4 rounded-xl border-2 text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  mode === 'order_only'
                    ? 'border-[#0F766E] bg-teal-50/60'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      mode === 'order_only'
                        ? 'bg-[#0F766E] text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <ShoppingBag className="w-4 h-4" />
                  </span>
                  <span className="text-sm font-extrabold text-slate-900 truncate">
                    শুধু অর্ডার বন্ধ
                  </span>
                </div>
                <span
                  className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    mode === 'order_only'
                      ? 'border-[#0F766E] bg-[#0F766E] text-white'
                      : 'border-slate-300'
                  }`}
                >
                  {mode === 'order_only' && (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* ONE-TAP DURATIONS */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-sm font-bold text-slate-900">
                সময়সীমা
              </label>
              {scheduleEnd && (
                <span className="text-xs font-bold text-[#0F766E]">
                  স্বয়ংক্রিয়ভাবে বন্ধ হবে: {formatMaintenanceBanglaDateTime(scheduleEnd)}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ONE_TAP_DURATION_OPTIONS.map((opt) => {
                const isSelected = selectedDurationChip === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`duration-chip-${opt.key}`}
                    onClick={() => handleSelectOneTapDuration(opt.key)}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#0F766E] border-[#0F766E] text-white'
                        : 'bg-[#FFF9EC] border-amber-200 hover:border-[#F2A007] text-amber-950'
                    }`}
                  >
                    {opt.labelBn}
                  </button>
                );
              })}
              {scheduleEnd && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDurationChip(null);
                    setScheduleEnd('');
                    setExpectedReturnAt('');
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-600 cursor-pointer"
                >
                  সময় সীমা সরান
                </button>
              )}
            </div>
          </div>

          {/* 3. MESSAGE EDITOR + READY SENTENCES */}
          <div className="space-y-4 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">
                গ্রাহকের জন্য বার্তা
              </span>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-bold text-slate-600 block">
                রেডি বাক্য
              </span>
              <div className="flex flex-wrap gap-2">
                {MAINTENANCE_READY_SENTENCES.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`ready-sentence-${preset.id}`}
                    onClick={() =>
                      handleSelectReadySentence(preset.titleBn, preset.messageBn)
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-[#FFF9EC] hover:border-[#F2A007] text-xs font-bold text-slate-800 transition-colors cursor-pointer text-left"
                  >
                    {preset.chipLabelBn}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {/* শিরোনাম */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  শিরোনাম
                </label>
                <input
                  type="text"
                  data-testid="maintenance-title-input"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setIsSuggestedText(false);
                  }}
                  placeholder="দোকানে কিছুক্ষণ রক্ষণাবেক্ষণের কাজ চলছে"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              {/* বার্তা */}
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1.5">
                  বার্তা
                </label>
                <textarea
                  rows={3}
                  data-testid="maintenance-message-input"
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    setIsSuggestedText(false);
                  }}
                  placeholder="আপনাদের আরও ভালো অভিজ্ঞতা দিতে আমরা দোকানে সংক্ষিপ্ত কাজ করছি..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 leading-relaxed focus:outline-none focus:border-[#0F766E]"
                />
              </div>

              {/* Required when turning ON: "আশা করা যায় ফিরবে" date-time */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1.5">
                    আশা করা যায় ফিরবে <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="datetime-local"
                    data-testid="maintenance-expected-return-input"
                    value={isoToDatetimeLocalValue(expectedReturnAt)}
                    onChange={(e) => {
                      setExpectedReturnAt(datetimeLocalToIso(e.target.value));
                      setReturnTimeError(null);
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl border bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E] ${
                      returnTimeError ? 'border-rose-400 ring-2 ring-rose-100' : 'border-slate-200'
                    }`}
                  />
                  {returnTimeError && (
                    <p
                      data-testid="maintenance-return-time-error"
                      className="mt-1.5 text-xs font-bold text-rose-700"
                    >
                      {returnTimeError}
                    </p>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                  <span className="font-bold text-slate-900 block">
                    যোগাযোগ
                  </span>
                  <div className="flex flex-wrap items-center gap-3 text-slate-600 font-semibold">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-[#0F766E]" />
                      {storeProfileContact.phoneDisplay}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                      {storeProfileContact.whatsappDisplay}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Save Configuration Button */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
            {/* AA1: "আরও" Expander Button for Scheduling & Desktop/Mobile Preview */}
            <button
              type="button"
              data-testid="maintenance-more-expander"
              onClick={() => setShowMoreExpanded((v) => !v)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-bold transition-colors cursor-pointer"
            >
              <span>আরও (নির্ধারিত সময়সূচি ও প্রিভিউ)</span>
              {showMoreExpanded ? (
                <ChevronUp className="w-4 h-4 text-[#0F766E]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#0F766E]" />
              )}
            </button>

            <button
              type="button"
              data-testid="maintenance-save-btn"
              disabled={isSaving}
              onClick={() => persistMaintenancePayload(enabled)}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-teal-800 text-white text-sm font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>পরিবর্তন সংরক্ষণ করুন</span>
            </button>
          </div>

          {/* FOLDED "আরও" SECTION: SCHEDULE + DESKTOP / MOBILE PREVIEW */}
          {showMoreExpanded && (
            <div
              data-testid="maintenance-more-panel"
              className="pt-5 border-t border-slate-200 space-y-6 animate-in fade-in"
            >
              {/* 4. SCHEDULE: Optional start and end date-time */}
              <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#0F766E]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      স্বয়ংক্রিয় সময়সূচি
                    </h3>
                  </div>
                  {(scheduleStart || scheduleEnd) && (
                    <button
                      type="button"
                      onClick={handleCancelSchedule}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>সময়সূচি বাতিল করুন</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      শুরুর তারিখ ও সময়
                    </label>
                    <input
                      type="datetime-local"
                      data-testid="maintenance-schedule-start-input"
                      value={isoToDatetimeLocalValue(scheduleStart)}
                      onChange={(e) =>
                        setScheduleStart(datetimeLocalToIso(e.target.value))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      শেষের তারিখ ও সময়
                    </label>
                    <input
                      type="datetime-local"
                      data-testid="maintenance-schedule-end-input"
                      value={isoToDatetimeLocalValue(scheduleEnd)}
                      onChange={(e) => {
                        const iso = datetimeLocalToIso(e.target.value);
                        setScheduleEnd(iso);
                        if (iso) setReturnTimeError(null);
                        if (iso && !expectedReturnAt) {
                          setExpectedReturnAt(iso);
                        }
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>
                </div>
              </div>

              {/* 5. PREVIEW: ডেস্কটপ / মোবাইল inside this tab before anything goes live */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[#0F766E]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      গ্রাহক পাতা প্রিভিউ ({mode === 'order_only' ? 'শুধু অর্ডার বন্ধ' : 'পূর্ণ বন্ধ'})
                    </h3>
                  </div>

                  <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('desktop')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer min-h-[36px] ${
                        previewViewport === 'desktop'
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>ডেস্কটপ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('mobile')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer min-h-[36px] ${
                        previewViewport === 'mobile'
                          ? 'bg-[#0F766E] text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>মোবাইল (360px)</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200 bg-slate-100 p-2 sm:p-4 flex justify-center overflow-x-auto">
                  <div
                    data-testid={`maintenance-preview-frame-${previewViewport}`}
                    className={`transition-all mx-auto ${
                      previewViewport === 'mobile'
                        ? 'w-full max-w-[360px] rounded-2xl border border-slate-300 shadow-sm overflow-hidden bg-[#FAF6F0]'
                        : 'w-full max-w-3xl'
                    }`}
                  >
                    {mode === 'order_only' ? (
                      <div className="bg-[#FAF6F0] rounded-2xl border border-[#EDE7DD] overflow-hidden p-4 space-y-4">
                        <div className="bg-[#FFF9EC] border border-[#F2A007]/50 rounded-xl px-4 py-2.5 text-xs font-bold text-amber-950 flex flex-wrap items-center justify-between gap-2">
                          <span className="break-words">
                            {title || 'দোকানে কিছুক্ষণ রক্ষণাবেক্ষণের কাজ চলছে'}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-[#F2A007]/20 text-[#9A3412] text-[11px] shrink-0">
                            শুধু অর্ডার বন্ধ
                          </span>
                        </div>
                        <div className="bg-white rounded-xl border border-[#EDE7DD] p-5 text-center space-y-2">
                          <ShoppingBag className="w-6 h-6 text-[#F2A007] mx-auto" />
                          <p className="text-sm font-bold text-[#1B1B1B]">
                            চেকআউট সাময়িকভাবে বন্ধ আছে
                          </p>
                          <p className="text-xs text-[#5C5A57] leading-relaxed break-words">{message}</p>
                        </div>
                      </div>
                    ) : (
                      <MaintenanceModal
                        siteSettings={settings}
                        isPreview={true}
                        previewForceMobile={previewViewport === 'mobile'}
                        previewMaintenanceOverride={{
                          enabled: true,
                          mode,
                          title,
                          message,
                          bengaliMessage: message,
                          expectedReturnAt,
                          scheduleEnd,
                        }}
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* TURN-ON CONFIRMATION DIALOG with Thumbnail + AA5 Real Pending Orders Warning */}
      {showTurnOnConfirm && (
        <div
          data-testid="maintenance-turn-on-confirm-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-[#F2A007] flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                  মেইনটেনেন্স চালু করার নিশ্চিতকরণ
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowTurnOnConfirm(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* AA5. PENDING-ORDER WARNING ("এখন N টি Pending অর্ডার আছে") */}
            <div
              data-testid="maintenance-pending-orders-warning"
              className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/60 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5">
                <ShoppingBag className="w-4 h-4 text-[#F2A007] shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold text-amber-950">
                  {formatPendingOrderWarningBn(realPendingOrdersCount)}
                </span>
              </div>
              <span className="px-2.5 py-0.5 rounded-md bg-white border border-amber-200 text-xs font-bold text-[#0F766E]">
                মোড: {mode === 'order_only' ? 'শুধু অর্ডার বন্ধ' : 'পূর্ণ বন্ধ'}
              </span>
            </div>

            <div className="space-y-1.5">
              <div
                data-testid="maintenance-confirm-thumbnail"
                className="rounded-2xl border border-slate-200 overflow-hidden bg-[#FAF6F0]"
              >
                <MaintenanceModal
                  siteSettings={settings}
                  isPreview={true}
                  isThumbnail={true}
                  previewMaintenanceOverride={{
                    enabled: true,
                    mode,
                    title,
                    message,
                    bengaliMessage: message,
                    expectedReturnAt,
                    scheduleEnd,
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowTurnOnConfirm(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="maintenance-confirm-turn-on-btn"
                disabled={isSaving || !hasValidReturnTime()}
                onClick={async () => {
                  if (!hasValidReturnTime()) {
                    setShowTurnOnConfirm(false);
                    setReturnTimeError(
                      'মেইনটেনেন্স চালু করার আগে অবশ্যই ফেরার সময় ("আশা করা যায় ফিরবে" বা সময়সীমা) নির্ধারণ করুন।'
                    );
                    return;
                  }
                  setShowTurnOnConfirm(false);
                  await persistMaintenancePayload(
                    true,
                    undefined,
                    'অ্যাডমিন নিশ্চিতকরণের মাধ্যমে চালু করা হয়েছে'
                  );
                }}
                className="px-5 py-2.5 rounded-xl bg-[#0F766E] hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer shadow-xs"
              >
                হ্যাঁ, মেইনটেনেন্স চালু করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
