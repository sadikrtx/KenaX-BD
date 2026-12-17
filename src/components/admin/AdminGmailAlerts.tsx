import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mail,
  Send,
  Search,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Copy,
  Eye,
  Monitor,
  Smartphone,
  Trash2,
  Download,
  RefreshCw,
  Loader2,
  X,
  Zap,
  Clock,
  ShieldCheck,
  Users,
  Crown,
  UserCheck,
  ExternalLink,
  Check,
  Plus,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  CustomerRecord,
  EmailLog,
  EmailTemplate,
  GmailAlertSettings,
  GmailPermissionsConfig,
  Order,
  StaffUser,
  UserRole,
} from '../../types/index.ts';
import {
  deleteEmailLogsBatchFromDB,
  getEmailLogsFromDB,
  saveEmailTemplatesToDB,
  saveGmailAlertSettingsToDB,
  subscribeToEmailLogs,
} from '../../lib/firebase';
import {
  chipsToTokens,
  DEFAULT_EMAIL_TEMPLATES,
  DEFAULT_GMAIL_SETTINGS,
  deriveGmailConnectionState,
  dispatchEmail,
  EMAIL_VARIABLE_CHIPS,
  getActiveEmailTemplates,
  getActiveGmailSettings,
  getChipForVariable,
  getCorrectedFooterValues,
  getExpiredLogIds,
  getTemplateDisplayName,
  getTodaySentCount,
  GMAIL_CONNECTION_UPDATED_EVENT,
  hasLegacyFooterPlaceholders,
  invalidateEmailCache,
  isGmailSidebarTabVisible,
  isSmtpAuthFailureMessage,
  isTemplateBlankDraft,
  purgeExpiredEmailLogs,
  renderEmailTemplate,
  tokensToChips,
} from '../../lib/emailService';
import {
  buildDefaultGmailPermissions,
  canEditGmailTemplates,
  canSendGmailTestEmail,
  getActiveGmailPermissions,
  getTriggersForTemplate,
  GMAIL_PERMISSIONS_UPDATED_EVENT,
  GMAIL_TRIGGER_DEFINITIONS,
} from '../../lib/gmailPermissions';
import {
  connectIntegration,
  dispatchIntegrationsUpdated,
  INTEGRATIONS_UPDATED_EVENT,
} from '../../lib/integrationsApiClient';
import { resolveCanonicalIntegrationsHub } from '../../lib/notificationChannelsResolver';

const GMAIL_ALERTS_SNAPSHOT_KEY = 'kenax_gmail_alerts_snapshot_v1';

interface GmailAlertsSnapshot {
  settings: GmailAlertSettings;
  templates: Record<string, EmailTemplate>;
  logs: EmailLog[];
  hubDisconnected: boolean;
  hubLastError?: string;
}

function readGmailAlertsSnapshot(): GmailAlertsSnapshot | null {
  try {
    const raw = localStorage.getItem(GMAIL_ALERTS_SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as GmailAlertsSnapshot;
  } catch {
    return null;
  }
}

function writeGmailAlertsSnapshot(snap: GmailAlertsSnapshot): void {
  try {
    const safeSettings: GmailAlertSettings = {
      ...snap.settings,
      smtpPass: '',
      webhookUrl: '',
    };
    localStorage.setItem(
      GMAIL_ALERTS_SNAPSHOT_KEY,
      JSON.stringify({
        settings: safeSettings,
        templates: snap.templates,
        logs: (snap.logs || []).slice(0, 60),
        hubDisconnected: Boolean(snap.hubDisconnected),
        hubLastError: snap.hubLastError || '',
      })
    );
  } catch {}
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => resolve(fallback), ms);
    promise
      .then((res) => {
        window.clearTimeout(timer);
        resolve(res);
      })
      .catch(() => {
        window.clearTimeout(timer);
        resolve(fallback);
      });
  });
}

interface AdminGmailAlertsProps {
  currentRole: UserRole;
  currentStaff?: StaffUser | null;
  orders?: Order[];
  customers?: CustomerRecord[];
  onRecordAudit?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: any
  ) => void;
  onNavigateToIntegration?: () => void;
}

type SubView = 'templates' | 'triggers' | 'logs' | 'footer';
type AudienceFilter = 'all' | 'user' | 'staff' | 'super_admin';

function maskEmailAddress(email?: string): string {
  const clean = String(email || '').trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 1) return clean || '—';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  if (local.length <= 3) return `${local[0]}***${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}${domain}`;
}

function formatDateBn(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('bn-BD', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function getAudienceMeta(category?: string): {
  key: 'user' | 'staff' | 'super_admin';
  labelBn: string;
  badgeCls: string;
  chartColor: string;
} {
  if (category === 'staff') {
    return {
      key: 'staff',
      labelBn: 'স্টাফ',
      badgeCls: 'bg-slate-100 text-slate-800 border-slate-300',
      chartColor: '#334155',
    };
  }
  if (category === 'super_admin') {
    return {
      key: 'super_admin',
      labelBn: 'সুপার অ্যাডমিন',
      badgeCls: 'bg-[#F2A007]/15 text-[#92400e] border-[#F2A007]/35',
      chartColor: '#F2A007',
    };
  }
  return {
    key: 'user',
    labelBn: 'কাস্টমার',
    badgeCls: 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25',
    chartColor: '#0F766E',
  };
}

export const AdminGmailAlerts: React.FC<AdminGmailAlertsProps> = ({
  currentRole,
  currentStaff,
  onRecordAudit,
  onNavigateToIntegration,
}) => {
  const isStrictSuperAdmin = currentRole === 'super_admin';

  const initialSnap = useMemo(() => readGmailAlertsSnapshot(), []);

  // Core data state (hydrates synchronously from non-secret cache for instant 0ms tab shell render)
  const [refreshing, setRefreshing] = useState(true);
  const [subView, setSubView] = useState<SubView>('templates');
  const [settings, setSettings] = useState<GmailAlertSettings>(
    initialSnap?.settings ? { ...DEFAULT_GMAIL_SETTINGS, ...initialSnap.settings } : DEFAULT_GMAIL_SETTINGS
  );
  const [rawDbSettings, setRawDbSettings] = useState<GmailAlertSettings | null>(
    initialSnap?.settings || null
  );
  const [templates, setTemplates] = useState<Record<string, EmailTemplate>>(
    initialSnap?.templates ? { ...DEFAULT_EMAIL_TEMPLATES, ...initialSnap.templates } : DEFAULT_EMAIL_TEMPLATES
  );
  const [logs, setLogs] = useState<EmailLog[]>(initialSnap?.logs || []);
  const [permissions, setPermissions] = useState<GmailPermissionsConfig>(() =>
    buildDefaultGmailPermissions(initialSnap?.settings || DEFAULT_GMAIL_SETTINGS)
  );
  const [toast, setToast] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [showAppPassModal, setShowAppPassModal] = useState(false);
  const [reentryEmail, setReentryEmail] = useState('');
  const [reentryAppPass, setReentryAppPass] = useState('');
  const [savingAppPass, setSavingAppPass] = useState(false);
  const [appPassError, setAppPassError] = useState<string | null>(null);

  // §1 Templates View filters
  const [templateSearch, setTemplateSearch] = useState('');
  const [audienceFilter, setAudienceFilter] = useState<AudienceFilter>('all');

  // §3 Template Editor state (stores Bangla [chip] strings while editing; converts back on save)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSubjectChip, setEditSubjectChip] = useState('');
  const [editHeadlineChip, setEditHeadlineChip] = useState('');
  const [editBodyChip, setEditBodyChip] = useState('');
  const [editHighlightChip, setEditHighlightChip] = useState('');
  const [editButtonTextChip, setEditButtonTextChip] = useState('');
  const [editButtonUrlChip, setEditButtonUrlChip] = useState('');
  const [editFooterNoteChip, setEditFooterNoteChip] = useState('');
  const [editEnabled, setEditEnabled] = useState(true);
  const [activeChipField, setActiveChipField] = useState<
    'subject' | 'headline' | 'body' | 'highlight' | 'footerNote'
  >('body');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);

  // Create New Template Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTplName, setNewTplName] = useState('');
  const [newTplCategory, setNewTplCategory] = useState<'user' | 'staff' | 'super_admin'>('user');
  const [creatingTpl, setCreatingTpl] = useState(false);

  // Editor Test-Send Modal
  const [showTestConfirm, setShowTestConfirm] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  // §4 Activity Logs filters & retention
  const [logSearch, setLogSearch] = useState('');
  const [logRoleFilter, setLogRoleFilter] = useState<string>('all');
  const [logStatusFilter, setLogStatusFilter] = useState<string>('all');
  const [previewLog, setPreviewLog] = useState<EmailLog | null>(null);
  const [retentionMode, setRetentionMode] = useState<'never' | '7' | '10' | '30' | 'custom'>('never');
  const [customRetentionDays, setCustomRetentionDays] = useState<number>(14);
  const [savingRetention, setSavingRetention] = useState(false);
  const [showPurgeConfirm, setShowPurgeConfirm] = useState(false);
  const [purging, setPurging] = useState(false);

  // §5 Email Footer Editor state
  const [footerStoreName, setFooterStoreName] = useState('KenaX BD');
  const [footerHotline, setFooterHotline] = useState('+880 1887-713212');
  const [footerEmail, setFooterEmail] = useState('kenaxbd@gmail.com');
  const [footerAddress, setFooterAddress] = useState('Tangail, Bangladesh');
  const [footerTrustText, setFooterTrustText] = useState(
    DEFAULT_GMAIL_SETTINGS.footerTrustText || ''
  );
  const [footerError, setFooterError] = useState<string | null>(null);
  const [savingFooter, setSavingFooter] = useState(false);

  const autoPurgeRanRef = useRef(false);

  const notify = useCallback((tone: 'success' | 'error', text: string) => {
    setToast({ tone, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const [hubDisconnected, setHubDisconnected] = useState(Boolean(initialSnap?.hubDisconnected));
  const [hubLastError, setHubLastError] = useState<string>(initialSnap?.hubLastError || '');

  const hydrateAll = useCallback(async () => {
    setRefreshing(true);
    try {
      invalidateEmailCache();
      const [loadedSettings, loadedTemplates, loadedLogs, hubRes] = await Promise.all([
        withTimeout(getActiveGmailSettings(), 3500, settings),
        withTimeout(getActiveEmailTemplates(), 3500, templates),
        withTimeout(getEmailLogsFromDB(250).catch(() => [] as EmailLog[]), 3500, logs),
        withTimeout(resolveCanonicalIntegrationsHub().catch(() => null), 3000, null),
      ]);
      const loadedPerms = await withTimeout(
        getActiveGmailPermissions(loadedSettings),
        2000,
        buildDefaultGmailPermissions(loadedSettings)
      );
      const gmailHub = hubRes?.integrations?.find((x) => x.id === 'gmail');
      const nextHubDisconnected = Boolean(gmailHub?.disconnected);
      const nextHubError = String(gmailHub?.lastError || '').trim();
      setHubDisconnected(nextHubDisconnected);
      setHubLastError(nextHubError);

      setRawDbSettings(loadedSettings);
      setSettings(loadedSettings);
      setTemplates(loadedTemplates);
      setLogs(loadedLogs);
      setPermissions(loadedPerms);

      writeGmailAlertsSnapshot({
        settings: loadedSettings,
        templates: loadedTemplates,
        logs: loadedLogs,
        hubDisconnected: nextHubDisconnected,
        hubLastError: nextHubError,
      });

      // Footer defaults/prefill (using corrected F1 values if Firestore still held old placeholders)
      const prefill = getCorrectedFooterValues(loadedSettings);
      setFooterStoreName(prefill.footerStoreName);
      setFooterHotline(prefill.footerHotline);
      setFooterEmail(prefill.footerEmail);
      setFooterAddress(prefill.footerAddress);
      setFooterTrustText(prefill.footerTrustText);

      // Retention mode
      const rDays = loadedSettings.logRetentionDays;
      if (!rDays || rDays <= 0) {
        setRetentionMode('never');
      } else if (rDays === 7 || rDays === 10 || rDays === 30) {
        setRetentionMode(String(rDays) as '7' | '10' | '30');
      } else {
        setRetentionMode('custom');
        setCustomRetentionDays(rDays);
      }

      // Run retention auto-delete once per mount ONLY if owner chose > 0 days
      if (!autoPurgeRanRef.current && rDays && rDays > 0 && isStrictSuperAdmin && loadedLogs.length > 0) {
        autoPurgeRanRef.current = true;
        purgeExpiredEmailLogs(loadedLogs, rDays)
          .then(async (deletedCount) => {
            if (deletedCount > 0) {
              const refreshed = await getEmailLogsFromDB(250).catch(() => loadedLogs);
              setLogs(refreshed);
            }
          })
          .catch(() => {});
      }
    } catch (err: any) {
      notify('error', err?.message || 'Gmail ডেটা লোড করা যায়নি।');
    } finally {
      setRefreshing(false);
    }
  }, [isStrictSuperAdmin, notify]);

  useEffect(() => {
    hydrateAll();
    const unsubLogs = subscribeToEmailLogs((liveLogs) => {
      setLogs(liveLogs);
    }, 250);

    const handleSync = () => {
      hydrateAll();
    };
    window.addEventListener(GMAIL_CONNECTION_UPDATED_EVENT, handleSync);
    window.addEventListener(GMAIL_PERMISSIONS_UPDATED_EVENT, handleSync);
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
    return () => {
      unsubLogs();
      window.removeEventListener(GMAIL_CONNECTION_UPDATED_EVENT, handleSync);
      window.removeEventListener(GMAIL_PERMISSIONS_UPDATED_EVENT, handleSync);
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, handleSync);
    };
  }, [hydrateAll]);

  // Visibility & Permission derivations
  const isTabActiveInIntegration = useMemo(
    () => !hubDisconnected && isGmailSidebarTabVisible(settings),
    [hubDisconnected, settings]
  );
  const effectiveSettingsForState = useMemo(() => {
    if (!hubLastError) return settings;
    if (settings.lastError) return settings;
    return { ...settings, lastError: hubLastError };
  }, [settings, hubLastError]);

  const connectionInfo = useMemo(
    () => deriveGmailConnectionState(effectiveSettingsForState, logs),
    [effectiveSettingsForState, logs]
  );

  const hasVisibleAuthFailure = useMemo(
    () =>
      Boolean(connectionInfo.hasAuthError) ||
      isSmtpAuthFailureMessage(connectionInfo.lastError) ||
      isSmtpAuthFailureMessage(hubLastError),
    [connectionInfo, hubLastError]
  );
  const canEdit = useMemo(() => canEditGmailTemplates(permissions), [permissions]);
  const canSendTest = useMemo(() => canSendGmailTestEmail(permissions), [permissions]);

  // All template items + 100% computed counts
  const allTemplateList = useMemo(() => {
    const merged: Record<string, EmailTemplate> = { ...DEFAULT_EMAIL_TEMPLATES, ...templates };
    return Object.values(merged);
  }, [templates]);

  const audienceCounts = useMemo(() => {
    let user = 0;
    let staff = 0;
    let superAdmin = 0;
    for (const t of allTemplateList) {
      const cat = getAudienceMeta(t.category).key;
      if (cat === 'staff') staff++;
      else if (cat === 'super_admin') superAdmin++;
      else user++;
    }
    return {
      total: allTemplateList.length,
      user,
      staff,
      superAdmin,
    };
  }, [allTemplateList]);

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    return allTemplateList.filter((t) => {
      const aud = getAudienceMeta(t.category).key;
      if (audienceFilter !== 'all' && aud !== audienceFilter) return false;
      if (!q) return true;
      const disp = getTemplateDisplayName(t).toLowerCase();
      return (
        disp.includes(q) ||
        (t.title || '').toLowerCase().includes(q) ||
        (t.subject || '').toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });
  }, [allTemplateList, audienceFilter, templateSearch]);

  const groupedTemplates = useMemo(() => {
    return {
      user: filteredTemplates.filter((t) => getAudienceMeta(t.category).key === 'user'),
      staff: filteredTemplates.filter((t) => getAudienceMeta(t.category).key === 'staff'),
      super_admin: filteredTemplates.filter(
        (t) => getAudienceMeta(t.category).key === 'super_admin'
      ),
    };
  }, [filteredTemplates]);

  const orphanTemplates = useMemo(
    () => allTemplateList.filter((t) => getTriggersForTemplate(t.id, t).length === 0),
    [allTemplateList]
  );

  // §3 Open template in editor (converting stored {{vars}} -> Bangla [chips] losslessly)
  const openEditor = (tpl: EmailTemplate) => {
    setEditingId(tpl.id);
    setEditTitle(getTemplateDisplayName(tpl));
    setEditSubjectChip(tokensToChips(tpl.subject || '', tpl.variables));
    setEditHeadlineChip(tokensToChips(tpl.headline || '', tpl.variables));
    setEditBodyChip(tokensToChips(tpl.bodyMessage || '', tpl.variables));
    setEditHighlightChip(tokensToChips(tpl.highlightNote || '', tpl.variables));
    setEditButtonTextChip(tokensToChips(tpl.buttonText || '', tpl.variables));
    setEditButtonUrlChip(tokensToChips(tpl.buttonUrl || '', tpl.variables));
    setEditFooterNoteChip(tokensToChips(tpl.footerNote || '', tpl.variables));
    setEditEnabled(tpl.enabled !== false);
    setActiveChipField('body');
    setShowAdvancedOptions(false);
  };

  const editingTemplate = editingId ? templates[editingId] || DEFAULT_EMAIL_TEMPLATES[editingId] : null;

  // Insert Bangla chip into active editor field
  const insertBanglaChip = (chipLabel: string) => {
    if (!canEdit) return;
    const appendChip = (prev: string) => (prev ? `${prev} ${chipLabel}` : chipLabel);
    if (activeChipField === 'subject') setEditSubjectChip(appendChip);
    else if (activeChipField === 'headline') setEditHeadlineChip(appendChip);
    else if (activeChipField === 'highlight') setEditHighlightChip(appendChip);
    else if (activeChipField === 'footerNote') setEditFooterNoteChip(appendChip);
    else setEditBodyChip(appendChip);
  };

  const editorAvailableChips = useMemo(() => {
    if (!editingTemplate) return [];
    const fromTemplateVars = (editingTemplate.variables || []).map((v) => ({
      key: v,
      chipLabel: getChipForVariable(v),
    }));
    const commonExtras = [
      { key: 'customerName', chipLabel: '[কাস্টমারের নাম]' },
      { key: 'orderId', chipLabel: '[অর্ডার নম্বর]' },
      { key: 'totalAmount', chipLabel: '[মোট টাকা]' },
      { key: 'supportPhone', chipLabel: '[সাপোর্ট নম্বর]' },
    ];
    const seen = new Set<string>();
    const list: { key: string; chipLabel: string }[] = [];
    for (const item of [...fromTemplateVars, ...commonExtras, ...EMAIL_VARIABLE_CHIPS.slice(0, 8)]) {
      if (!seen.has(item.chipLabel)) {
        seen.add(item.chipLabel);
        list.push(item);
      }
    }
    return list.slice(0, 12);
  }, [editingTemplate]);

  // Live preview rendered HTML (chips converted back to {{tokens}} + sampleData + live §5 footer)
  const livePreviewOutput = useMemo(() => {
    if (!editingTemplate) return { subject: '', html: '', text: '' };
    const vars = editingTemplate.variables;
    const draftTpl: EmailTemplate = {
      ...editingTemplate,
      subject: chipsToTokens(editSubjectChip, vars),
      headline: chipsToTokens(editHeadlineChip, vars),
      bodyMessage: chipsToTokens(editBodyChip, vars),
      highlightNote: chipsToTokens(editHighlightChip, vars),
      buttonText: chipsToTokens(editButtonTextChip, vars),
      buttonUrl: chipsToTokens(editButtonUrlChip, vars),
      footerNote: chipsToTokens(editFooterNoteChip, vars),
      enabled: editEnabled,
      htmlContent: undefined,
    };
    const sample = {
      ...(editingTemplate.sampleData || {}),
      storeName: footerStoreName,
      supportPhone: footerHotline,
    };
    return renderEmailTemplate(draftTpl, sample, {
      footerStoreName,
      footerHotline,
      footerEmail,
      footerAddress,
      footerTrustText,
    });
  }, [
    editingTemplate,
    editSubjectChip,
    editHeadlineChip,
    editBodyChip,
    editHighlightChip,
    editButtonTextChip,
    editButtonUrlChip,
    editFooterNoteChip,
    editEnabled,
    footerStoreName,
    footerHotline,
    footerEmail,
    footerAddress,
    footerTrustText,
  ]);

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTemplate || !canEdit) return;
    setSavingTemplate(true);
    try {
      const vars = editingTemplate.variables;
      const convertedSubject = chipsToTokens(editSubjectChip, vars);
      const convertedHeadline = chipsToTokens(editHeadlineChip, vars);
      const convertedBody = chipsToTokens(editBodyChip, vars);
      const convertedHighlight = chipsToTokens(editHighlightChip, vars);
      const convertedBtnText = chipsToTokens(editButtonTextChip, vars);
      const convertedBtnUrl = chipsToTokens(editButtonUrlChip, vars);
      const convertedFooter = chipsToTokens(editFooterNoteChip, vars);

      const updatedTpl: EmailTemplate = {
        ...editingTemplate,
        title: editingTemplate.isCustomDuplicate ? editTitle.trim() || editingTemplate.title : editingTemplate.title,
        subject: convertedSubject,
        headline: convertedHeadline,
        bodyMessage: convertedBody,
        highlightNote: convertedHighlight,
        buttonText: convertedBtnText,
        buttonUrl: convertedBtnUrl,
        footerNote: convertedFooter,
        enabled: editEnabled,
        isEmptySlot: !convertedSubject.trim() && !convertedBody.trim() && !convertedHeadline.trim(),
        updatedAt: new Date().toISOString(),
        htmlContent: undefined,
      };
      // Regenerate cached static htmlContent cleanly if not blank
      if (!isTemplateBlankDraft(updatedTpl)) {
        updatedTpl.htmlContent = renderEmailTemplate(updatedTpl, {}, {
          footerStoreName,
          footerHotline,
          footerEmail,
          footerAddress,
          footerTrustText,
        }).html;
      }

      const nextAll = { ...templates, [updatedTpl.id]: updatedTpl };
      await saveEmailTemplatesToDB(nextAll);
      invalidateEmailCache();
      setTemplates(nextAll);
      onRecordAudit?.(
        'Email Template Saved',
        'Gmail Alerts',
        updatedTpl.id,
        `টেমপ্লেট "${getTemplateDisplayName(updatedTpl)}" সংরক্ষণ করা হয়েছে`
      );
      notify('success', 'টেমপ্লেট সফলভাবে সংরক্ষিত হয়েছে।');
      setEditingId(null);
    } catch (err: any) {
      notify('error', err?.message || 'টেমপ্লেট সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleToggleTemplateEnabled = async (tpl: EmailTemplate) => {
    if (!canEdit) {
      notify('error', 'Permissions ট্যাবে "টেমপ্লেট সম্পাদনা" পারমিশন বন্ধ রয়েছে।');
      return;
    }
    try {
      const nextTpl: EmailTemplate = {
        ...tpl,
        enabled: !tpl.enabled,
        updatedAt: new Date().toISOString(),
      };
      const nextAll = { ...templates, [tpl.id]: nextTpl };
      await saveEmailTemplatesToDB(nextAll);
      invalidateEmailCache();
      setTemplates(nextAll);
      notify('success', `"${getTemplateDisplayName(tpl)}" ${nextTpl.enabled ? 'চালু' : 'বন্ধ'} হয়েছে।`);
    } catch (err: any) {
      notify('error', err?.message || 'স্ট্যাটাস পরিবর্তন করা যায়নি।');
    }
  };

  const handleDuplicateTemplate = async (tpl: EmailTemplate) => {
    if (!canEdit) {
      notify('error', 'Permissions ট্যাবে "টেমপ্লেট সম্পাদনা" পারমিশন বন্ধ রয়েছে।');
      return;
    }
    try {
      const newId = `${tpl.sourceTemplateId || tpl.id}_copy_${Date.now().toString(36)}`;
      const dup: EmailTemplate = {
        ...tpl,
        id: newId,
        title: `${getTemplateDisplayName(tpl)} (কপি)`,
        banglaTitle: `${getTemplateDisplayName(tpl)} (কপি)`,
        isCustomDuplicate: true,
        sourceTemplateId: tpl.sourceTemplateId || tpl.id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const nextAll = { ...templates, [newId]: dup };
      await saveEmailTemplatesToDB(nextAll);
      invalidateEmailCache();
      setTemplates(nextAll);
      onRecordAudit?.(
        'Email Template Duplicated',
        'Gmail Alerts',
        newId,
        `"${getTemplateDisplayName(tpl)}"-এর কপি তৈরি করা হয়েছে`
      );
      notify('success', 'টেমপ্লেটের নতুন কপি তৈরি হয়েছে।');
      openEditor(dup);
    } catch (err: any) {
      notify('error', err?.message || 'ডুপ্লিকেট করা যায়নি।');
    }
  };

  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      notify('error', 'Permissions ট্যাবে "টেমপ্লেট সম্পাদনা" পারমিশন বন্ধ রয়েছে।');
      return;
    }
    const cleanName = newTplName.trim();
    if (!cleanName) return;
    setCreatingTpl(true);
    try {
      const newId = `custom_tpl_${Date.now()}`;
      const baseSample = DEFAULT_EMAIL_TEMPLATES.user_order_placed?.sampleData || {
        customerName: 'মোঃ রহিম উদ্দিন',
        orderId: 'KB-404120',
        totalAmount: '৳১,৪৫০',
        supportPhone: footerHotline || '+880 1887-713212',
      };
      const newTpl: EmailTemplate = {
        id: newId,
        title: cleanName,
        banglaTitle: cleanName,
        category: newTplCategory,
        subject: `${cleanName} — {{storeName}}`,
        headline: 'প্রিয় {{customerName}},',
        bodyMessage: 'আপনার অনুরোধকৃত তথ্য নিচে দেওয়া হলো।',
        highlightNote: '',
        buttonText: 'বিস্তারিত দেখুন',
        buttonUrl: 'https://kenaxbd.ai.studio',
        footerNote: 'সহায়তার জন্য যোগাযোগ করুন: {{supportPhone}}',
        variables: ['customerName', 'orderId', 'totalAmount', 'supportPhone'],
        sampleData: { ...baseSample },
        enabled: true,
        isCustomDuplicate: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const nextAll = { ...templates, [newId]: newTpl };
      await saveEmailTemplatesToDB(nextAll);
      invalidateEmailCache();
      setTemplates(nextAll);
      onRecordAudit?.(
        'Email Template Created',
        'Gmail Alerts',
        newId,
        `নতুন টেমপ্লেট "${cleanName}" তৈরি করা হয়েছে`
      );
      setShowCreateModal(false);
      setNewTplName('');
      setNewTplCategory('user');
      notify('success', 'নতুন টেমপ্লেট তৈরি হয়েছে।');
      openEditor(newTpl);
    } catch (err: any) {
      notify('error', err?.message || 'নতুন টেমপ্লেট তৈরি করা যায়নি।');
    } finally {
      setCreatingTpl(false);
    }
  };

  const handleConfirmEditorTestSend = async () => {
    if (!editingTemplate || !canSendTest) return;
    const recipient = (settings.superAdminEmail || currentStaff?.email || '').trim();
    if (!recipient) {
      notify('error', 'মালিকের ইমেইল ঠিকানা পাওয়া যায়নি।');
      setShowTestConfirm(false);
      return;
    }
    setSendingTest(true);
    try {
      const vars = editingTemplate.variables;
      const draftTpl: EmailTemplate = {
        ...editingTemplate,
        subject: chipsToTokens(editSubjectChip, vars) || `[Test] ${getTemplateDisplayName(editingTemplate)}`,
        headline: chipsToTokens(editHeadlineChip, vars),
        bodyMessage: chipsToTokens(editBodyChip, vars),
        highlightNote: chipsToTokens(editHighlightChip, vars),
        buttonText: chipsToTokens(editButtonTextChip, vars),
        buttonUrl: chipsToTokens(editButtonUrlChip, vars),
        footerNote: chipsToTokens(editFooterNoteChip, vars),
        enabled: true,
        htmlContent: undefined,
      };
      const res = await dispatchEmail({
        type: editingTemplate.id,
        to: recipient,
        recipientRole: 'Super Admin',
        data: { ...(editingTemplate.sampleData || {}), storeName: footerStoreName, supportPhone: footerHotline },
        actorName: currentStaff?.name || 'Owner',
        actorRole: currentRole,
        isTest: true,
        overrideTemplates: { ...templates, [editingTemplate.id]: draftTpl },
      });
      const recordedAttempts = res.attempts && res.attempts.length > 0 ? res.attempts : [res.log];
      setLogs((prev) => {
        const seen = new Set(recordedAttempts.map((a) => a.id));
        const next = [...recordedAttempts, ...prev.filter((p) => !seen.has(p.id))];
        writeGmailAlertsSnapshot({
          settings,
          templates,
          logs: next,
          hubDisconnected,
          hubLastError,
        });
        return next;
      });
      const nowIso = new Date().toISOString();
      if (res.success) {
        setSettings((prev) => ({ ...prev, lastSuccessAt: nowIso, lastError: '' }));
        setHubLastError('');
      } else {
        const failErr = res.log?.error || 'টেস্ট ইমেইল পাঠানো ব্যর্থ হয়েছে।';
        setSettings((prev) => ({ ...prev, lastError: failErr, lastErrorAt: nowIso }));
        setHubLastError(failErr);
      }
      setShowTestConfirm(false);
      if (res.success) {
        notify('success', `${recipient}-এ টেস্ট ইমেইল পাঠানো হয়েছে।`);
      } else {
        notify('error', res.log.error || 'টেস্ট ইমেইল পাঠানো ব্যর্থ হয়েছে।');
      }
    } catch (err: any) {
      setShowTestConfirm(false);
      notify('error', err?.message || 'টেস্ট ইমেইল পাঠানো যায়নি।');
    } finally {
      setSendingTest(false);
    }
  };

  const handleOpenAppPassModal = () => {
    setReentryEmail(settings.smtpUser || settings.senderEmail || '');
    setReentryAppPass('');
    setAppPassError(null);
    setShowAppPassModal(true);
  };

  const handleSaveReenteredAppPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = reentryEmail.trim();
    const cleanPass = reentryAppPass.replace(/\s+/g, '').trim();
    if (!cleanEmail || !cleanPass) {
      setAppPassError('প্রেরকের Gmail এবং ১৬-অক্ষরের App Password দুটোই দিন।');
      return;
    }
    setSavingAppPass(true);
    setAppPassError(null);
    try {
      const res = await connectIntegration(
        'gmail',
        {
          method: 'smtp',
          senderEmail: cleanEmail,
          senderName: settings.senderName || 'KenaX BD Official',
        },
        {
          smtpPass: cleanPass,
        }
      );
      const nowIso = new Date().toISOString();
      if (res.ok) {
        const nextSettings: GmailAlertSettings = {
          ...settings,
          isConnected: true,
          connectionMethod: 'smtp',
          senderEmail: cleanEmail,
          smtpUser: cleanEmail,
          lastSuccessAt: nowIso,
          lastError: '',
          lastErrorAt: '',
        };
        await saveGmailAlertSettingsToDB(nextSettings).catch(() => {});
        invalidateEmailCache();
        setSettings(nextSettings);
        setHubLastError('');
        setShowAppPassModal(false);
        setReentryAppPass('');
        notify('success', res.result?.messageBn || 'Gmail App Password যাচাই ও সংযুক্ত হয়েছে।');
      } else {
        const failErr = res.result?.messageBn || res.error || 'SMTP লগইন ব্যর্থ হয়েছে — আবার পরীক্ষা করুন।';
        setAppPassError(failErr);
        setSettings((prev) => ({ ...prev, lastError: failErr, lastErrorAt: nowIso }));
        setHubLastError(failErr);
        const failLog: EmailLog = {
          id: `email-auth-fail-${Date.now()}`,
          to: cleanEmail,
          recipientRole: 'Super Admin',
          type: 'super_admin_audit_alert',
          templateName: 'SMTP Authentication Check',
          subject: 'Gmail SMTP Credential Verification',
          status: 'Failed',
          actorName: currentStaff?.name || 'Owner',
          actorRole: currentRole,
          timestamp: nowIso,
          error: failErr,
          deliveryMethod: 'smtp',
        };
        setLogs((prev) => [failLog, ...prev]);
      }
    } catch (err: any) {
      setAppPassError(err?.message || 'App Password যাচাই করা যায়নি।');
    } finally {
      setSavingAppPass(false);
    }
  };

  // Toggle global master switch cleanly
  const handleToggleMasterSwitch = async () => {
    try {
      const nextSettings: GmailAlertSettings = {
        ...settings,
        enabled: !settings.enabled,
      };
      await saveGmailAlertSettingsToDB(nextSettings);
      invalidateEmailCache();
      setSettings(nextSettings);
      dispatchIntegrationsUpdated();
      onRecordAudit?.(
        'Gmail Master Switch Updated',
        'Gmail Alerts',
        'master-switch',
        `অটোমেটেড ইমেইল ${nextSettings.enabled ? 'চালু' : 'বন্ধ'} করা হয়েছে`
      );
      notify('success', `অটোমেটেড ইমেইল ${nextSettings.enabled ? 'চালু' : 'বন্ধ'} হয়েছে।`);
    } catch (err: any) {
      notify('error', err?.message || 'সেটিংস পরিবর্তন করা যায়নি।');
    }
  };

  // §4 Activity Log computed stats & chart data
  const hasAnySimulatedLogs = useMemo(
    () => logs.some((l) => l.status === 'Simulated'),
    [logs]
  );

  const todaySentCount = useMemo(() => getTodaySentCount(logs), [logs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (logRoleFilter !== 'all') {
        const role = (l.recipientRole || '').toLowerCase();
        if (logRoleFilter === 'Customer' && role !== 'customer') return false;
        if (logRoleFilter === 'Super Admin' && role !== 'super admin') return false;
        if (logRoleFilter === 'Staff' && (role === 'customer' || role === 'super admin'))
          return false;
      }
      if (logStatusFilter !== 'all' && l.status !== logStatusFilter) return false;
      if (!q) return true;
      return (
        (l.to || l.recipient || '').toLowerCase().includes(q) ||
        (l.subject || '').toLowerCase().includes(q) ||
        (l.templateName || '').toLowerCase().includes(q) ||
        (l.orderId || '').toLowerCase().includes(q) ||
        (l.error || l.errorMessage || '').toLowerCase().includes(q)
      );
    });
  }, [logs, logSearch, logRoleFilter, logStatusFilter]);

  const logAnalytics = useMemo(() => {
    const total = logs.length;
    const delivered = logs.filter((l) => l.status === 'Delivered' || l.status === 'Sent').length;
    const failed = logs.filter((l) => l.status === 'Failed').length;
    const customer = logs.filter((l) => (l.recipientRole || '').toLowerCase() === 'customer').length;
    const superAdmin = logs.filter((l) => (l.recipientRole || '').toLowerCase() === 'super admin').length;
    const staff = Math.max(0, total - customer - superAdmin);

    // Last 7 days daily bar chart
    const dayBuckets: { label: string; count: number }[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
      const count = logs.filter((l) => {
        const raw = l.timestamp || l.sentDate || '';
        return raw.slice(0, 10) === key;
      }).length;
      dayBuckets.push({ label, count });
    }
    const maxDay = Math.max(1, ...dayBuckets.map((b) => b.count));

    return {
      total,
      delivered,
      failed,
      deliveredPct: total > 0 ? Math.round((delivered / total) * 100) : 0,
      failedPct: total > 0 ? Math.round((failed / total) * 100) : 0,
      customer,
      staff,
      superAdmin,
      dayBuckets,
      maxDay,
    };
  }, [logs]);

  // §4 Retention calculations
  const activeRetentionDays = useMemo(() => {
    if (retentionMode === 'never') return 0;
    if (retentionMode === 'custom') return Math.max(1, Number(customRetentionDays) || 1);
    return Number(retentionMode);
  }, [retentionMode, customRetentionDays]);

  const expiredIdsPreview = useMemo(
    () => getExpiredLogIds(logs, activeRetentionDays),
    [logs, activeRetentionDays]
  );

  const exportLogsJson = () => {
    const blob = new Blob([JSON.stringify(logs, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-email-logs-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportLogsCsv = () => {
    const header = ['id', 'timestamp', 'recipient_masked', 'role', 'template', 'subject', 'status', 'error'];
    const rows = logs.map((l) =>
      [
        l.id,
        l.timestamp || l.sentDate || '',
        maskEmailAddress(l.to || l.recipient),
        l.recipientRole || '',
        l.templateName || l.type || '',
        (l.subject || '').replace(/"/g, '""'),
        l.status,
        (l.error || l.errorMessage || '').replace(/"/g, '""'),
      ]
        .map((c) => `"${c}"`)
        .join(',')
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kenax-email-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveRetention = async () => {
    if (!isStrictSuperAdmin) return;
    setSavingRetention(true);
    try {
      const daysVal = activeRetentionDays > 0 ? activeRetentionDays : null;
      const updated: GmailAlertSettings = {
        ...settings,
        logRetentionDays: daysVal,
      };
      await saveGmailAlertSettingsToDB(updated);
      invalidateEmailCache();
      setSettings(updated);
      if (daysVal && expiredIdsPreview.length > 0) {
        await deleteEmailLogsBatchFromDB(expiredIdsPreview);
        const fresh = await getEmailLogsFromDB(250).catch(() => []);
        setLogs(fresh);
      }
      onRecordAudit?.(
        'Email Log Retention Updated',
        'Gmail Alerts',
        'retention',
        daysVal
          ? `${daysVal} দিনের পুরনো লগ অটো-ডিলিট চালু করা হয়েছে`
          : 'লগ অটো-ডিলিট বন্ধ (কখনো নয়) রাখা হয়েছে'
      );
      notify('success', daysVal ? `${daysVal} দিন রিটেনশন সেভ হয়েছে।` : 'অটো-ডিলিট বন্ধ (কখনো নয়) সেভ হয়েছে।');
    } catch (err: any) {
      notify('error', err?.message || 'রিটেনশন সেটিংস সেভ করা যায়নি।');
    } finally {
      setSavingRetention(false);
    }
  };

  const handleManualPurgeAllOld = async (mode: 'expired' | 'all') => {
    if (!isStrictSuperAdmin) return;
    setPurging(true);
    try {
      const targetIds = mode === 'expired' ? expiredIdsPreview : logs.map((l) => l.id);
      if (targetIds.length > 0) {
        await deleteEmailLogsBatchFromDB(targetIds);
        const fresh = await getEmailLogsFromDB(250).catch(() => []);
        setLogs(fresh);
        onRecordAudit?.(
          'Email Logs Purged',
          'Gmail Alerts',
          'purge',
          `${targetIds.length}টি ইমেইল লগ স্থায়ীভাবে মুছে ফেলা হয়েছে`
        );
        notify('success', `${targetIds.length}টি লগ মুছে ফেলা হয়েছে।`);
      } else {
        notify('error', 'মুছে ফেলার মতো কোনো লগ পাওয়া যায়নি।');
      }
      setShowPurgeConfirm(false);
    } catch (err: any) {
      notify('error', err?.message || 'লগ মুছে ফেলা যায়নি।');
    } finally {
      setPurging(false);
    }
  };

  // §5 Email Footer save handler with format validation
  const handleSaveFooter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      setFooterError('Permissions ট্যাবে "টেমপ্লেট সম্পাদনা" পারমিশন বন্ধ রয়েছে।');
      return;
    }
    setFooterError(null);
    const cleanPhone = footerHotline.trim();
    const cleanEmail = footerEmail.trim();
    const cleanStore = footerStoreName.trim() || 'KenaX BD';
    const cleanAddr = footerAddress.trim();

    if (cleanPhone && !/^[+\d\s()\-/]{6,40}$/.test(cleanPhone)) {
      setFooterError('ফোন নম্বরটি সঠিক ফরম্যাটে দিন (যেমন: +880 1887-713212)।');
      return;
    }
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setFooterError('সঠিক ইমেইল ঠিকানা দিন (যেমন: kenaxbd@gmail.com)।');
      return;
    }

    setSavingFooter(true);
    try {
      const updated: GmailAlertSettings = {
        ...settings,
        footerStoreName: cleanStore,
        footerHotline: cleanPhone,
        footerEmail: cleanEmail,
        footerAddress: cleanAddr,
        footerTrustText: footerTrustText.trim(),
      };
      await saveGmailAlertSettingsToDB(updated);
      invalidateEmailCache();
      setSettings(updated);
      setRawDbSettings(updated);
      onRecordAudit?.(
        'Email Footer Updated',
        'Gmail Alerts',
        'footer',
        `ইমেইল ফুটার আপডেট: ${cleanStore} | ${cleanPhone} | ${cleanEmail}`
      );
      notify('success', 'ইমেইল ফুটার সফলভাবে সংরক্ষিত হয়েছে।');
    } catch (err: any) {
      setFooterError(err?.message || 'ইমেইল ফুটার সেভ করা যায়নি।');
    } finally {
      setSavingFooter(false);
    }
  };

  // Disconnected state guard (§0A Visibility Gate) — only after initial snapshot/refresh confirms disconnection
  if (!refreshing && !isTabActiveInIntegration) {
    return (
      <div className="max-w-2xl mx-auto my-8 p-6 rounded-2xl bg-white border border-slate-200 shadow-2xs text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
          <Mail className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Gmail অ্যালার্ট ও টেমপ্লেট</h1>
        <p className="text-sm text-slate-600">
          Gmail ইন্টিগ্রেশন বর্তমানে সংযুক্ত নয়। আপনার সব টেমপ্লেট ({audienceCounts.total}টি), লগ ({logs.length}টি) ও ফুটার ডেটা সংরক্ষিত আছে — Integration ট্যাব থেকে পুনরায় সংযুক্ত করুন।
        </p>
        {onNavigateToIntegration && (
          <button
            type="button"
            onClick={onNavigateToIntegration}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-sm font-semibold cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
            <span>Integration ট্যাবে যান</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-5 pb-10">
      {/* Clean Single Header — NO eyebrow pill, NO subtitles, NO duplicate headings */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-[#0F766E] text-white flex items-center justify-center shrink-0">
            <Mail className="w-5 h-5" />
          </div>
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Gmail অ্যালার্ট ও টেমপ্লেট
            </h1>
            <span
              className={`px-2.5 py-0.5 rounded-lg border text-xs font-semibold ${
                hasVisibleAuthFailure
                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                  : connectionInfo.status === 'connected'
                    ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
              }`}
            >
              {hasVisibleAuthFailure ? 'লগইন ব্যর্থ' : connectionInfo.labelBn}
            </span>
            {refreshing && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0F766E]" />
                <span>আপডেট হচ্ছে...</span>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="px-3 py-1.5 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30 text-xs font-semibold text-slate-800">
            মালিকের মিরর: {settings.superAdminEmail || 'সেট নেই'}
          </span>

          <button
            type="button"
            onClick={handleToggleMasterSwitch}
            className={`h-9 px-3.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
              settings.enabled
                ? 'bg-[#0F766E] border-[#0F766E] text-white'
                : 'bg-slate-100 border-slate-200 text-slate-700'
            }`}
          >
            {settings.enabled ? 'মাস্টার সুইচ: চালু' : 'মাস্টার সুইচ: বন্ধ'}
          </button>

          {onNavigateToIntegration && (
            <button
              type="button"
              onClick={onNavigateToIntegration}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              সংযোগ সেটিংস
            </button>
          )}
        </div>
      </div>

      {/* Sub-view navigation (4 clean tabs, no SMTP sub-screen) */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'templates', label: `টেমপ্লেট (${audienceCounts.total})` },
            { id: 'triggers', label: `ট্রিগার ম্যাপিং (${GMAIL_TRIGGER_DEFINITIONS.length})` },
            { id: 'logs', label: `অ্যাক্টিভিটি লগ (${logs.length})` },
            { id: 'footer', label: 'ইমেইল ফুটার' },
          ] as { id: SubView; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setSubView(tab.id);
              if (tab.id !== 'templates') setEditingId(null);
            }}
            className={`h-9 px-4 rounded-xl text-xs sm:text-sm font-semibold border transition-colors cursor-pointer ${
              subView === tab.id
                ? 'bg-[#0F766E] border-[#0F766E] text-white shadow-2xs'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-[#FFF9EC]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {hasVisibleAuthFailure && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm font-bold text-rose-900">
                Gmail লগইন ব্যর্থ হয়েছে — অ্যাপ পাসওয়ার্ড আবার দিন
              </div>
              <div className="text-xs text-rose-700 break-all">
                {connectionInfo.lastError || hubLastError}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleOpenAppPassModal}
            className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            অ্যাপ পাসওয়ার্ড আবার দিন
          </button>
        </div>
      )}

      {showAppPassModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveReenteredAppPassword}
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Gmail অ্যাপ পাসওয়ার্ড আবার দিন
              </h3>
              <button
                type="button"
                onClick={() => setShowAppPassModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  প্রেরকের Gmail
                </label>
                <input
                  type="email"
                  required
                  value={reentryEmail}
                  onChange={(e) => setReentryEmail(e.target.value)}
                  placeholder="yourstore@gmail.com"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  নতুন ১৬-অক্ষরের Google App Password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={reentryAppPass}
                  onChange={(e) => setReentryAppPass(e.target.value)}
                  placeholder="••••••••••••••••"
                  className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm text-slate-900"
                />
              </div>
              {appPassError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {appPassError}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAppPassModal(false)}
                className="h-9 px-3.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={savingAppPass}
                className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingAppPass ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                <span>যাচাই ও সংরক্ষণ করুন</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            toast.tone === 'success'
              ? 'bg-[#0F766E]/10 border-[#0F766E]/25 text-[#0F766E]'
              : 'bg-rose-50 border-rose-200 text-rose-700'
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

      {/* ==================================================================== */}
      {/* VIEW 1 & 3: AUDIENCE TEMPLATES LIST + CLEAN RESPONSIVE EDITOR        */}
      {/* ==================================================================== */}
      {subView === 'templates' && !editingId && (
        <div className="space-y-5">
          {/* Search + Audience Filter + New Template Button */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={templateSearch}
                onChange={(e) => setTemplateSearch(e.target.value)}
                placeholder="টেমপ্লেট খুঁজুন..."
                className="w-full h-11 sm:h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `সব (${audienceCounts.total})` },
                    { id: 'user', label: `কাস্টমার (${audienceCounts.user})` },
                    { id: 'staff', label: `স্টাফ (${audienceCounts.staff})` },
                    { id: 'super_admin', label: `সুপার অ্যাডমিন (${audienceCounts.superAdmin})` },
                  ] as { id: AudienceFilter; label: string }[]
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setAudienceFilter(f.id)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                      audienceFilter === f.id
                        ? 'bg-[#0F766E] border-[#0F766E] text-white'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={!canEdit}
                onClick={() => {
                  setNewTplName('');
                  setNewTplCategory(audienceFilter === 'all' ? 'user' : audienceFilter);
                  setShowCreateModal(true);
                }}
                className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" strokeWidth={2.25} />
                <span>নতুন টেমপ্লেট</span>
              </button>
            </div>
          </div>

          {!canEdit && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
              Permissions ট্যাবে &ldquo;টেমপ্লেট সম্পাদনা&rdquo; বন্ধ থাকায় পরিবর্তন নিষ্ক্রিয় রয়েছে।
            </div>
          )}

          {/* Audience Sections — Clean Minimal Rows (ONLY Template Name + Switch Toggle) */}
          {(
            [
              {
                key: 'user',
                title: `কাস্টমার (${groupedTemplates.user.length})`,
                icon: Users,
                items: groupedTemplates.user,
              },
              {
                key: 'staff',
                title: `স্টাফ (${groupedTemplates.staff.length})`,
                icon: UserCheck,
                items: groupedTemplates.staff,
              },
              {
                key: 'super_admin',
                title: `সুপার অ্যাডমিন (${groupedTemplates.super_admin.length})`,
                icon: Crown,
                items: groupedTemplates.super_admin,
              },
            ] as const
          )
            .filter((sec) => audienceFilter === 'all' || audienceFilter === sec.key)
            .map((section) => {
              const SectionIcon = section.icon;
              return (
                <div key={section.key} className="space-y-2.5">
                  <div className="flex items-center gap-2 px-1">
                    <SectionIcon className="w-4 h-4 text-[#0F766E]" />
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      {section.title}
                    </h2>
                  </div>

                  {section.items.length === 0 ? (
                    <div className="p-5 rounded-2xl bg-white border border-slate-200 text-center text-xs text-slate-500">
                      কোনো টেমপ্লেট নেই।
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                      {section.items.map((tpl) => {
                        const isOn = tpl.enabled !== false;
                        return (
                          <div
                            key={tpl.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => openEditor(tpl)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openEditor(tpl);
                              }
                            }}
                            className="min-h-[56px] px-4 py-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-[#0F766E]/60 hover:bg-[#FFF9EC]/40 transition-colors flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {getTemplateDisplayName(tpl)}
                            </span>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={isOn}
                              aria-label={getTemplateDisplayName(tpl)}
                              disabled={!canEdit}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleTemplateEnabled(tpl);
                              }}
                              className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-end cursor-pointer disabled:opacity-50 shrink-0"
                            >
                              <span
                                className={`relative inline-flex h-6 w-11 items-center rounded-full border-2 border-transparent transition-colors ${
                                  isOn ? 'bg-[#0F766E]' : 'bg-slate-300'
                                }`}
                              >
                                <span
                                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                                    isOn ? 'translate-x-5' : 'translate-x-0'
                                  }`}
                                />
                              </span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      )}

      {/* §3 TEMPLATE EDITOR (Full-screen sheet on mobile, Clean side-by-side on desktop) */}
      {subView === 'templates' && editingId && editingTemplate && (
        <div className="fixed inset-0 z-50 bg-[#FFF9EC] overflow-y-auto p-3.5 md:static md:inset-auto md:z-auto md:bg-transparent md:p-0 space-y-4">
          {/* Top Bar */}
          <div className="sticky top-0 z-10 md:static bg-white md:bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setEditingId(null)}
                className="min-h-[44px] md:min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                ← ফিরুন
              </button>
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {getTemplateDisplayName(editingTemplate)}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="min-h-[44px] md:min-h-[36px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editEnabled}
                  disabled={!canEdit}
                  onChange={(e) => setEditEnabled(e.target.checked)}
                  className="accent-[#0F766E] w-4 h-4"
                />
                <span>সক্রিয়</span>
              </label>

              <button
                type="button"
                disabled={!canEdit}
                onClick={() => handleDuplicateTemplate(editingTemplate)}
                className="min-h-[44px] md:min-h-[36px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-[#FFF9EC] text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>কপি</span>
              </button>

              <button
                type="button"
                disabled={!canSendTest || isTemplateBlankDraft(editingTemplate)}
                onClick={() => setShowTestConfirm(true)}
                className="min-h-[44px] md:min-h-[36px] px-3 rounded-xl border border-[#F2A007] bg-[#FFF9EC] hover:bg-[#F2A007]/15 text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 text-[#b45309]" />
                <span>টেস্ট পাঠান</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start pb-6 md:pb-0">
            {/* Left: Clean Ordered Form */}
            <form
              onSubmit={handleSaveTemplate}
              className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0"
            >
              {editingTemplate.isCustomDuplicate && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    টেমপ্লেটের নাম
                  </label>
                  <input
                    type="text"
                    value={editTitle}
                    disabled={!canEdit}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  বিষয়
                </label>
                <input
                  type="text"
                  value={editSubjectChip}
                  disabled={!canEdit}
                  onFocus={() => setActiveChipField('subject')}
                  onChange={(e) => setEditSubjectChip(e.target.value)}
                  placeholder="ইমেইলের বিষয় লিখুন"
                  className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              {/* Clickable Bangla Variable Chips (NO {{...}} anywhere in UI) */}
              <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30 space-y-2">
                <div className="text-xs font-bold text-slate-800">
                  তথ্য যোগ করুন ({activeChipField === 'subject' ? 'বিষয়' : activeChipField === 'headline' ? 'শুভেচ্ছা বার্তা' : activeChipField === 'highlight' ? 'বিশেষ তথ্য বাক্স' : activeChipField === 'footerNote' ? 'বটম নোট' : 'মূল বার্তা'}):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {editorAvailableChips.map((chip) => (
                    <button
                      key={chip.key + chip.chipLabel}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => insertBanglaChip(chip.chipLabel)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white border border-[#0F766E]/30 hover:border-[#0F766E] hover:bg-[#0F766E]/5 text-[#0F766E] text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {chip.chipLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  মূল বার্তা
                </label>
                <textarea
                  rows={5}
                  value={editBodyChip}
                  disabled={!canEdit}
                  onFocus={() => setActiveChipField('body')}
                  onChange={(e) => setEditBodyChip(e.target.value)}
                  placeholder="গ্রাহকের মূল বার্তা লিখুন..."
                  className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              {/* Collapsible Additional Options */}
              <div className="border-t border-slate-100 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdvancedOptions((v) => !v)}
                  className="min-h-[40px] w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <span>অতিরিক্ত অপশন</span>
                  {showAdvancedOptions ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>

                {showAdvancedOptions && (
                  <div className="mt-3 space-y-3 pt-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        শুভেচ্ছা বার্তা
                      </label>
                      <input
                        type="text"
                        value={editHeadlineChip}
                        disabled={!canEdit}
                        onFocus={() => setActiveChipField('headline')}
                        onChange={(e) => setEditHeadlineChip(e.target.value)}
                        placeholder="প্রিয় [কাস্টমারের নাম],"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        বিশেষ তথ্য বাক্স
                      </label>
                      <textarea
                        rows={2}
                        value={editHighlightChip}
                        disabled={!canEdit}
                        onFocus={() => setActiveChipField('highlight')}
                        onChange={(e) => setEditHighlightChip(e.target.value)}
                        placeholder="গুরুত্বপূর্ণ কোনো তথ্য থাকলে লিখুন..."
                        className="w-full p-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          বাটনের লেখা
                        </label>
                        <input
                          type="text"
                          value={editButtonTextChip}
                          disabled={!canEdit}
                          onChange={(e) => setEditButtonTextChip(e.target.value)}
                          placeholder="অর্ডার দেখুন"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          বাটনের লিংক
                        </label>
                        <input
                          type="text"
                          value={editButtonUrlChip}
                          disabled={!canEdit}
                          onChange={(e) => setEditButtonUrlChip(e.target.value)}
                          placeholder="https://kenaxbd.ai.studio"
                          className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        বটম নোট
                      </label>
                      <input
                        type="text"
                        value={editFooterNoteChip}
                        disabled={!canEdit}
                        onFocus={() => setActiveChipField('footerNote')}
                        onChange={(e) => setEditFooterNoteChip(e.target.value)}
                        placeholder="যেকোনো সহায়ক নোট (ঐচ্ছিক)"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="min-h-[44px] md:min-h-[38px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingTemplate || !canEdit}
                  className="min-h-[44px] md:min-h-[38px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingTemplate && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>সেভ</span>
                </button>
              </div>
            </form>

            {/* Right: Side-by-Side Live Preview with Desktop/Mobile Toggle & Live §5 Footer */}
            <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 min-w-0">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                <span className="text-sm font-bold text-slate-900">লাইভ প্রিভিউ</span>
                <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                      previewDevice === 'desktop'
                        ? 'bg-[#0F766E] text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>ডেস্কটপ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                      previewDevice === 'mobile'
                        ? 'bg-[#0F766E] text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>মোবাইল</span>
                  </button>
                </div>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 break-words">
                <strong>বিষয়:</strong> {livePreviewOutput.subject || '(বিষয় খালি)'}
              </div>

              <div className="overflow-x-auto bg-slate-100 rounded-xl p-2 flex justify-center">
                <iframe
                  title="Email Live Preview"
                  sandbox="allow-same-origin"
                  srcDoc={livePreviewOutput.html}
                  style={{
                    width: previewDevice === 'mobile' ? '380px' : '100%',
                    maxWidth: '600px',
                    height: '620px',
                  }}
                  className="rounded-lg border border-slate-200 bg-white"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create New Template Modal (Bottom sheet on mobile, Popup on desktop) */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreateTemplate}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">নতুন টেমপ্লেট তৈরি</h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                টেমপ্লেটের নাম *
              </label>
              <input
                type="text"
                required
                value={newTplName}
                onChange={(e) => setNewTplName(e.target.value)}
                placeholder="যেমন: বিশেষ অফার বার্তা"
                className="w-full h-11 sm:h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                ক্যাটাগরি
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'user', label: 'কাস্টমার' },
                    { id: 'staff', label: 'স্টাফ' },
                    { id: 'super_admin', label: 'সুপার অ্যাডমিন' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setNewTplCategory(cat.id)}
                    className={`min-h-[44px] sm:min-h-[38px] px-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                      newTplCategory === cat.id
                        ? 'bg-[#0F766E] border-[#0F766E] text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={creatingTpl || !newTplName.trim()}
                className="min-h-[44px] sm:min-h-[38px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {creatingTpl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>তৈরি করুন</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Editor Test-Send Confirmation Modal */}
      {showTestConfirm && editingTemplate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">টেস্ট ইমেইল পাঠাবেন?</h3>
            <p className="text-xs text-slate-700 leading-relaxed">
              &ldquo;{getTemplateDisplayName(editingTemplate)}&rdquo; টেমপ্লেটটি নমুনা তথ্যসহ নিচের ঠিকানায় পাঠানো হবে:
            </p>
            <div className="p-3 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/30 text-sm font-bold text-slate-900 break-all">
              প্রাপক: {settings.superAdminEmail || currentStaff?.email || 'অজানা'}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTestConfirm(false)}
                className="h-9 px-4 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={sendingTest}
                onClick={handleConfirmEditorTestSend}
                className="h-9 px-4 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {sendingTest && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>হ্যাঁ, টেস্ট ইমেইল পাঠান</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 2: TRIGGERS <-> TEMPLATES <-> PERMISSIONS MAPPING               */}
      {/* ==================================================================== */}
      {subView === 'triggers' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {GMAIL_TRIGGER_DEFINITIONS.map((trig) => {
              const permItem = permissions.items.find(
                (i) => i.key === trig.builtInPermissionKey
              );
              const permEnabled = permItem ? permItem.enabled : true;
              const trigSettingEnabled = trig.settingField
                ? settings[trig.settingField] !== false
                : true;
              const isEffectivelyOn = permEnabled && trigSettingEnabled;

              return (
                <div
                  key={trig.key}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-[#0F766E]/10 text-[#0F766E] flex items-center justify-center shrink-0">
                        <Zap className="w-4 h-4" />
                      </div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {trig.labelBn}
                      </h3>
                    </div>

                    <span
                      className={`px-2.5 py-0.5 rounded-lg border text-xs font-semibold shrink-0 ${
                        isEffectivelyOn
                          ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {isEffectivelyOn ? 'সক্রিয়' : 'পারমিশনে বন্ধ'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">Permissions গেট:</span>{' '}
                    {trig.builtInPermissionLabelBn} ({permEnabled ? 'অনুমোদিত' : 'ব্লকড'})
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-slate-800">যেসব টেমপ্লেট পাঠায়:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {trig.templateIds.map((tid) => {
                        const tpl = templates[tid] || DEFAULT_EMAIL_TEMPLATES[tid];
                        if (!tpl) return null;
                        const blank = isTemplateBlankDraft(tpl);
                        return (
                          <button
                            key={tid}
                            type="button"
                            onClick={() => {
                              setSubView('templates');
                              openEditor(tpl);
                            }}
                            className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                              blank
                                ? 'bg-amber-50 border-amber-200 text-amber-800'
                                : 'bg-[#FFF9EC] border-[#F2A007]/30 text-slate-800 hover:border-[#0F766E]'
                            }`}
                          >
                            {getTemplateDisplayName(tpl)}
                            {blank ? ' (খালি)' : ''}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {orphanTemplates.length > 0 && (
            <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF9EC]/70 border border-[#F2A007]/30 space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <AlertTriangle className="w-4 h-4 text-[#b45309]" />
                <span>কোনো ট্রিগারের সাথে যুক্ত নয় ({orphanTemplates.length})</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {orphanTemplates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSubView('templates');
                      openEditor(t);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:border-[#0F766E] cursor-pointer"
                  >
                    {getTemplateDisplayName(t)} · কোনো trigger নেই
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 4: ACTIVITY LOGS + ANALYTICS (HONEST AT ZERO) + RETENTION CARD  */}
      {/* ==================================================================== */}
      {subView === 'logs' && (
        <div className="space-y-5">
          {/* Health line + Daily counter */}
          <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0F766E]">
                <Clock className="w-3.5 h-3.5" />
                <span>
                  সর্বশেষ প্রেরণ: {connectionInfo.lastSuccessAt ? formatDateBn(connectionInfo.lastSuccessAt) : 'এখনো কোনো প্রেরণ নেই'}
                </span>
              </span>
              {connectionInfo.lastError && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700 break-all">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    সর্বশেষ ত্রুটি: {connectionInfo.lastError}
                  </span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="px-3 py-1 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/35 text-xs font-bold text-slate-900">
                আজ পাঠানো হয়েছে: {todaySentCount}
              </span>
              <button
                type="button"
                onClick={hydrateAll}
                className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>রিফ্রেশ</span>
              </button>
            </div>
          </div>

          {/* Analytics Strip + Honest SVG Charts (ONLY in Activity Logs tab) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-white border border-slate-200">
              <div className="text-xs font-semibold text-slate-500">মোট রেকর্ড</div>
              <div className="text-2xl font-bold text-slate-900 mt-1">{logAnalytics.total}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white border border-slate-200">
              <div className="text-xs font-semibold text-slate-500">সফল প্রেরণ</div>
              <div className="text-2xl font-bold text-[#0F766E] mt-1">{logAnalytics.delivered}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white border border-slate-200">
              <div className="text-xs font-semibold text-slate-500">ব্যর্থ প্রচেষ্টা</div>
              <div className="text-2xl font-bold text-rose-600 mt-1">{logAnalytics.failed}</div>
            </div>
            <div className="p-4 rounded-2xl bg-white border border-slate-200">
              <div className="text-xs font-semibold text-slate-500">আজ পাঠানো হয়েছে</div>
              <div className="text-2xl font-bold text-[#b45309] mt-1">{todaySentCount}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Chart 1: Status Breakdown */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
              <div className="text-sm font-bold text-slate-900">ডিসপ্যাচ স্ট্যাটাস</div>
              {logAnalytics.total === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  এখনো কোনো প্রেরণ ডেটা নেই।
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-4">
                    <svg viewBox="0 0 100 100" className="w-24 h-24 shrink-0">
                      <circle
                        cx="50"
                        cy="50"
                        r="38"
                        fill="transparent"
                        stroke="#DC2626"
                        strokeWidth="16"
                        onClick={() => setLogStatusFilter((prev) => (prev === 'Failed' ? 'all' : 'Failed'))}
                        className="cursor-pointer"
                      />
                      <circle
                        cx="50"
                        cy="50"
                        r="38"
                        fill="transparent"
                        stroke="#0F766E"
                        strokeWidth="16"
                        strokeDasharray={`${(logAnalytics.delivered / logAnalytics.total) * 238.76} 238.76`}
                        transform="rotate(-90 50 50)"
                        onClick={() =>
                          setLogStatusFilter((prev) => (prev === 'Delivered' ? 'all' : 'Delivered'))
                        }
                        className="cursor-pointer"
                      />
                    </svg>
                    <div className="space-y-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          setLogStatusFilter((p) => (p === 'Delivered' ? 'all' : 'Delivered'))
                        }
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#0F766E]" />
                        <span>সফল: {logAnalytics.delivered} ({logAnalytics.deliveredPct}%)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLogStatusFilter((p) => (p === 'Failed' ? 'all' : 'Failed'))}
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <span className="w-2.5 h-2.5 rounded-xs bg-rose-600" />
                        <span>ব্যর্থ: {logAnalytics.failed} ({logAnalytics.failedPct}%)</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    ফিল্টার করতে চার্টের অংশে বা লেবেলে ক্লিক করুন।
                  </p>
                </>
              )}
            </div>

            {/* Chart 2: Audience Breakdown */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
              <div className="text-sm font-bold text-slate-900">প্রাপক অনুযায়ী ইমেইল</div>
              {logAnalytics.total === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  এখনো কোনো প্রাপক ডেটা নেই।
                </div>
              ) : (
                <div className="space-y-2.5 pt-1">
                  {[
                    { key: 'Customer', label: 'কাস্টমার', count: logAnalytics.customer, color: '#0F766E' },
                    { key: 'Staff', label: 'স্টাফ', count: logAnalytics.staff, color: '#334155' },
                    { key: 'Super Admin', label: 'সুপার অ্যাডমিন', count: logAnalytics.superAdmin, color: '#F2A007' },
                  ].map((row) => {
                    const pct = Math.round((row.count / logAnalytics.total) * 100);
                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => setLogRoleFilter((p) => (p === row.key ? 'all' : row.key))}
                        className="w-full text-left space-y-1 cursor-pointer"
                      >
                        <div className="flex justify-between text-xs font-semibold text-slate-700">
                          <span>{row.label}</span>
                          <span>{row.count} ({pct}%)</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            style={{ width: `${pct}%`, backgroundColor: row.color }}
                            className="h-full rounded-full"
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Chart 3: Daily Volume (7 Days) */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
              <div className="text-sm font-bold text-slate-900">দৈনিক প্রেরণ (৭ দিন)</div>
              {logAnalytics.total === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  এখনো কোনো দৈনিক রেকর্ড নেই।
                </div>
              ) : (
                <div className="h-28 flex items-end gap-2 pt-2">
                  {logAnalytics.dayBuckets.map((b, i) => {
                    const hPct = Math.round((b.count / logAnalytics.maxDay) * 100);
                    return (
                      <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                        <div className="text-[10px] font-semibold text-slate-600">{b.count}</div>
                        <div className="w-full h-16 bg-slate-100 rounded-md flex items-end overflow-hidden">
                          <div
                            style={{ height: `${hPct}%` }}
                            className="w-full bg-[#0F766E] rounded-t-sm"
                          />
                        </div>
                        <div className="text-[10px] text-slate-500 truncate w-full text-center">
                          {b.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Super-Admin-Only Retention Card */}
          {isStrictSuperAdmin && (
            <div className="p-4 sm:p-5 rounded-2xl bg-[#FFF9EC]/70 border border-[#F2A007]/35 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#0F766E]" />
                  <h3 className="text-sm font-bold text-slate-900">লগ সংরক্ষণ ও রিটেনশন</h3>
                </div>
                <span className="text-xs font-semibold text-slate-700">
                  বর্তমান লগ: {logs.length} · পরবর্তী অটো-ডিলিটে মুছবে: {expiredIdsPreview.length}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    { id: 'never', label: 'কখনো নয়' },
                    { id: '7', label: '৭ দিন' },
                    { id: '10', label: '১০ দিন' },
                    { id: '30', label: '৩০ দিন' },
                    { id: 'custom', label: 'কাস্টম দিন' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRetentionMode(opt.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold border cursor-pointer ${
                      retentionMode === opt.id
                        ? 'bg-[#0F766E] border-[#0F766E] text-white'
                        : 'bg-white border-slate-200 text-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}

                {retentionMode === 'custom' && (
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={customRetentionDays}
                    onChange={(e) => setCustomRetentionDays(Number(e.target.value) || 1)}
                    className="w-20 h-8 px-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                  />
                )}

                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  <button
                    type="button"
                    disabled={savingRetention}
                    onClick={handleSaveRetention}
                    className="h-8 px-3.5 rounded-lg bg-[#0F766E] hover:bg-[#0D625B] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {savingRetention ? 'সেভ হচ্ছে...' : 'রিটেনশন সেভ করুন'}
                  </button>
                  <button
                    type="button"
                    disabled={logs.length === 0}
                    onClick={() => setShowPurgeConfirm(true)}
                    className="h-8 px-3 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>ম্যানুয়াল ডিলিট</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Log Search + Role/Status Filters */}
          <div className="p-4 rounded-2xl bg-white border border-slate-200 flex flex-col md:flex-row gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="প্রাপক, টেমপ্লেট, অর্ডার বা ত্রুটির কারণ খুঁজুন..."
                className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logRoleFilter}
                onChange={(e) => setLogRoleFilter(e.target.value)}
                className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                <option value="all">সব ভূমিকা</option>
                <option value="Customer">কাস্টমার</option>
                <option value="Staff">স্টাফ</option>
                <option value="Super Admin">সুপার অ্যাডমিন</option>
              </select>

              <select
                value={logStatusFilter}
                onChange={(e) => setLogStatusFilter(e.target.value)}
                className="h-9 px-3 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
              >
                <option value="all">সব স্ট্যাটাস</option>
                <option value="Delivered">সফল</option>
                <option value="Sent">পাঠানো হয়েছে</option>
                <option value="Failed">ব্যর্থ</option>
                {hasAnySimulatedLogs && <option value="Simulated">পুরনো রেকর্ড</option>}
              </select>
            </div>
          </div>

          {hasAnySimulatedLogs && logStatusFilter === 'Simulated' && (
            <p className="text-xs text-slate-500 px-1">
              দ্রষ্টব্য: নতুন আপডেটের আগে সেভ হওয়া পুরনো সিমুলেটেড রেকর্ডগুলোই এখানে দেখানো হচ্ছে।
            </p>
          )}

          {/* Logs List (Mobile Cards + Desktop Table) */}
          {filteredLogs.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white border border-slate-200 text-center text-sm text-slate-500">
              কোনো ইমেইল অ্যাক্টিভিটি লগ পাওয়া যায়নি।
            </div>
          ) : (
            <div className="rounded-2xl bg-white border border-slate-200 overflow-hidden">
              {/* Mobile stacked cards (< md) */}
              <div className="md:hidden divide-y divide-slate-100">
                {filteredLogs.map((log) => (
                  <div key={log.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {maskEmailAddress(log.to || log.recipient)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatDateBn(log.timestamp || log.sentDate)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0 ${
                          log.status === 'Delivered' || log.status === 'Sent'
                            ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                            : log.status === 'Failed'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {log.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700">
                      {log.templateName || log.type} · {log.recipientRole || 'Customer'}
                      {log.attemptNumber === 2 && ' · ২য় প্রচেষ্টা'}
                    </div>
                    {(log.error || log.errorMessage) && (
                      <div className="text-xs text-rose-700 break-words">
                        কারণ: {log.error || log.errorMessage}
                      </div>
                    )}
                    {log.html && (
                      <button
                        type="button"
                        onClick={() => setPreviewLog(log)}
                        className="text-xs font-semibold text-[#0F766E] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>HTML দেখুন</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                      <th className="py-3 px-4">সময়</th>
                      <th className="py-3 px-4">প্রাপক (গোপন)</th>
                      <th className="py-3 px-4">ভূমিকা</th>
                      <th className="py-3 px-4">টেমপ্লেট</th>
                      <th className="py-3 px-4">স্ট্যাটাস ও বিবরণ</th>
                      <th className="py-3 px-4 text-right">প্রিভিউ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                          {formatDateBn(log.timestamp || log.sentDate)}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">
                          {maskEmailAddress(log.to || log.recipient)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-slate-700">
                          {log.recipientRole || 'Customer'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {log.templateName || log.type}
                          </div>
                          {log.orderId && (
                            <div className="text-[11px] text-slate-500">#{log.orderId}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                log.status === 'Delivered' || log.status === 'Sent'
                                  ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#0F766E]/25'
                                  : log.status === 'Failed'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              {log.status}
                            </span>
                            {log.attemptNumber === 2 && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                                রিট্রাই (প্রচেষ্টা ২)
                              </span>
                            )}
                          </div>
                          {(log.error || log.errorMessage) && (
                            <div className="mt-1 text-[11px] text-rose-700 break-words">
                              {log.error || log.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {log.html ? (
                            <button
                              type="button"
                              onClick={() => setPreviewLog(log)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>দেখুন</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Manual Purge Confirmation Modal (with Export Offered First) */}
      {showPurgeConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">ইমেইল লগ মুছে ফেলবেন?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              মুছে ফেলার আগে আপনি চাইলে সব লগ এক্সপোর্ট করে রাখতে পারেন।
            </p>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={exportLogsJson}
                className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON এক্সপোর্ট</span>
              </button>
              <button
                type="button"
                onClick={exportLogsCsv}
                className="h-8 px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV এক্সপোর্ট</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPurgeConfirm(false)}
                className="h-9 px-3.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              {expiredIdsPreview.length > 0 && (
                <button
                  type="button"
                  disabled={purging}
                  onClick={() => handleManualPurgeAllOld('expired')}
                  className="h-9 px-3.5 rounded-lg bg-[#F2A007] text-slate-950 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  মেয়াদোত্তীর্ণ ({expiredIdsPreview.length}) মুছুন
                </button>
              )}
              <button
                type="button"
                disabled={purging}
                onClick={() => handleManualPurgeAllOld('all')}
                className="h-9 px-3.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                সব লগ ({logs.length}) মুছুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email HTML Preview Modal */}
      {previewLog && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-slate-900 truncate">{previewLog.subject}</div>
              <button
                type="button"
                onClick={() => setPreviewLog(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-100 flex-1 overflow-auto">
              <iframe
                title="Logged Email HTML"
                sandbox="allow-same-origin"
                srcDoc={previewLog.html || ''}
                className="w-full h-[540px] rounded-xl border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* VIEW 5: EMAIL FOOTER EDITOR (§5 OWNER-EDITABLE)                      */}
      {/* ==================================================================== */}
      {subView === 'footer' && (
        <form
          onSubmit={handleSaveFooter}
          className="max-w-3xl p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              ইমেইল ফুটার
            </h2>
            {hasLegacyFooterPlaceholders(rawDbSettings) && (
              <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                নতুন মান প্রিফিল করা হয়েছে — স্থায়ীভাবে সংরক্ষণ করতে সেভ করুন
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                দোকানের নাম *
              </label>
              <input
                type="text"
                required
                disabled={!canEdit}
                value={footerStoreName}
                onChange={(e) => setFooterStoreName(e.target.value)}
                placeholder="KenaX BD"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                ফোন নম্বর
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={footerHotline}
                onChange={(e) => setFooterHotline(e.target.value)}
                placeholder="+880 1887-713212"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                ইমেইল
              </label>
              <input
                type="email"
                disabled={!canEdit}
                value={footerEmail}
                onChange={(e) => setFooterEmail(e.target.value)}
                placeholder="kenaxbd@gmail.com"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                ঠিকানা
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={footerAddress}
                onChange={(e) => setFooterAddress(e.target.value)}
                placeholder="Tangail, Bangladesh"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1">
                এক লাইনের ট্যাগলাইন
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={footerTrustText}
                onChange={(e) => setFooterTrustText(e.target.value)}
                placeholder="Cash on Delivery • 24-48h Nationwide Delivery"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-sm"
              />
            </div>
          </div>

          <p className="text-xs text-slate-500">
            এই সিস্টেম থেকে পাঠানো প্রতিটি ইমেইলের নিচে এবং টেমপ্লেট প্রিভিউতে এই ফুটারটি দেখানো হয়।
          </p>

          {footerError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {footerError}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingFooter || !canEdit}
              className="h-10 px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-sm font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {savingFooter ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Check className="w-4 h-4" />
              )}
              <span>ইমেইল ফুটার সেভ করুন</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
