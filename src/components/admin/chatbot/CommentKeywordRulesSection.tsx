import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Edit3,
  EyeOff,
  FlaskConical,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  CommentKeywordMatchType,
  CommentKeywordRule,
  SiteSettings,
} from '../../../types';
import {
  createCommentKeywordRuleApi,
  deleteCommentKeywordRuleApi,
  fetchCommentKeywordRulesApi,
  updateCommentKeywordRuleApi,
} from '../../../lib/chatBotApiClient';
import {
  COMMENT_KEYWORD_MATCH_LABELS,
  evaluateCommentKeywordRules,
  findDuplicateKeywordRule,
} from '../../../lib/commentInboxHelpers';
import { formatDhakaTime, toBanglaDigits } from '../../../utils/formatters';

interface CommentKeywordRulesSectionProps {
  open: boolean;
  onToggle: () => void;
  sectionRef?: (el: HTMLElement | null) => void;
  siteSettings?: SiteSettings;
  currentStaffName?: string;
  onRuleCountChange?: (count: number | null) => void;
}

const MATCH_TYPE_OPTIONS: Array<{ value: CommentKeywordMatchType; label: string }> = [
  { value: 'contains', label: COMMENT_KEYWORD_MATCH_LABELS.contains },
  { value: 'exact', label: COMMENT_KEYWORD_MATCH_LABELS.exact },
  { value: 'startsWith', label: COMMENT_KEYWORD_MATCH_LABELS.startsWith },
];

const PLACEHOLDER_CHIPS: Array<{ token: string; label: string }> = [
  { token: '{{deliveryChargeDhaka}}', label: 'ঢাকা চার্জ' },
  { token: '{{deliveryChargeOutside}}', label: 'ঢাকার বাইরে' },
  { token: '{{officialAgentNumber}}', label: 'হেল্পলাইন' },
  { token: '{{storeAddress}}', label: 'স্টোর ঠিকানা' },
  { token: '{{supportHours}}', label: 'সাপোর্ট সময়' },
  { token: '{{siteName}}', label: 'স্টোরের নাম' },
];

export const CommentKeywordRulesSection: React.FC<CommentKeywordRulesSectionProps> = ({
  open,
  onToggle,
  sectionRef,
  siteSettings,
  currentStaffName,
  onRuleCountChange,
}) => {
  const [rules, setRules] = useState<CommentKeywordRule[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [endpointError, setEndpointError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Add / Edit form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<CommentKeywordRule | null>(null);
  const [keywordDraft, setKeywordDraft] = useState('');
  const [matchTypeDraft, setMatchTypeDraft] = useState<CommentKeywordMatchType>('contains');
  const [replyDraft, setReplyDraft] = useState('');
  const [priorityDraft, setPriorityDraft] = useState<number>(1);
  const [enabledDraft, setEnabledDraft] = useState(true);
  const [hideOnMatchDraft, setHideOnMatchDraft] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Row states
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Local non-sending tester
  const [testerInput, setTesterInput] = useState('');
  const [testerResult, setTesterResult] = useState<ReturnType<
    typeof evaluateCommentKeywordRules
  > | null>(null);

  const replyTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const sortedRules = useMemo(
    () =>
      [...rules].sort((a, b) => {
        const diff = (a.priority ?? 99) - (b.priority ?? 99);
        if (diff !== 0) return diff;
        return String(a.id).localeCompare(String(b.id));
      }),
    [rules]
  );

  const duplicateWarningRule = useMemo(() => {
    if (!formOpen) return null;
    return findDuplicateKeywordRule(
      {
        id: editingRule?.id,
        keyword: keywordDraft,
        matchType: matchTypeDraft,
      },
      rules
    );
  }, [formOpen, editingRule?.id, keywordDraft, matchTypeDraft, rules]);

  const loadRules = useCallback(async () => {
    setLoading(true);
    setEndpointError(null);
    try {
      const res = await fetchCommentKeywordRulesApi();
      setRules(res.rules);
      setHasLoadedOnce(true);
      onRuleCountChange?.(res.rules.length);
    } catch (err: any) {
      setEndpointError(
        err?.message || 'কীওয়ার্ড অটো-রিপ্লাই এন্ডপয়েন্ট এখনো সংযুক্ত হয়নি'
      );
      setHasLoadedOnce(true);
      onRuleCountChange?.(null);
    } finally {
      setLoading(false);
    }
  }, [onRuleCountChange]);

  useEffect(() => {
    void loadRules();
  }, [loadRules]);

  const openNewForm = () => {
    setEditingRule(null);
    setKeywordDraft('');
    setMatchTypeDraft('contains');
    setReplyDraft('');
    setPriorityDraft(sortedRules.length + 1);
    setEnabledDraft(true);
    setHideOnMatchDraft(false);
    setFormError(null);
    setActionError(null);
    setFormOpen(true);
  };

  const openEditForm = (rule: CommentKeywordRule) => {
    setEditingRule(rule);
    setKeywordDraft(rule.keyword);
    setMatchTypeDraft(rule.matchType);
    setReplyDraft(rule.replyText);
    setPriorityDraft(rule.priority ?? 1);
    setEnabledDraft(rule.enabled !== false);
    setHideOnMatchDraft(Boolean(rule.hideOnMatch));
    setFormError(null);
    setActionError(null);
    setFormOpen(true);
  };

  const insertPlaceholderToken = (token: string) => {
    const el = replyTextareaRef.current;
    if (!el) {
      setReplyDraft((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${token}`);
      return;
    }
    const start = el.selectionStart ?? replyDraft.length;
    const end = el.selectionEnd ?? replyDraft.length;
    const next = `${replyDraft.slice(0, start)}${token}${replyDraft.slice(end)}`;
    setReplyDraft(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyword = keywordDraft.trim();
    const replyText = replyDraft.trim();
    if (!keyword) {
      setFormError('কীওয়ার্ড লিখুন');
      return;
    }
    if (!replyText) {
      setFormError('অটো-রিপ্লাই মেসেজ লিখুন');
      return;
    }
    const parsedPriority = Number.isFinite(Number(priorityDraft))
      ? Math.max(1, Math.min(999, Math.floor(Number(priorityDraft))))
      : sortedRules.length + 1;

    setSavingForm(true);
    setFormError(null);
    setActionError(null);
    try {
      if (editingRule) {
        const res = await updateCommentKeywordRuleApi(editingRule.id, {
          keyword,
          matchType: matchTypeDraft,
          replyText,
          enabled: enabledDraft,
          priority: parsedPriority,
          hideOnMatch: hideOnMatchDraft,
        });
        const nextList = rules.map((r) => (r.id === editingRule.id ? res.rule : r));
        setRules(nextList);
        onRuleCountChange?.(nextList.length);
      } else {
        const res = await createCommentKeywordRuleApi({
          keyword,
          matchType: matchTypeDraft,
          replyText,
          enabled: enabledDraft,
          priority: parsedPriority,
          hideOnMatch: hideOnMatchDraft,
          ...(currentStaffName ? { createdBy: currentStaffName } : {}),
        });
        const nextList = [...rules, res.rule];
        setRules(nextList);
        onRuleCountChange?.(nextList.length);
      }
      setFormOpen(false);
      setEditingRule(null);
    } catch (err: any) {
      setFormError(err?.message || 'কীওয়ার্ড রুল সংরক্ষণ করা যায়নি — আবার চেষ্টা করুন');
    } finally {
      setSavingForm(false);
    }
  };

  const handleToggleRule = async (rule: CommentKeywordRule) => {
    if (busyRuleId) return;
    setBusyRuleId(rule.id);
    setActionError(null);
    try {
      const nextEnabled = rule.enabled === false;
      const res = await updateCommentKeywordRuleApi(rule.id, { enabled: nextEnabled });
      setRules((prev) => prev.map((r) => (r.id === rule.id ? res.rule : r)));
    } catch (err: any) {
      setActionError(err?.message || 'রুল স্ট্যাটাস পরিবর্তন করা যায়নি');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleShiftPriority = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sortedRules.length || busyRuleId) return;
    const current = sortedRules[index];
    const neighbor = sortedRules[targetIdx];
    setBusyRuleId(current.id);
    setActionError(null);
    try {
      const curPri = current.priority ?? index + 1;
      const neighPri = neighbor.priority ?? targetIdx + 1;
      const nextCurPri = curPri === neighPri ? targetIdx + 1 : neighPri;
      const nextNeighPri = curPri === neighPri ? index + 1 : curPri;
      const [resCur, resNeigh] = await Promise.all([
        updateCommentKeywordRuleApi(current.id, { priority: nextCurPri }),
        updateCommentKeywordRuleApi(neighbor.id, { priority: nextNeighPri }),
      ]);
      setRules((prev) =>
        prev.map((r) =>
          r.id === current.id ? resCur.rule : r.id === neighbor.id ? resNeigh.rule : r
        )
      );
    } catch (err: any) {
      setActionError(err?.message || 'অগ্রাধিকার পরিবর্তন করা যায়নি');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteRule = async (id: string) => {
    if (busyRuleId) return;
    setBusyRuleId(id);
    setActionError(null);
    try {
      await deleteCommentKeywordRuleApi(id);
      const nextList = rules.filter((r) => r.id !== id);
      setRules(nextList);
      onRuleCountChange?.(nextList.length);
      setConfirmDeleteId(null);
    } catch (err: any) {
      setActionError(err?.message || 'কীওয়ার্ড রুল মুছে ফেলা যায়নি');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleRunTester = (e: React.FormEvent) => {
    e.preventDefault();
    if (!testerInput.trim()) {
      setTesterResult(null);
      return;
    }
    setTesterResult(evaluateCommentKeywordRules(testerInput, sortedRules, siteSettings));
  };

  const enabledCount = rules.filter((r) => r.enabled !== false).length;

  return (
    <section
      ref={sectionRef}
      data-testid="rules-comment-keyword-section"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.05)] overflow-hidden"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="w-full px-4 sm:px-5 py-3.5 min-h-[56px] flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
      >
        <span className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-[#FFF9EC] border border-[#F2A007]/35 text-[#B45309] flex items-center justify-center shrink-0">
            <Zap className="w-[18px] h-[18px]" />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-bold text-[#0F172A] dark:text-white leading-snug">
              কমেন্ট কীওয়ার্ড অটো-রিপ্লাই
            </span>
            <span className="block text-[12px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {endpointError
                ? 'এখনো সংযুক্ত হয়নি'
                : !hasLoadedOnce
                  ? 'লোড হচ্ছে...'
                  : rules.length === 0
                    ? 'কোনো কীওয়ার্ড রুল নেই'
                    : `${toBanglaDigits(enabledCount)}টি চালু · মোট ${toBanglaDigits(rules.length)}টি`}
            </span>
          </span>
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#0F766E]' : ''
          }`}
        />
      </button>

      {open && (
        <div className="px-4 sm:px-5 pb-5 pt-3.5 border-t border-slate-100 dark:border-slate-800 space-y-4">
          {/* Honest Priority Explanation */}
          <div className="px-3.5 py-2.5 rounded-xl bg-[#F8FAFC] dark:bg-slate-950/60 border border-[#E5EAF1] dark:border-slate-800 text-[12.5px] text-[#334155] dark:text-slate-300">
            কীওয়ার্ড মিললে বট সরাসরি এই উত্তর দেয় — সাধারণ AI কমেন্ট উত্তরের আগে কাজ করে।
          </div>

          {loading && !hasLoadedOnce ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-[#0F766E]" />
              <span>কীওয়ার্ড রুল লোড হচ্ছে...</span>
            </div>
          ) : endpointError ? (
            /* Honest Unconnected Worker State (NO fake local fallback) */
            <div
              data-testid="comment-keyword-unconnected"
              className="p-5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-center space-y-2.5"
            >
              <AlertTriangle className="w-6 h-6 text-amber-600 mx-auto" />
              <div className="text-[13.5px] font-bold text-amber-950 dark:text-amber-100">
                এখনো সংযুক্ত হয়নি
              </div>
              <p className="text-[12px] text-amber-900/90 dark:text-amber-200/90 max-w-md mx-auto">
                {endpointError}
              </p>
              <button
                type="button"
                onClick={() => void loadRules()}
                disabled={loading}
                className="h-9 px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-[12.5px] font-semibold text-amber-950 dark:text-amber-200 hover:bg-amber-100/60 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>পুনরায় চেষ্টা করুন</span>
              </button>
            </div>
          ) : (
            <>
              {actionError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12.5px] text-rose-700 dark:text-rose-300 flex items-center justify-between gap-2"
                >
                  <span>{actionError}</span>
                  <button
                    type="button"
                    onClick={() => setActionError(null)}
                    className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
                    aria-label="বন্ধ করুন"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Header Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold text-slate-600 dark:text-slate-400 tabular-nums">
                  {sortedRules.length > 0
                    ? `অগ্রাধিকার অনুযায়ী ${toBanglaDigits(sortedRules.length)}টি রুল`
                    : 'এখনো কোনো কীওয়ার্ড অটো-রিপ্লাই রুল নেই'}
                </span>
                {!formOpen && (
                  <button
                    type="button"
                    data-testid="comment-keyword-add-btn"
                    onClick={openNewForm}
                    className="h-9 px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>নতুন কীওয়ার্ড রুল</span>
                  </button>
                )}
              </div>

              {/* Add / Edit Inline Card Form */}
              {formOpen && (
                <form
                  onSubmit={(e) => void handleSaveForm(e)}
                  data-testid="comment-keyword-form"
                  className="rounded-xl border border-[#0F766E]/35 bg-[#FAFBFD] dark:bg-slate-950/70 p-4 space-y-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-[14px] font-bold text-[#0F172A] dark:text-white">
                      {editingRule ? 'কীওয়ার্ড রুল সম্পাদনা' : 'নতুন কীওয়ার্ড রুল'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setFormOpen(false);
                        setEditingRule(null);
                        setFormError(null);
                      }}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="বন্ধ করুন"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-[12px] font-semibold text-rose-700 dark:text-rose-300"
                    >
                      {formError}
                    </div>
                  )}

                  {duplicateWarningRule && (
                    <div
                      data-testid="comment-keyword-duplicate-warning"
                      className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[12px] text-amber-900 dark:text-amber-200 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span>
                        একই কীওয়ার্ড ও মিলের ধরনের রুল আগে থেকেই আছে (অগ্রাধিকার{' '}
                        {toBanglaDigits(duplicateWarningRule.priority)})।
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-1">
                      <label className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        কীওয়ার্ড *
                      </label>
                      <input
                        type="text"
                        required
                        data-testid="comment-keyword-input"
                        value={keywordDraft}
                        onChange={(e) => {
                          setKeywordDraft(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="যেমন: দাম কত / price"
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        মিলের ধরন
                      </label>
                      <select
                        data-testid="comment-keyword-match-select"
                        value={matchTypeDraft}
                        onChange={(e) =>
                          setMatchTypeDraft(e.target.value as CommentKeywordMatchType)
                        }
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      >
                        {MATCH_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        অগ্রাধিকার
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={priorityDraft}
                        onChange={(e) =>
                          setPriorityDraft(Math.max(1, Number(e.target.value) || 1))
                        }
                        className="w-full h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] tabular-nums text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                      অটো-রিপ্লাই মেসেজ *
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {PLACEHOLDER_CHIPS.map((chip) => (
                        <button
                          key={chip.token}
                          type="button"
                          onClick={() => insertPlaceholderToken(chip.token)}
                          className="h-7 px-2 rounded-lg bg-[#FFF9EC] border border-[#F2A007]/45 text-[11px] font-semibold text-amber-950 hover:bg-amber-100/80 cursor-pointer"
                        >
                          + {chip.label}
                        </button>
                      ))}
                    </div>
                    <textarea
                      ref={replyTextareaRef}
                      rows={3}
                      required
                      data-testid="comment-keyword-reply-input"
                      value={replyDraft}
                      onChange={(e) => {
                        setReplyDraft(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="কমেন্টে বা উত্তরে পাঠানোর মেসেজ লিখুন..."
                      className="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabledDraft}
                          onClick={() => setEnabledDraft((p) => !p)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                            enabledDraft
                              ? 'bg-[#0F766E] border-[#0F766E]'
                              : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                              enabledDraft ? 'translate-x-4' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                        <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                          চালু রাখুন
                        </span>
                      </label>

                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={hideOnMatchDraft}
                          data-testid="comment-keyword-hide-on-match-toggle"
                          onClick={() => setHideOnMatchDraft((p) => !p)}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                            hideOnMatchDraft
                              ? 'bg-[#B23A55] border-[#B23A55]'
                              : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                              hideOnMatchDraft ? 'translate-x-4' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                        <span className="text-[12px] font-semibold text-slate-700 dark:text-slate-300">
                          মিললে কমেন্ট লুকান
                        </span>
                      </label>
                    </div>

                    <div className="flex items-center gap-2 ml-auto">
                      <button
                        type="button"
                        disabled={savingForm}
                        onClick={() => {
                          setFormOpen(false);
                          setEditingRule(null);
                          setFormError(null);
                        }}
                        className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[12.5px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                      >
                        বাতিল
                      </button>
                      <button
                        type="submit"
                        data-testid="comment-keyword-save-btn"
                        disabled={savingForm}
                        className="h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] text-white text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {savingForm ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>সংরক্ষণ করুন</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Rule Rows */}
              {sortedRules.length > 0 && (
                <div className="space-y-2.5">
                  {sortedRules.map((rule, idx) => {
                    const isEnabled = rule.enabled !== false;
                    const isBusy = busyRuleId === rule.id;
                    return (
                      <div
                        key={rule.id}
                        data-testid={`comment-keyword-row-${rule.id}`}
                        className={`rounded-xl border border-[#E5EAF1] dark:border-slate-800 bg-[#F8FAFC]/70 dark:bg-slate-950/60 p-3.5 space-y-2 ${
                          !isEnabled ? 'opacity-65' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-[#E5EAF1] dark:border-slate-700 text-[11px] font-bold text-[#64748B] tabular-nums">
                                #{toBanglaDigits(rule.priority)}
                              </span>
                              <span className="text-[13.5px] font-bold text-[#0F172A] dark:text-white break-words">
                                {rule.keyword}
                              </span>
                              <span className="px-2 py-0.5 rounded-md bg-[#E6F4F1] dark:bg-teal-950/60 text-[#0F766E] dark:text-teal-300 text-[11px] font-semibold">
                                {COMMENT_KEYWORD_MATCH_LABELS[rule.matchType]}
                              </span>
                              {rule.hideOnMatch && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[11px] font-semibold">
                                  <EyeOff className="w-3 h-3" />
                                  <span>মিললে লুকাবে</span>
                                </span>
                              )}
                            </div>

                            <p className="text-[12.5px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
                              {rule.replyText}
                            </p>

                            {(rule.matchCount !== undefined || rule.lastMatchedAt) && (
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums pt-0.5">
                                {rule.matchCount !== undefined && (
                                  <span>মিল হয়েছে: {toBanglaDigits(rule.matchCount)} বার</span>
                                )}
                                {rule.lastMatchedAt && (
                                  <span>· সর্বশেষ: {formatDhakaTime(rule.lastMatchedAt)}</span>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={isBusy || idx === 0}
                              onClick={() => void handleShiftPriority(idx, -1)}
                              aria-label="উপরে তুলুন"
                              title="অগ্রাধিকার বাড়ান"
                              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 hover:text-[#0F766E] disabled:opacity-40 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isBusy || idx === sortedRules.length - 1}
                              onClick={() => void handleShiftPriority(idx, 1)}
                              aria-label="নিচে নামান"
                              title="অগ্রাধিকার কমান"
                              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 hover:text-[#0F766E] disabled:opacity-40 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              role="switch"
                              aria-checked={isEnabled}
                              aria-label={`${rule.keyword} চালু বা বন্ধ`}
                              disabled={isBusy}
                              onClick={() => void handleToggleRule(rule)}
                              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer mx-1 ${
                                isEnabled
                                  ? 'bg-[#0F766E] border-[#0F766E]'
                                  : 'bg-slate-200 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              <span
                                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                  isEnabled ? 'translate-x-4' : 'translate-x-0.5'
                                }`}
                              />
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => openEditForm(rule)}
                              aria-label="সম্পাদনা"
                              title="সম্পাদনা"
                              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 hover:text-[#0F766E] flex items-center justify-center cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(rule.id)}
                              aria-label="মুছে ফেলুন"
                              title="মুছে ফেলুন"
                              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-rose-600 hover:bg-rose-50 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {confirmDeleteId === rule.id && (
                          <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold text-rose-600">
                              এই কীওয়ার্ড রুলটি মুছে ফেলবেন?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11.5px] font-semibold text-slate-600 cursor-pointer"
                              >
                                বাতিল
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteRule(rule.id)}
                                className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                {isBusy && <Loader2 className="w-3 h-3 animate-spin" />}
                                <span>হ্যাঁ, মুছুন</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Non-sending Local Keyword Rule Tester */}
              <div
                data-testid="comment-keyword-tester"
                className="rounded-xl border border-[#E5EAF1] dark:border-slate-800 bg-[#FAFBFD] dark:bg-slate-950/60 p-3.5 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-[#0F172A] dark:text-white">
                    <FlaskConical className="w-3.5 h-3.5 text-[#0F766E]" />
                    <span>কীওয়ার্ড পরীক্ষা করুন</span>
                  </span>
                  <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                    লোকাল পরীক্ষা — Facebook-এ কিছুই পাঠানো হবে না
                  </span>
                </div>

                <form onSubmit={handleRunTester} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    data-testid="comment-keyword-tester-input"
                    value={testerInput}
                    onChange={(e) => {
                      setTesterInput(e.target.value);
                      if (!e.target.value.trim()) setTesterResult(null);
                    }}
                    placeholder="নমুনা কমেন্ট লিখুন (যেমন: এটার দাম কত?)"
                    className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                  />
                  <button
                    type="submit"
                    data-testid="comment-keyword-tester-btn"
                    disabled={!testerInput.trim()}
                    className="h-9 px-3.5 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 text-white text-[12.5px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    পরীক্ষা করুন
                  </button>
                </form>

                {testerResult && (
                  <div
                    data-testid="comment-keyword-tester-result"
                    className={`p-3 rounded-xl border text-[12.5px] space-y-1 ${
                      testerResult.matched
                        ? 'bg-[#F0FDFA] dark:bg-teal-950/30 border-[#99F6E4] dark:border-teal-800 text-[#0F172A] dark:text-slate-100'
                        : 'bg-white dark:bg-slate-900 border-[#E5EAF1] dark:border-slate-800 text-[#475569] dark:text-slate-300'
                    }`}
                  >
                    {testerResult.matched && testerResult.rule ? (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5 font-bold text-[#0F766E] dark:text-teal-300">
                          <span>
                            মিলেছে: “{testerResult.rule.keyword}” (
                            {COMMENT_KEYWORD_MATCH_LABELS[testerResult.rule.matchType]} ·
                            অগ্রাধিকার #{toBanglaDigits(testerResult.rule.priority)})
                          </span>
                          {testerResult.hideOnMatch && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-[11px]">
                              মিললে কমেন্ট লুকাবে
                            </span>
                          )}
                        </div>
                        <p className="text-[12.5px] text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                          উত্তর: {testerResult.replyText}
                        </p>
                      </>
                    ) : (
                      <p>
                        কোনো কীওয়ার্ড রুলের সাথে মেলেনি — সাধারণ AI কমেন্ট উত্তরের পথে যাবে।
                      </p>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
