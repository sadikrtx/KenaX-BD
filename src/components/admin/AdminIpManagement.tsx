import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Shield,
  ShieldBan,
  ShieldAlert,
  Ban,
  Lock,
  Search,
  Plus,
  Trash2,
  Unlock,
  AlertTriangle,
  Copy,
  Check,
  Pencil,
  BookOpen,
  User,
  X,
  CheckCircle2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Layers,
} from 'lucide-react';
import type {
  BlockedIpEntry,
  IpBlockingRule,
  Order,
  StaffUser,
  UserRole,
} from '../../types/index.ts';
import {
  detectCustomerPublicIp,
  isValidIpAddress,
  normalizeClientIp,
} from '../../utils/ipBlockSystem.ts';
import { toBanglaDigits } from '../../utils/orderStatusMachine.ts';
import {
  buildCustomerIpSuggestions,
  computeIpBlockStats,
  filterAndPaginateBlockedIps,
  resolveEntryUserDisplay,
  type CustomerIpSuggestion,
} from '../../utils/ipManagementHelpers.ts';
import { useHistoryModal } from '../../utils/navigationHistory.ts';
import { useLanguage } from '../../context/LanguageContext.tsx';

export interface AdminIpManagementProps {
  currentRole: UserRole;
  currentStaff: StaffUser | null;
  blockedIps: BlockedIpEntry[];
  rules: IpBlockingRule[];
  orders?: Order[];
  embedded?: boolean;
  onBlockIp: (params: {
    ip: string;
    customerName?: string;
    reason?: string;
    sourceOrderId?: string;
  }) => Promise<void>;
  onUnblockIp: (entry: BlockedIpEntry) => Promise<void>;
  onDeleteBlockedIp: (entry: BlockedIpEntry) => Promise<void>;
  onSaveRule: (rule: IpBlockingRule) => Promise<void>;
  onDeleteRule: (rule: IpBlockingRule) => Promise<void>;
  onNavigateToOrder?: (orderId: string) => void;
}

const PER_PAGE_OPTIONS = [10, 25, 50, 100] as const;

export const AdminIpManagement: React.FC<AdminIpManagementProps> = ({
  currentRole,
  currentStaff,
  blockedIps,
  rules,
  orders = [],
  embedded = false,
  onBlockIp,
  onUnblockIp,
  onDeleteBlockedIp,
  onSaveRule,
  onDeleteRule,
  onNavigateToOrder,
}) => {
  const { language } = useLanguage();
  const isBn = language === 'bn';
  const isSuperAdmin = currentRole === 'super_admin';

  // Admin's own detected IP for B4 self-block safety
  const [adminOwnIp, setAdminOwnIp] = useState<string>('');

  useEffect(() => {
    let active = true;
    detectCustomerPublicIp()
      .then((ip) => {
        if (active) setAdminOwnIp(ip);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Block form state
  const [ipInput, setIpInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [customerInput, setCustomerInput] = useState('');
  const [selectedSourceOrderId, setSelectedSourceOrderId] = useState<string | undefined>(undefined);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [ipError, setIpError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [isSubmittingBlock, setIsSubmittingBlock] = useState(false);
  const suggestBoxRef = useRef<HTMLDivElement | null>(null);

  // List filter, search, pagination & bulk selection state
  const [listFilter, setListFilter] = useState<'blocked' | 'unblocked'>('blocked');
  const [searchDraft, setSearchDraft] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [perPage, setPerPage] = useState<number>(25);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [copiedIpId, setCopiedIpId] = useState<string | null>(null);

  // B4 Self-IP confirmation modal (only when blocking own IP or re-blocking own IP)
  const [pendingBlockConfirm, setPendingBlockConfirm] = useState<{
    ip: string;
    customerName: string;
    reason: string;
    sourceOrderId?: string;
    isOwnIp: boolean;
  } | null>(null);
  const [selfIpAckChecked, setSelfIpAckChecked] = useState(false);

  // Unified confirmation modal for Unblock / Delete IP / Bulk Delete / Delete Rule
  const [actionConfirm, setActionConfirm] = useState<{
    kind: 'unblock' | 'delete_ip' | 'bulk_delete' | 'delete_rule';
    title: string;
    message: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    entry?: BlockedIpEntry;
    entries?: BlockedIpEntry[];
    rule?: IpBlockingRule;
  } | null>(null);
  const [isActionBusy, setIsActionBusy] = useState(false);

  // Rules add / edit modal
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<IpBlockingRule | null>(null);
  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleDescription, setRuleDescription] = useState('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [isSavingRule, setIsSavingRule] = useState(false);

  useHistoryModal(Boolean(pendingBlockConfirm), () => setPendingBlockConfirm(null), 'ip-mgmt-self-block-modal');
  useHistoryModal(
    Boolean(actionConfirm),
    () => {
      if (!isActionBusy) setActionConfirm(null);
    },
    'ip-mgmt-action-confirm-modal'
  );
  useHistoryModal(
    ruleModalOpen,
    () => {
      if (!isSavingRule) setRuleModalOpen(false);
    },
    'ip-mgmt-rule-modal'
  );

  // Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const showFeedback = (text: string, type: 'success' | 'error' = 'success') => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  // Close customer suggestion popover on outside click
  useEffect(() => {
    const handleOutsideClick = (ev: MouseEvent) => {
      if (suggestBoxRef.current && !suggestBoxRef.current.contains(ev.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Real data derivations
  const stats = useMemo(() => computeIpBlockStats(blockedIps), [blockedIps]);

  const activeBlockedEntries = useMemo(
    () => blockedIps.filter((e) => e.status === 'blocked'),
    [blockedIps]
  );

  const unblockedEntries = useMemo(
    () => blockedIps.filter((e) => e.status === 'unblocked'),
    [blockedIps]
  );

  const currentSourceEntries = useMemo(
    () => (listFilter === 'blocked' ? activeBlockedEntries : unblockedEntries),
    [listFilter, activeBlockedEntries, unblockedEntries]
  );

  const effectiveSearchQuery = searchDraft.trim() || appliedSearch.trim();

  const pagination = useMemo(
    () =>
      filterAndPaginateBlockedIps(currentSourceEntries, {
        query: effectiveSearchQuery,
        page: currentPage,
        perPage,
        orders,
      }),
    [currentSourceEntries, effectiveSearchQuery, currentPage, perPage, orders]
  );

  // Prune stale selected IDs when list changes
  useEffect(() => {
    const validIds = new Set(currentSourceEntries.map((e) => e.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [currentSourceEntries]);

  // Customer auto-suggest matches
  const customerSuggestions = useMemo(
    () => buildCustomerIpSuggestions(orders, blockedIps, customerInput, 6),
    [orders, blockedIps, customerInput]
  );

  const normalizedTypedIp = useMemo(() => normalizeClientIp(ipInput), [ipInput]);
  const isTypedIpOwnIp = Boolean(
    normalizedTypedIp && adminOwnIp && normalizedTypedIp === normalizeClientIp(adminOwnIp)
  );

  if (!isSuperAdmin) {
    return (
      <div className="min-h-[60vh] bg-[#F1F5F9] p-4 sm:p-6 flex items-center justify-center">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.05)] p-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-red-50 text-[#dc2626] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-slate-900">অনুমতি নেই</h2>
          <p className="text-sm text-slate-600">
            আইপি ব্যবস্থাপনা শুধুমাত্র সুপার অ্যাডমিনের জন্য সংরক্ষিত।
          </p>
        </div>
      </div>
    );
  }

  const handleCopyIp = (entry: BlockedIpEntry) => {
    navigator.clipboard?.writeText(entry.ip).catch(() => {});
    setCopiedIpId(entry.id);
    setTimeout(() => setCopiedIpId((prev) => (prev === entry.id ? null : prev)), 1500);
  };

  const handleSelectCustomerSuggestion = (item: CustomerIpSuggestion) => {
    setCustomerInput(item.displayLabel);
    setIpInput(item.ip);
    setSelectedSourceOrderId(item.sourceOrderId);
    setIpError(null);
    setDuplicateWarning(null);
    setShowSuggestions(false);
  };

  const executeBlockIp = async (payload: {
    ip: string;
    customerName?: string;
    reason?: string;
    sourceOrderId?: string;
  }) => {
    setIsSubmittingBlock(true);
    try {
      await onBlockIp({
        ip: payload.ip,
        customerName: payload.customerName || undefined,
        reason: payload.reason || undefined,
        sourceOrderId: payload.sourceOrderId || undefined,
      });
      setIpInput('');
      setReasonInput('');
      setCustomerInput('');
      setSelectedSourceOrderId(undefined);
      setPendingBlockConfirm(null);
      setListFilter('blocked');
      setCurrentPage(1);
      showFeedback(`আইপি ${payload.ip} সফলভাবে ব্লক করা হয়েছে।`, 'success');
    } catch {
      showFeedback('আইপি ব্লক করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setIsSubmittingBlock(false);
    }
  };

  const handleBlockFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIpError(null);
    setReasonError(null);
    setDuplicateWarning(null);

    const trimmedIp = ipInput.trim();
    const trimmedReason = reasonInput.trim();
    const trimmedCustomer = customerInput.trim();

    let hasError = false;
    if (!trimmedIp) {
      setIpError('অনুগ্রহ করে একটি আইপি অ্যাড্রেস লিখুন।');
      hasError = true;
    } else if (!isValidIpAddress(trimmedIp)) {
      setIpError('সঠিক IPv4 অথবা IPv6 অ্যাড্রেস লিখুন (যেমন: 103.145.118.24)।');
      hasError = true;
    }

    if (!trimmedReason) {
      setReasonError('অনুগ্রহ করে ব্লক করার কারণ লিখুন।');
      hasError = true;
    }

    if (hasError) return;

    const normIp = normalizeClientIp(trimmedIp);
    const existingActive = activeBlockedEntries.find(
      (item) => normalizeClientIp(item.ip) === normIp
    );
    if (existingActive) {
      setDuplicateWarning(`এই আইপি অ্যাড্রেসটি (${normIp}) ইতিমধ্যে ব্লক তালিকায় রয়েছে।`);
      return;
    }

    const ownNorm = normalizeClientIp(adminOwnIp);
    const isOwn = Boolean(ownNorm && ownNorm === normIp);

    if (isOwn) {
      setSelfIpAckChecked(false);
      setPendingBlockConfirm({
        ip: normIp,
        customerName: trimmedCustomer,
        reason: trimmedReason,
        sourceOrderId: selectedSourceOrderId,
        isOwnIp: true,
      });
      return;
    }

    await executeBlockIp({
      ip: normIp,
      customerName: trimmedCustomer || undefined,
      reason: trimmedReason,
      sourceOrderId: selectedSourceOrderId,
    });
  };

  const handleConfirmOwnIpBlock = async () => {
    if (!pendingBlockConfirm) return;
    if (pendingBlockConfirm.isOwnIp && !selfIpAckChecked) return;
    await executeBlockIp({
      ip: pendingBlockConfirm.ip,
      customerName: pendingBlockConfirm.customerName || undefined,
      reason: pendingBlockConfirm.reason || undefined,
      sourceOrderId: pendingBlockConfirm.sourceOrderId,
    });
  };

  // Selection helpers
  const pageIds = pagination.pageItems.map((e) => e.id);
  const allPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  const toggleSelectAllOnPage = () => {
    if (allPageSelected) {
      setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const openBulkDeleteConfirm = () => {
    if (selectedIds.length === 0) return;
    const targets = currentSourceEntries.filter((e) => selectedIds.includes(e.id));
    if (targets.length === 0) return;
    setActionConfirm({
      kind: 'bulk_delete',
      title: 'নির্বাচিত আইপি মুছুন',
      message: `আপনি কি নিশ্চিত যে নির্বাচিত ${toBanglaDigits(targets.length)} টি আইপি মুছে ফেলতে (আনব্লক করতে) চান?`,
      confirmLabel: 'মুছুন',
      tone: 'danger',
      entries: targets,
    });
  };

  const handleExecuteConfirmedAction = async () => {
    if (!actionConfirm) return;
    setIsActionBusy(true);
    try {
      if (actionConfirm.kind === 'unblock' && actionConfirm.entry) {
        await onUnblockIp(actionConfirm.entry);
        setSelectedIds((prev) => prev.filter((id) => id !== actionConfirm.entry!.id));
        showFeedback(`আইপি ${actionConfirm.entry.ip} আনব্লক করা হয়েছে।`, 'success');
      } else if (actionConfirm.kind === 'delete_ip' && actionConfirm.entry) {
        await onDeleteBlockedIp(actionConfirm.entry);
        setSelectedIds((prev) => prev.filter((id) => id !== actionConfirm.entry!.id));
        showFeedback(`আইপি ${actionConfirm.entry.ip} তালিকা থেকে মুছে ফেলা হয়েছে।`, 'success');
      } else if (actionConfirm.kind === 'bulk_delete' && actionConfirm.entries) {
        for (const entry of actionConfirm.entries) {
          await onDeleteBlockedIp(entry);
        }
        const count = actionConfirm.entries.length;
        setSelectedIds([]);
        showFeedback(`${toBanglaDigits(count)} টি আইপি সফলভাবে মুছে ফেলা (আনব্লক) হয়েছে।`, 'success');
      } else if (actionConfirm.kind === 'delete_rule' && actionConfirm.rule) {
        await onDeleteRule(actionConfirm.rule);
        showFeedback('নিয়মটি মুছে ফেলা হয়েছে।', 'success');
      }
      setActionConfirm(null);
    } catch {
      showFeedback('কাজটি সম্পন্ন করা যায়নি। আবার চেষ্টা করুন।', 'error');
    } finally {
      setIsActionBusy(false);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchDraft.trim());
    setCurrentPage(1);
  };

  // Rules modals
  const openAddRuleModal = () => {
    setEditingRule(null);
    setRuleTitle('');
    setRuleDescription('');
    setRuleError(null);
    setRuleModalOpen(true);
  };

  const openEditRuleModal = (rule: IpBlockingRule) => {
    setEditingRule(rule);
    setRuleTitle(rule.title);
    setRuleDescription(rule.description);
    setRuleError(null);
    setRuleModalOpen(true);
  };

  const handleSaveRuleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRuleError(null);
    const cleanTitle = ruleTitle.trim();
    const cleanDesc = ruleDescription.trim();
    if (!cleanTitle) {
      setRuleError('নিয়মের শিরোনাম লিখুন।');
      return;
    }
    setIsSavingRule(true);
    try {
      const nowIso = new Date().toISOString();
      const payload: IpBlockingRule = {
        id: editingRule?.id || `iprule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        description: cleanDesc,
        sortOrder: editingRule?.sortOrder ?? rules.length + 1,
        createdAt: editingRule?.createdAt || nowIso,
        updatedAt: nowIso,
        createdBy: editingRule?.createdBy || currentStaff?.name || 'Super Admin',
      };
      await onSaveRule(payload);
      setRuleModalOpen(false);
      showFeedback(
        editingRule ? 'নিয়মটি আপডেট করা হয়েছে।' : 'নতুন নিয়ম যোগ করা হয়েছে।',
        'success'
      );
    } catch {
      setRuleError('নিয়ম সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setIsSavingRule(false);
    }
  };

  const cardClass =
    'bg-white rounded-[15px] border border-slate-200/85 shadow-[0_1px_3px_rgba(15,23,42,0.05)]';

  return (
    <div
      data-testid="ip-block-page"
      className={
        embedded
          ? 'overflow-x-hidden'
          : 'min-h-screen bg-[#F1F5F9] p-3 sm:p-5 lg:p-6 overflow-x-hidden'
      }
    >
      <div className={embedded ? 'space-y-4 sm:space-y-5' : 'max-w-6xl mx-auto space-y-4 sm:space-y-5'}>
        {embedded && (
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-red-50 text-[#dc2626] flex items-center justify-center shrink-0">
              <ShieldBan className="w-5 h-5" />
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              {isBn ? 'আইপি ব্যবস্থাপনা' : 'IP Management'}
            </h2>
          </div>
        )}
        {/* Inline Feedback Toast */}
        {feedback && (
          <div
            role="status"
            className={`rounded-[14px] px-4 py-3 text-sm font-semibold flex items-center justify-between gap-2 border ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#dc2626]" />
              )}
              <span className="truncate">{feedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="p-1 rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* 1. TOP TWO STAT CARDS (side-by-side on desktop & compact side-by-side on mobile) */}
        <div
          data-testid="ip-stat-cards"
          className="grid grid-cols-2 gap-3 sm:gap-5"
        >
          {/* (ক) ব্লক করা আইপি */}
          <div
            data-testid="stat-card-active-blocked"
            className={`${cardClass} p-3.5 sm:p-5 flex items-center gap-3 sm:gap-4`}
          >
            <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-red-50 text-[#dc2626] flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5 sm:w-6 sm:h-6" />
            </span>
            <div className="min-w-0">
              <p
                data-testid="stat-active-blocked-count"
                className="text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums leading-none"
              >
                {toBanglaDigits(stats.activeBlockedCount)}
              </p>
              <p className="text-xs sm:text-sm font-medium text-slate-500 mt-1.5 truncate">
                ব্লক করা আইপি
              </p>
            </div>
          </div>

          {/* (খ) সর্বমোট ব্লক */}
          <div
            data-testid="stat-card-total-blocks"
            className={`${cardClass} p-3.5 sm:p-5 flex items-center gap-3 sm:gap-4`}
          >
            <span className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <Ban className="w-5 h-5 sm:w-6 sm:h-6" />
            </span>
            <div className="min-w-0">
              <p
                data-testid="stat-total-blocks-count"
                className="text-2xl sm:text-3xl font-extrabold text-slate-900 tabular-nums leading-none"
              >
                {toBanglaDigits(stats.totalBlockCount)}
              </p>
              <p className="text-xs sm:text-sm font-medium text-slate-500 mt-1.5 truncate">
                সর্বমোট ব্লক
              </p>
            </div>
          </div>
        </div>

        {/* Unblocked IP History Explanation (so 0 active / 1 total is immediately explainable) */}
        {unblockedEntries.length > 0 && (
          <div
            data-testid="ip-unblocked-history-card"
            className={`${cardClass} px-4 py-3 space-y-1.5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-800">
                পূর্বে ব্লক ও পরে আনব্লক করা আইপি ইতিহাস ({toBanglaDigits(unblockedEntries.length)})
              </span>
              <button
                type="button"
                onClick={() => {
                  setListFilter('unblocked');
                  setCurrentPage(1);
                }}
                className="text-xs font-semibold text-[#0F766E] hover:underline cursor-pointer"
              >
                আনব্লক তালিকা দেখুন
              </button>
            </div>
            <div className="space-y-1">
              {unblockedEntries.slice(0, 5).map((entry) => {
                const blockedDate = entry.blockedAt
                  ? new Date(entry.blockedAt).toLocaleString('bn-BD', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '—';
                const unblockedDate = entry.unblockedAt
                  ? new Date(entry.unblockedAt).toLocaleString('bn-BD', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : '—';
                return (
                  <p key={entry.id} className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-mono font-semibold text-slate-800">{entry.ip}</span>
                    <span>•</span>
                    <span>ব্লক: {blockedDate}</span>
                    <span>•</span>
                    <span>কারণ: {entry.reason || 'উল্লেখ নেই'}</span>
                    <span>•</span>
                    <span className="text-emerald-700 font-medium">আনব্লক: {unblockedDate}</span>
                  </p>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. "আইপি ব্লক করুন" FORM CARD */}
        <section
          data-testid="ip-block-form-card"
          className={`${cardClass} p-4 sm:p-6 space-y-4`}
        >
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-red-50 text-[#dc2626] flex items-center justify-center shrink-0">
              <ShieldBan className="w-4 h-4" />
            </span>
            <h2 className="text-base font-bold text-slate-900">আইপি ব্লক করুন</h2>
          </div>

          <form onSubmit={handleBlockFormSubmit} noValidate className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Field 1: আইপি অ্যাড্রেস * */}
              <div className="space-y-1.5">
                <label
                  htmlFor="ip-block-address"
                  className="block text-xs sm:text-sm font-semibold text-slate-700"
                >
                  আইপি অ্যাড্রেস <span className="text-[#dc2626]">*</span>
                </label>
                <div className="relative">
                  <Shield className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="ip-block-address"
                    data-testid="input-ip-address"
                    type="text"
                    value={ipInput}
                    onChange={(e) => {
                      setIpInput(e.target.value);
                      setIpError(null);
                      setDuplicateWarning(null);
                    }}
                    placeholder="103.145.118.24"
                    className={`w-full h-11 pl-10 pr-3.5 rounded-lg border font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors ${
                      ipError || duplicateWarning
                        ? 'border-[#dc2626] bg-red-50/30 focus:border-[#dc2626]'
                        : 'border-slate-200 bg-white focus:border-blue-500'
                    }`}
                  />
                </div>
                {ipError && (
                  <p data-testid="error-ip-address" className="text-xs font-medium text-[#dc2626]">
                    {ipError}
                  </p>
                )}
                {duplicateWarning && (
                  <p data-testid="warning-duplicate-ip" className="text-xs font-medium text-amber-700">
                    {duplicateWarning}
                  </p>
                )}
                {isTypedIpOwnIp && !ipError && !duplicateWarning && (
                  <p className="text-xs font-medium text-[#dc2626]">
                    এটি আপনার নিজের আইপি — সাবধানে ব্লক করুন।
                  </p>
                )}
              </div>

              {/* Field 2: কারণ * */}
              <div className="space-y-1.5">
                <label
                  htmlFor="ip-block-reason"
                  className="block text-xs sm:text-sm font-semibold text-slate-700"
                >
                  কারণ <span className="text-[#dc2626]">*</span>
                </label>
                <input
                  id="ip-block-reason"
                  data-testid="input-ip-reason"
                  type="text"
                  value={reasonInput}
                  onChange={(e) => {
                    setReasonInput(e.target.value);
                    setReasonError(null);
                  }}
                  placeholder="যেমন — স্প্যাম, সন্দেহজনক"
                  className={`w-full h-11 px-3.5 rounded-lg border text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors ${
                    reasonError
                      ? 'border-[#dc2626] bg-red-50/30 focus:border-[#dc2626]'
                      : 'border-slate-200 bg-white focus:border-blue-500'
                  }`}
                />
                {reasonError && (
                  <p data-testid="error-ip-reason" className="text-xs font-medium text-[#dc2626]">
                    {reasonError}
                  </p>
                )}
              </div>

              {/* Field 3: ব্যবহারকারী / কাস্টমার (ঐচ্ছিক) + Auto-Suggest */}
              <div ref={suggestBoxRef} className="space-y-1.5 relative">
                <label
                  htmlFor="ip-block-customer"
                  className="block text-xs sm:text-sm font-semibold text-slate-700"
                >
                  ব্যবহারকারী / কাস্টমার (ঐচ্ছিক)
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="ip-block-customer"
                    data-testid="input-ip-customer"
                    type="text"
                    value={customerInput}
                    onFocus={() => setShowSuggestions(true)}
                    onChange={(e) => {
                      setCustomerInput(e.target.value);
                      setSelectedSourceOrderId(undefined);
                      setShowSuggestions(true);
                    }}
                    placeholder="নাম বা ফোন নম্বর"
                    autoComplete="off"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>

                {showSuggestions && customerSuggestions.length > 0 && (
                  <div
                    data-testid="customer-ip-suggestions"
                    className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden max-h-60 overflow-y-auto"
                  >
                    {customerSuggestions.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleSelectCustomerSuggestion(item)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between gap-2 border-b border-slate-100 last:border-b-0 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {item.name || 'কাস্টমার'}
                          </p>
                          {item.phone && (
                            <p className="text-[11px] text-slate-500 font-mono truncate">
                              {item.phone}
                            </p>
                          )}
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-red-50 text-[#dc2626] border border-red-200/70 font-mono text-[11px] font-semibold shrink-0">
                          {item.ip}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <button
                type="submit"
                data-testid="btn-submit-ip-block"
                disabled={isSubmittingBlock}
                className="w-full sm:w-auto h-11 px-5 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Lock className="w-4 h-4 shrink-0" />
                <span>{isSubmittingBlock ? 'ব্লক হচ্ছে...' : 'আইপি ব্লক করুন'}</span>
              </button>
            </div>
          </form>
        </section>

        {/* 3. BULK ACTIONS BAR (separate slim card) */}
        <div
          data-testid="ip-bulk-actions-bar"
          className={`${cardClass} px-4 py-3 flex flex-wrap items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </span>
            <span className="text-sm font-semibold text-slate-800 whitespace-nowrap">
              বাল্ক অ্যাকশন
            </span>
            <span
              data-testid="bulk-selected-chip"
              className={`px-2.5 py-0.5 rounded-md text-xs font-semibold tabular-nums whitespace-nowrap ${
                selectedIds.length > 0
                  ? 'bg-red-50 text-[#dc2626] border border-red-200/80'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {toBanglaDigits(selectedIds.length)} টি সিলেক্ট
            </span>
          </div>

          <button
            type="button"
            data-testid="btn-bulk-delete"
            disabled={selectedIds.length === 0 || isActionBusy}
            onClick={openBulkDeleteConfirm}
            className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              selectedIds.length > 0
                ? 'bg-[#dc2626] hover:bg-[#b91c1c] text-white cursor-pointer'
                : 'bg-red-50 text-red-300 border border-red-100 cursor-not-allowed'
            }`}
          >
            <Trash2 className="w-3.5 h-3.5 shrink-0" />
            <span>মুছুন</span>
          </button>
        </div>

        {/* 4. "ব্লক করা আইপি" LIST CARD */}
        <section
          data-testid="ip-blocked-list-card"
          className={`${cardClass} overflow-hidden`}
        >
          {/* Card Header: Left icon + title, Right per-page + search + blue Search button */}
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-red-50 text-[#dc2626] flex items-center justify-center shrink-0">
                <Shield className="w-4 h-4" />
              </span>
              <h2 className="text-base font-bold text-slate-900">ব্লক করা আইপি</h2>

              {unblockedEntries.length > 0 && (
                <div className="inline-flex items-center rounded-lg bg-slate-100 p-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => {
                      setListFilter('blocked');
                      setCurrentPage(1);
                      setSelectedIds([]);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      listFilter === 'blocked'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    সক্রিয় ({toBanglaDigits(activeBlockedEntries.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setListFilter('unblocked');
                      setCurrentPage(1);
                      setSelectedIds([]);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      listFilter === 'unblocked'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    আনব্লক করা ({toBanglaDigits(unblockedEntries.length)})
                  </button>
                </div>
              )}
            </div>

            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full lg:w-auto"
            >
              <select
                aria-label="প্রতি পেজে সারি"
                data-testid="select-per-page"
                value={perPage}
                onChange={(e) => {
                  setPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="h-10 px-2.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer shrink-0"
              >
                {PER_PAGE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {toBanglaDigits(opt)}
                  </option>
                ))}
              </select>

              <div className="relative flex-1 min-w-0 sm:w-56">
                <input
                  type="text"
                  data-testid="input-search-ip"
                  value={searchDraft}
                  onChange={(e) => {
                    setSearchDraft(e.target.value);
                    setAppliedSearch(e.target.value.trim());
                    setCurrentPage(1);
                  }}
                  placeholder="আইপি বা কারণ দিয়ে খুঁজুন..."
                  className="w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                data-testid="btn-search-ip"
                className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0 whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span>খুঁজুন</span>
              </button>
            </form>
          </div>

          {/* Empty State */}
          {pagination.pageItems.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                <Shield className="w-5 h-5" />
              </div>
              <p className="text-sm font-semibold text-slate-700">
                {effectiveSearchQuery
                  ? 'কোনো মিল পাওয়া যায়নি'
                  : listFilter === 'blocked'
                  ? 'কোনো ব্লক করা আইপি নেই'
                  : 'আনব্লক করা কোনো আইপি নেই'}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-100 text-xs font-semibold text-slate-500">
                      <th className="py-3 pl-5 pr-2 w-11">
                        <input
                          type="checkbox"
                          aria-label="সব সিলেক্ট করুন"
                          data-testid="checkbox-select-all"
                          checked={allPageSelected}
                          onChange={toggleSelectAllOnPage}
                          className="w-4 h-4 rounded border-slate-300 text-[#dc2626] accent-[#dc2626] cursor-pointer"
                        />
                      </th>
                      <th className="py-3 px-3 w-20">ক্রমিক</th>
                      <th className="py-3 px-3">আইপি</th>
                      <th className="py-3 px-3">কারণ</th>
                      <th className="py-3 pl-3 pr-5 text-right w-52">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {pagination.pageItems.map((entry, idx) => {
                      const serialNum = pagination.startIndex + idx + 1;
                      const userDisplay = resolveEntryUserDisplay(entry, orders);
                      const isChecked = selectedIds.includes(entry.id);

                      return (
                        <tr
                          key={entry.id}
                          data-testid={`ip-row-${entry.id}`}
                          className={`transition-colors ${
                            isChecked ? 'bg-red-50/35' : 'hover:bg-slate-50/70'
                          }`}
                        >
                          <td className="py-3.5 pl-5 pr-2 align-middle">
                            <input
                              type="checkbox"
                              aria-label={`${entry.ip} সিলেক্ট করুন`}
                              checked={isChecked}
                              onChange={() => toggleSelectRow(entry.id)}
                              className="w-4 h-4 rounded border-slate-300 text-[#dc2626] accent-[#dc2626] cursor-pointer"
                            />
                          </td>

                          <td className="py-3.5 px-3 align-middle text-slate-600 font-semibold tabular-nums">
                            {toBanglaDigits(serialNum)}
                          </td>

                          <td className="py-3.5 px-3 align-middle">
                            <div className="inline-flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-xs font-semibold ${
                                  entry.status === 'blocked'
                                    ? 'bg-red-50 text-[#dc2626] border-red-200/80'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                                }`}
                              >
                                <Shield className="w-3.5 h-3.5 shrink-0" />
                                <span>{entry.ip}</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyIp(entry)}
                                aria-label="আইপি কপি করুন"
                                title="আইপি কপি করুন"
                                className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer transition-colors"
                              >
                                {copiedIpId === entry.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>

                          <td className="py-3.5 px-3 align-middle">
                            <p className="text-sm font-medium text-slate-800 break-words">
                              {entry.reason || '—'}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              ব্লক: {entry.blockedAt ? new Date(entry.blockedAt).toLocaleString('bn-BD', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}
                              {entry.status === 'unblocked' && entry.unblockedAt
                                ? ` · আনব্লক: ${new Date(entry.unblockedAt).toLocaleString('bn-BD', { day: '2-digit', month: 'short', year: 'numeric' })}`
                                : ''}
                            </p>
                            {userDisplay && (
                              <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                                <span>User: {userDisplay}</span>
                                {entry.sourceOrderId && onNavigateToOrder && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateToOrder(entry.sourceOrderId!)}
                                    className="font-mono text-[11px] text-blue-600 hover:underline cursor-pointer"
                                  >
                                    #{entry.sourceOrderId}
                                  </button>
                                )}
                              </p>
                            )}
                          </td>

                          <td className="py-3.5 pl-3 pr-5 align-middle text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              {entry.status === 'blocked' ? (
                                <button
                                  type="button"
                                  data-testid={`btn-unblock-${entry.id}`}
                                  onClick={() =>
                                    setActionConfirm({
                                      kind: 'unblock',
                                      title: 'আইপি আনব্লক নিশ্চিত করুন',
                                      message: `আপনি কি নিশ্চিত যে ${entry.ip} আনব্লক করতে চান?`,
                                      confirmLabel: 'আনব্লক',
                                      tone: 'primary',
                                      entry,
                                    })
                                  }
                                  className="h-8 px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                                >
                                  <Unlock className="w-3.5 h-3.5 shrink-0" />
                                  <span>আনব্লক</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const ownNorm = normalizeClientIp(adminOwnIp);
                                    const entryNorm = normalizeClientIp(entry.ip);
                                    if (ownNorm && ownNorm === entryNorm) {
                                      setSelfIpAckChecked(false);
                                      setPendingBlockConfirm({
                                        ip: entryNorm,
                                        customerName: entry.customerName || '',
                                        reason: entry.reason || 'পুনরায় ব্লক',
                                        sourceOrderId: entry.sourceOrderId,
                                        isOwnIp: true,
                                      });
                                    } else {
                                      executeBlockIp({
                                        ip: entryNorm,
                                        customerName: entry.customerName || undefined,
                                        reason: entry.reason || 'পুনরায় ব্লক',
                                        sourceOrderId: entry.sourceOrderId,
                                      });
                                    }
                                  }}
                                  className="h-8 px-3 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                                >
                                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                                  <span>পুনরায় ব্লক</span>
                                </button>
                              )}

                              <button
                                type="button"
                                data-testid={`btn-delete-${entry.id}`}
                                onClick={() =>
                                  setActionConfirm({
                                    kind: 'delete_ip',
                                    title: 'আইপি মুছে ফেলুন',
                                    message: `আপনি কি নিশ্চিত যে ${entry.ip} তালিকা থেকে স্থায়ীভাবে মুছে ফেলতে চান?`,
                                    confirmLabel: 'মুছুন',
                                    tone: 'danger',
                                    entry,
                                  })
                                }
                                className="h-8 px-3 rounded-lg bg-red-50 hover:bg-red-100 text-[#dc2626] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                              >
                                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                <span>মুছুন</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card View (360px safe — zero horizontal scroll) */}
              <div data-testid="ip-mobile-cards" className="md:hidden divide-y divide-slate-100">
                <div className="px-4 py-2.5 bg-slate-50/80 flex items-center justify-between text-xs font-semibold text-slate-600">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={toggleSelectAllOnPage}
                      className="w-4 h-4 rounded border-slate-300 accent-[#dc2626] cursor-pointer"
                    />
                    <span>সব সিলেক্ট করুন</span>
                  </label>
                  <span className="tabular-nums">
                    মোট {toBanglaDigits(pagination.totalFiltered)} টি
                  </span>
                </div>

                {pagination.pageItems.map((entry, idx) => {
                  const serialNum = pagination.startIndex + idx + 1;
                  const userDisplay = resolveEntryUserDisplay(entry, orders);
                  const isChecked = selectedIds.includes(entry.id);

                  return (
                    <div
                      key={entry.id}
                      className={`p-4 space-y-3 ${isChecked ? 'bg-red-50/35' : 'bg-white'}`}
                    >
                      {/* Top: Checkbox + Serial + Soft Red IP Pill + Copy */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            aria-label={`${entry.ip} সিলেক্ট করুন`}
                            checked={isChecked}
                            onChange={() => toggleSelectRow(entry.id)}
                            className="w-4 h-4 rounded border-slate-300 accent-[#dc2626] shrink-0 cursor-pointer"
                          />
                          <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                            {toBanglaDigits(serialNum)}.
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-xs font-semibold min-w-0 truncate ${
                              entry.status === 'blocked'
                                ? 'bg-red-50 text-[#dc2626] border-red-200/80'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
                            }`}
                          >
                            <Shield className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{entry.ip}</span>
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleCopyIp(entry)}
                          aria-label="আইপি কপি করুন"
                          className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0 cursor-pointer"
                        >
                          {copiedIpId === entry.id ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      {/* Middle: Reason + User sub-line */}
                      <div className="pl-6 space-y-0.5">
                        <p className="text-sm font-medium text-slate-800 break-words">
                          {entry.reason || '—'}
                        </p>
                        {userDisplay && (
                          <p className="text-xs text-slate-500 break-words">
                            User: {userDisplay}
                            {entry.sourceOrderId && onNavigateToOrder && (
                              <button
                                type="button"
                                onClick={() => onNavigateToOrder(entry.sourceOrderId!)}
                                className="ml-1.5 font-mono text-[11px] text-blue-600 hover:underline cursor-pointer"
                              >
                                #{entry.sourceOrderId}
                              </button>
                            )}
                          </p>
                        )}
                      </div>

                      {/* Bottom: Soft Unblock & Red Delete buttons */}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        {entry.status === 'blocked' ? (
                          <button
                            type="button"
                            onClick={() =>
                              setActionConfirm({
                                kind: 'unblock',
                                title: 'আইপি আনব্লক নিশ্চিত করুন',
                                message: `আপনি কি নিশ্চিত যে ${entry.ip} আনব্লক করতে চান?`,
                                confirmLabel: 'আনব্লক',
                                tone: 'primary',
                                entry,
                              })
                            }
                            className="min-h-[40px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Unlock className="w-3.5 h-3.5 shrink-0" />
                            <span>আনব্লক</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const ownNorm = normalizeClientIp(adminOwnIp);
                              const entryNorm = normalizeClientIp(entry.ip);
                              if (ownNorm && ownNorm === entryNorm) {
                                setSelfIpAckChecked(false);
                                setPendingBlockConfirm({
                                  ip: entryNorm,
                                  customerName: entry.customerName || '',
                                  reason: entry.reason || 'পুনরায় ব্লক',
                                  sourceOrderId: entry.sourceOrderId,
                                  isOwnIp: true,
                                });
                              } else {
                                executeBlockIp({
                                  ip: entryNorm,
                                  customerName: entry.customerName || undefined,
                                  reason: entry.reason || 'পুনরায় ব্লক',
                                  sourceOrderId: entry.sourceOrderId,
                                });
                              }
                            }}
                            className="min-h-[40px] px-3 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                            <span>পুনরায় ব্লক</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setActionConfirm({
                              kind: 'delete_ip',
                              title: 'আইপি মুছে ফেলুন',
                              message: `আপনি কি নিশ্চিত যে ${entry.ip} তালিকা থেকে স্থায়ীভাবে মুছে ফেলতে চান?`,
                              confirmLabel: 'মুছুন',
                              tone: 'danger',
                              entry,
                            })
                          }
                          className="min-h-[40px] px-3 rounded-lg bg-red-50 hover:bg-red-100 text-[#dc2626] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>মুছুন</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination Footer */}
              <div className="px-4 sm:px-5 py-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                <span className="tabular-nums">
                  মোট {toBanglaDigits(pagination.totalFiltered)} টির মধ্যে{' '}
                  {toBanglaDigits(pagination.startIndex + 1)}–{toBanglaDigits(pagination.endIndex)} দেখানো হচ্ছে
                </span>

                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pagination.currentPage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>পূর্ববর্তী</span>
                  </button>
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 font-semibold text-slate-800 tabular-nums">
                    {toBanglaDigits(pagination.currentPage)} / {toBanglaDigits(pagination.totalPages)}
                  </span>
                  <button
                    type="button"
                    disabled={pagination.currentPage >= pagination.totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(pagination.totalPages, p + 1))}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed text-slate-700 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>পরবর্তী</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* 5. "নিয়ম ও শর্ত" CARD (kept in place, styled to match, ZERO invented rules) */}
        <section
          data-testid="ip-rules-card"
          className={`${cardClass} p-4 sm:p-6 space-y-4`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4" />
              </span>
              <h2 className="text-base font-bold text-slate-900">নিয়ম ও শর্ত</h2>
            </div>

            <button
              type="button"
              onClick={openAddRuleModal}
              className="h-9 px-3.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>নতুন নিয়ম</span>
            </button>
          </div>

          {rules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center text-xs font-medium text-slate-500">
              এখনো কোনো নিয়ম যোগ করা হয়নি।
            </div>
          ) : (
            <div className="space-y-2.5">
              {rules.map((rule, idx) => (
                <div
                  key={rule.id}
                  className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-6 h-6 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                      {toBanglaDigits(idx + 1)}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 break-words">
                        {rule.title}
                      </p>
                      {rule.description && (
                        <p className="text-xs text-slate-600 mt-1 break-words leading-relaxed">
                          {rule.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditRuleModal(rule)}
                      aria-label="নিয়ম এডিট করুন"
                      className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-blue-600 hover:border-blue-200 flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActionConfirm({
                          kind: 'delete_rule',
                          title: 'নিয়ম মুছে ফেলুন',
                          message: `"${rule.title}" নিয়মটি মুছে ফেলতে চান?`,
                          confirmLabel: 'মুছুন',
                          tone: 'danger',
                          rule,
                        })
                      }
                      aria-label="নিয়ম মুছে ফেলুন"
                      className="w-8 h-8 rounded-lg bg-red-50 text-[#dc2626] hover:bg-red-100 flex items-center justify-center cursor-pointer transition-colors"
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

      {/* B4 Self-IP Safety Confirmation Modal */}
      {pendingBlockConfirm && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !isSubmittingBlock && setPendingBlockConfirm(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">নিজের আইপি ব্লক নিশ্চিত করুন</h3>
              <button
                type="button"
                onClick={() => setPendingBlockConfirm(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 space-y-2.5 text-xs text-red-900">
              <div className="flex items-start gap-2 font-bold">
                <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0 mt-0.5" />
                <span>
                  {pendingBlockConfirm.ip} আপনার নিজের বর্তমান আইপি! এটি ব্লক করলে আপনার নেটওয়ার্ক থেকে স্টোরফ্রন্ট অর্ডার বন্ধ হয়ে যাবে।
                </span>
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={selfIpAckChecked}
                  onChange={(e) => setSelfIpAckChecked(e.target.checked)}
                  className="w-4 h-4 mt-0.5 rounded accent-[#dc2626] cursor-pointer"
                />
                <span className="font-semibold">
                  আমি জেনে-বুঝেই নিজের আইপি অ্যাড্রেসটি ব্লক করতে চাই।
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isSubmittingBlock}
                onClick={() => setPendingBlockConfirm(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={isSubmittingBlock || (pendingBlockConfirm.isOwnIp && !selfIpAckChecked)}
                onClick={handleConfirmOwnIpBlock}
                className="h-10 px-4 rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold cursor-pointer transition-colors"
              >
                {isSubmittingBlock ? 'ব্লক হচ্ছে...' : 'নিশ্চিত ব্লক করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal (Unblock / Delete IP / Bulk Delete / Delete Rule) */}
      {actionConfirm && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !isActionBusy && setActionConfirm(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-base font-bold text-slate-900">{actionConfirm.title}</h3>
            <p className="text-sm text-slate-600 leading-relaxed">{actionConfirm.message}</p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={isActionBusy}
                onClick={() => setActionConfirm(null)}
                className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="btn-confirm-action"
                disabled={isActionBusy}
                onClick={handleExecuteConfirmedAction}
                className={`h-10 px-4 rounded-lg text-white text-sm font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
                  actionConfirm.tone === 'danger'
                    ? 'bg-[#dc2626] hover:bg-[#b91c1c]'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {isActionBusy ? 'প্রসেস হচ্ছে...' : actionConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Rule Modal */}
      {ruleModalOpen && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !isSavingRule && setRuleModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900">
                {editingRule ? 'নিয়ম সম্পাদনা করুন' : 'নতুন নিয়ম যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setRuleModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRuleSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  নিয়মের শিরোনাম <span className="text-[#dc2626]">*</span>
                </label>
                <input
                  type="text"
                  value={ruleTitle}
                  onChange={(e) => {
                    setRuleTitle(e.target.value);
                    setRuleError(null);
                  }}
                  placeholder="নিয়মের শিরোনাম লিখুন"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">বিবরণ</label>
                <textarea
                  rows={3}
                  value={ruleDescription}
                  onChange={(e) => setRuleDescription(e.target.value)}
                  placeholder="নিয়মটির বিস্তারিত বিবরণ লিখুন"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-500 resize-none"
                />
              </div>

              {ruleError && (
                <p className="text-xs font-medium text-[#dc2626]">{ruleError}</p>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isSavingRule}
                  onClick={() => setRuleModalOpen(false)}
                  className="h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={isSavingRule}
                  className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSavingRule ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
