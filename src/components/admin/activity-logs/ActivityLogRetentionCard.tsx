import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ActivityLog,
  ActivityLogRetentionDays,
  ActivityLogRetentionSettings,
  StaffUser,
  UserRole,
} from '../../../types';
import {
  deleteActivityLogsFromDB,
  getActivityLogRetentionSettingsFromDB,
  saveActivityLogRetentionSettingsToDB,
} from '../../../lib/firebase';
import {
  buildActivityLogsCsv,
  buildDeletionTombstone,
  computeRetentionCandidates,
  formatCount,
  formatDhakaAbsolute,
  triggerCsvDownload,
} from './activityLogUtils';
import { useLanguage } from '../../../context/LanguageContext';

interface ActivityLogRetentionCardProps {
  logs: ActivityLog[];
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  onLogsDeleted: (deletedIds: string[], tombstone: ActivityLog) => void;
}

const RETENTION_OPTIONS: { value: ActivityLogRetentionDays; labelBn: string; labelEn: string }[] = [
  { value: 0, labelBn: 'বন্ধ', labelEn: 'Off' },
  { value: 7, labelBn: '৭ দিন', labelEn: '7 Days' },
  { value: 10, labelBn: '১০ দিন', labelEn: '10 Days' },
  { value: 30, labelBn: '৩০ দিন', labelEn: '30 Days' },
];

const AUTO_CLEANUP_MIN_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12h guard per stored lastAutoCleanupAt

export const ActivityLogRetentionCard: React.FC<ActivityLogRetentionCardProps> = ({
  logs,
  currentRole,
  currentStaff,
  onLogsDeleted,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';
  // Strictly Super Admin ONLY — no other role ever sees retention or delete controls
  const isStrictSuperAdmin = currentRole === 'super_admin';

  const [retentionSettings, setRetentionSettings] = useState<ActivityLogRetentionSettings>({
    retentionDays: 0,
  });
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);
  const [isSavingSetting, setIsSavingSetting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Double-confirmation modal state
  const [confirmMode, setConfirmMode] = useState<'manual_expired' | 'manual_all' | null>(null);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [hasExportedBeforeDelete, setHasExportedBeforeDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const autoCleanupAttemptedRef = useRef(false);

  useEffect(() => {
    if (!isStrictSuperAdmin) return;
    let active = true;
    setIsLoadingSettings(true);
    getActivityLogRetentionSettingsFromDB()
      .then((loaded) => {
        if (active) setRetentionSettings(loaded);
      })
      .finally(() => {
        if (active) setIsLoadingSettings(false);
      });
    return () => {
      active = false;
    };
  }, [isStrictSuperAdmin]);

  const nonTombstoneLogs = useMemo(
    () => logs.filter((l) => l && !l.isTombstone),
    [logs]
  );

  const retentionForecast = useMemo(
    () => computeRetentionCandidates(logs, retentionSettings.retentionDays),
    [logs, retentionSettings.retentionDays]
  );

  // Transparent auto-delete on Super-Admin Activity Logs open (governed by stored lastAutoCleanupAt)
  useEffect(() => {
    if (!isStrictSuperAdmin || isLoadingSettings) return;
    if (autoCleanupAttemptedRef.current) return;
    if (!retentionSettings.retentionDays || retentionSettings.retentionDays <= 0) return;
    if (retentionForecast.candidates.length === 0) return;

    const lastRunMs = retentionSettings.lastAutoCleanupAt
      ? Date.parse(retentionSettings.lastAutoCleanupAt)
      : NaN;
    if (!Number.isNaN(lastRunMs) && Date.now() - lastRunMs < AUTO_CLEANUP_MIN_INTERVAL_MS) {
      autoCleanupAttemptedRef.current = true;
      return;
    }

    autoCleanupAttemptedRef.current = true;
    const targets = retentionForecast.candidates;
    const nowIso = new Date().toISOString();
    const tombstone = buildDeletionTombstone({
      deletedCount: targets.length,
      mode: 'auto',
      retentionDays: retentionSettings.retentionDays,
      actorName: currentStaff?.name || 'Super Admin',
      actorEmail: currentStaff?.email,
      actorRole: 'super_admin',
      actorId: currentStaff?.id,
      nowIso,
    });

    deleteActivityLogsFromDB(targets, tombstone, {
      cutoffIso: retentionForecast.cutoffIso || undefined,
    })
      .then(async ({ deletedCount, tombstone: savedTombstone }) => {
        const nextSettings: ActivityLogRetentionSettings = {
          ...retentionSettings,
          lastAutoCleanupAt: nowIso,
          updatedAt: nowIso,
          updatedBy: currentStaff?.name || 'Super Admin',
          updatedByEmail: currentStaff?.email,
        };
        await saveActivityLogRetentionSettingsToDB(nextSettings).catch(() => {});
        setRetentionSettings(nextSettings);
        onLogsDeleted(
          targets.map((t) => t.id),
          savedTombstone
        );
        setStatusMessage({
          type: 'success',
          text: isBn
            ? `মেয়াদ অনুযায়ী ${formatCount(deletedCount, true)} টি পুরনো এন্ট্রি স্বয়ংক্রিয়ভাবে মুছা হয়েছে ও ১ টি টুম্বস্টোন রেকর্ড রাখা হয়েছে।`
            : `${deletedCount} older entries auto-cleaned per retention policy with 1 tombstone record preserved.`,
        });
      })
      .catch((err) => {
        console.warn('[ActivityLog auto-cleanup warning]:', err);
      });
  }, [
    isStrictSuperAdmin,
    isLoadingSettings,
    retentionSettings,
    retentionForecast,
    currentStaff,
    onLogsDeleted,
    isBn,
  ]);

  if (!isStrictSuperAdmin) return null;

  const handleSelectRetentionDays = async (days: ActivityLogRetentionDays) => {
    setIsSavingSetting(true);
    setStatusMessage(null);
    const next: ActivityLogRetentionSettings = {
      ...retentionSettings,
      retentionDays: days,
      updatedAt: new Date().toISOString(),
      updatedBy: currentStaff?.name || 'Super Admin',
      updatedByEmail: currentStaff?.email,
    };
    try {
      const saved = await saveActivityLogRetentionSettingsToDB(next);
      setRetentionSettings(saved);
      setStatusMessage({
        type: 'success',
        text:
          days === 0
            ? t('স্বয়ংক্রিয় মুছা বন্ধ করা হয়েছে।', 'Automatic cleanup turned off.')
            : isBn
            ? `লগ সংরক্ষণের মেয়াদ ${formatCount(days, true)} দিন সংরক্ষিত হয়েছে।`
            : `Log retention period saved as ${days} days.`,
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: t('মেয়াদ সেটিংস সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save retention setting. Please try again.'),
      });
    } finally {
      setIsSavingSetting(false);
    }
  };

  const modalTargets =
    confirmMode === 'manual_all'
      ? nonTombstoneLogs
      : confirmMode === 'manual_expired'
      ? retentionForecast.candidates
      : [];

  const openConfirmModal = (mode: 'manual_expired' | 'manual_all') => {
    const targets = mode === 'manual_all' ? nonTombstoneLogs : retentionForecast.candidates;
    setConfirmMode(mode);
    setConfirmChecked(false);
    setConfirmText('');
    setDeleteReason('');
    if (targets.length > 0) {
      const csv = buildActivityLogsCsv(targets, isBn);
      const suffix = mode === 'manual_all' ? 'all-backup' : `older-than-${retentionSettings.retentionDays}d`;
      triggerCsvDownload(csv, `kenax-activity-logs-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`);
      setHasExportedBeforeDelete(true);
    } else {
      setHasExportedBeforeDelete(false);
    }
  };

  const closeConfirmModal = () => {
    if (isDeleting) return;
    setConfirmMode(null);
    setConfirmChecked(false);
    setConfirmText('');
    setDeleteReason('');
    setHasExportedBeforeDelete(false);
  };

  const handleExportBeforeDelete = () => {
    if (modalTargets.length === 0) return;
    const csv = buildActivityLogsCsv(modalTargets, isBn);
    const suffix = confirmMode === 'manual_all' ? 'all-backup' : `older-than-${retentionSettings.retentionDays}d`;
    triggerCsvDownload(csv, `kenax-activity-logs-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`);
    setHasExportedBeforeDelete(true);
  };

  const normalizedConfirmInput = confirmText.trim().toLowerCase();
  const isConfirmWordValid = normalizedConfirmInput === 'মুছুন' || normalizedConfirmInput === 'delete';
  const hasDeleteReason = deleteReason.trim().length >= 3;
  const canExecuteDelete =
    !isDeleting &&
    modalTargets.length > 0 &&
    hasExportedBeforeDelete &&
    hasDeleteReason &&
    confirmChecked &&
    isConfirmWordValid;

  const handleExecuteDelete = async () => {
    if (!confirmMode || !canExecuteDelete) return;
    setIsDeleting(true);
    setStatusMessage(null);
    try {
      const nowIso = new Date().toISOString();
      const tombstone = buildDeletionTombstone({
        deletedCount: modalTargets.length,
        mode: confirmMode,
        retentionDays: confirmMode === 'manual_expired' ? retentionSettings.retentionDays : null,
        actorName: currentStaff?.name || 'Super Admin',
        actorEmail: currentStaff?.email,
        actorRole: 'super_admin',
        actorId: currentStaff?.id,
        nowIso,
        reason: deleteReason.trim(),
      });

      const { deletedCount, tombstone: savedTombstone } = await deleteActivityLogsFromDB(
        modalTargets,
        tombstone,
        {
          cutoffIso:
            confirmMode === 'manual_expired' ? retentionForecast.cutoffIso || undefined : undefined,
          deleteAll: confirmMode === 'manual_all',
        }
      );

      onLogsDeleted(
        modalTargets.map((t) => t.id),
        savedTombstone
      );
      setStatusMessage({
        type: 'success',
        text: isBn
          ? `${formatCount(deletedCount, true)} টি এন্ট্রি মুছা হয়েছে। স্থায়ী প্রমাণ হিসেবে ১ টি টুম্বস্টোন এন্ট্রি সংরক্ষিত আছে।`
          : `${deletedCount} entries deleted. 1 permanent tombstone entry kept as audit proof.`,
      });
      setConfirmMode(null);
      setConfirmChecked(false);
      setConfirmText('');
      setDeleteReason('');
    } catch (err: any) {
      setStatusMessage({
        type: 'error',
        text: isBn
          ? `এন্ট্রি মুছা যায়নি: ${err?.message || 'ফায়ারস্টোর অনুমতি বা সংযোগ যাচাই করুন।'}`
          : `Delete failed: ${err?.message || 'Check permissions or connection.'}`,
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <section
      aria-label={t('লগ সংরক্ষণের মেয়াদ', 'Log Retention Policy')}
      className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="w-8 h-8 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 text-[#0F766E] flex items-center justify-center shrink-0">
            <Clock className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold text-slate-900">
            {t('লগ সংরক্ষণের মেয়াদ', 'Log Retention Policy')}
          </h2>
          <span className="text-[11px] font-semibold text-[#0F766E] bg-[#0F766E]/10 px-2 py-0.5 rounded-md">
            {t('শুধুমাত্র সুপার অ্যাডমিন', 'Super Admin only')}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {RETENTION_OPTIONS.map((opt) => {
            const active = retentionSettings.retentionDays === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={isLoadingSettings || isSavingSetting}
                onClick={() => handleSelectRetentionDays(opt.value)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0F766E] text-white border-[#0F766E]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-[#FFF9EC] hover:border-[#F2A007]/50'
                }`}
              >
                {isBn ? opt.labelBn : opt.labelEn}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live count & forecast + manual controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-3 border-t border-slate-100">
        <div className="space-y-1 text-xs text-slate-700">
          <p className="font-medium">
            {t('মোট সংরক্ষিত এন্ট্রি:', 'Total stored entries:')}{' '}
            <strong className="font-bold text-slate-900 tabular-nums">
              {isBn ? `${formatCount(logs.length, true)} টি` : logs.length}
            </strong>
            {retentionSettings.retentionDays > 0 ? (
              <>
                {' · '}
                <span className="font-semibold text-amber-800 bg-[#FFF9EC] border border-[#F2A007]/40 px-2 py-0.5 rounded-md tabular-nums">
                  {isBn
                    ? `এই সেটিংয়ে ${formatCount(retentionForecast.candidates.length, true)} টি পুরনো এন্ট্রি মুছবে`
                    : `${retentionForecast.candidates.length} older entries will be removed`}
                </span>
              </>
            ) : (
              <>
                {' · '}
                <span className="text-slate-500">
                  {t('এই সেটিংয়ে ০ টি পুরনো এন্ট্রি মুছবে (মেয়াদ বন্ধ)', '0 entries scheduled for deletion (retention off)')}
                </span>
              </>
            )}
          </p>
          {retentionSettings.lastAutoCleanupAt && (
            <p className="text-[11px] text-slate-500 tabular-nums">
              {t('সর্বশেষ স্বয়ংক্রিয় পরিষ্কার:', 'Last auto cleanup:')}{' '}
              {formatDhakaAbsolute(retentionSettings.lastAutoCleanupAt, isBn)}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={retentionSettings.retentionDays === 0 || retentionForecast.candidates.length === 0}
            onClick={() => openConfirmModal('manual_expired')}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-[#FFF9EC] hover:bg-amber-100/70 text-amber-900 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t('মেয়াদের বাইরের গুলো মুছুন', 'Delete Expired')}</span>
          </button>

          <button
            type="button"
            disabled={nonTombstoneLogs.length === 0}
            onClick={() => openConfirmModal('manual_all')}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold transition-colors cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{t('সব মুছুন', 'Delete All')}</span>
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Double-Confirmation Delete Modal with Export-First option */}
      {confirmMode && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="retention-delete-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-rose-50/60">
              <div className="flex items-center gap-2 text-rose-800">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 id="retention-delete-title" className="text-sm font-bold">
                  {confirmMode === 'manual_all'
                    ? t('সব অ্যাক্টিভিটি লগ মুছে ফেলবেন?', 'Delete all activity logs?')
                    : t('মেয়াদের বাইরের লগ মুছে ফেলবেন?', 'Delete expired activity logs?')}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeConfirmModal}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-slate-700">
              <div className="p-3.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/40 space-y-1.5">
                <p className="font-bold text-slate-900 tabular-nums">
                  {isBn
                    ? `মোট ${formatCount(modalTargets.length, true)} টি এন্ট্রি স্থায়ীভাবে মুছা হবে।`
                    : `${modalTargets.length} entries will be permanently deleted.`}
                </p>
                <p className="text-slate-600 leading-relaxed">
                  {t(
                    'মুছার পর প্রমাণ হিসেবে ঠিক ১ টি স্থায়ী টুম্বস্টোন এন্ট্রি (কতটি মুছল · কে · কখন · হাতে) থেকে যাবে। আগের টুম্বস্টোন এন্ট্রিগুলোও কখনো মুছবে না।',
                    'After deletion, 1 permanent tombstone entry will remain as an audit trail. Previous tombstone entries are never deleted.'
                  )}
                </p>
              </div>

              {/* Auto-downloaded CSV Backup Status + Re-download Button */}
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-teal-200 bg-teal-50/60">
                <div className="min-w-0">
                  <span
                    data-testid="retention-auto-backup-badge"
                    className="font-bold text-[#0F766E] block"
                  >
                    {hasExportedBeforeDelete
                      ? t('CSV ব্যাকআপ স্বয়ংক্রিয়ভাবে ডাউনলোড হয়েছে', 'CSV backup downloaded automatically')
                      : t('মুছার আগে ব্যাকআপ ডাউনলোড করুন', 'Download CSV backup first')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleExportBeforeDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0b5d56] text-white text-xs font-bold shrink-0 cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {hasExportedBeforeDelete
                      ? t('আবার ডাউনলোড করুন', 'Download again')
                      : t('আগে ব্যাকআপ ডাউনলোড করুন', 'Download backup first')}
                  </span>
                </button>
              </div>

              {/* Required Deletion Reason */}
              <div className="space-y-1.5">
                <label htmlFor="retention-delete-reason" className="block font-semibold text-slate-800">
                  {t('মুছে ফেলার কারণ', 'Deletion reason')} <span className="text-rose-600">*</span>
                </label>
                <input
                  id="retention-delete-reason"
                  data-testid="retention-delete-reason-input"
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder={t('যেমন: পুরনো ডাটা আর্কাইভ করা হয়েছে', 'e.g. Archived old logs')}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-hidden focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                />
              </div>

              {/* Double Confirmation Step 1: Checkbox */}
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-[#0F766E] focus:ring-[#0F766E]"
                />
                <span className="font-medium text-slate-800 leading-relaxed">
                  {isBn
                    ? `আমি নিশ্চিত যে এই ${formatCount(modalTargets.length, true)} টি লগ স্থায়ীভাবে মুছে ফেলতে চাই।`
                    : `I confirm that I want to permanently delete these ${modalTargets.length} logs.`}
                </span>
              </label>

              {/* Double Confirmation Step 2: Keyword */}
              <div className="space-y-1.5">
                <label htmlFor="confirm-delete-word" className="block font-semibold text-slate-800">
                  {isBn ? (
                    <>
                      নিশ্চিত করতে নিচে <span className="font-bold text-rose-700">মুছুন</span> লিখুন
                    </>
                  ) : (
                    <>
                      Type <span className="font-bold text-rose-700">DELETE</span> below to confirm
                    </>
                  )}
                </label>
                <input
                  id="confirm-delete-word"
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder={isBn ? 'মুছুন' : 'DELETE'}
                  autoComplete="off"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-hidden focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/20"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={closeConfirmModal}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={!canExecuteDelete}
                onClick={handleExecuteDelete}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition-colors"
              >
                {isDeleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{t('নিশ্চিত করে মুছুন', 'Confirm Delete')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
