import React, { useEffect, useState } from 'react';
import { Check, Loader2, MousePointerClick } from 'lucide-react';
import type {
  AutoButtonRuleCategory,
  AutoButtonRuleConfig,
  SavedStaffButtonSet,
  SiteSettings,
} from '../../../types';
import {
  AUTO_BUTTON_CATEGORIES,
  getDefaultAutoButtonsForCategory,
  loadAutoButtonRules,
  loadSavedStaffButtonSets,
  normalizeAutoButtonRules,
} from '../../../lib/chatButtonSets';

export interface AutoButtonRulesSectionProps {
  siteSettings: SiteSettings;
  onSaveAutoButtonRules: (
    nextRules: Record<AutoButtonRuleCategory, AutoButtonRuleConfig>
  ) => Promise<boolean>;
}

export const AutoButtonRulesSection: React.FC<AutoButtonRulesSectionProps> = ({
  siteSettings,
  onSaveAutoButtonRules,
}) => {
  const [rules, setRules] = useState<Record<AutoButtonRuleCategory, AutoButtonRuleConfig>>(() =>
    loadAutoButtonRules(siteSettings)
  );
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  useEffect(() => {
    setRules(loadAutoButtonRules(siteSettings));
  }, [siteSettings?.autoButtonRules]);

  const savedSets: SavedStaffButtonSet[] = loadSavedStaffButtonSets(siteSettings);

  const toggleCategory = (cat: AutoButtonRuleCategory, nextEnabled: boolean) => {
    setSavedOk(false);
    setSaveErr(null);
    setRules((prev) => ({
      ...prev,
      [cat]: {
        ...prev[cat],
        enabled: nextEnabled,
      },
    }));
  };

  const changeSet = (cat: AutoButtonRuleCategory, buttonSetId: string) => {
    setSavedOk(false);
    setSaveErr(null);
    setRules((prev) => ({
      ...prev,
      [cat]: {
        ...prev[cat],
        buttonSetId: buttonSetId || undefined,
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveErr(null);
    setSavedOk(false);
    try {
      const normalized = normalizeAutoButtonRules(rules);
      const ok = await onSaveAutoButtonRules(normalized);
      if (!ok) {
        setSaveErr('অটো-বাটন রুল সংরক্ষণ করা যায়নি');
        return;
      }
      setSavedOk(true);
      window.setTimeout(() => setSavedOk(false), 2600);
    } catch {
      setSaveErr('অটো-বাটন রুল সংরক্ষণ করা যায়নি');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      data-testid="auto-button-rules-section"
      aria-label="অটো-বাটন রুলস"
      className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/75 dark:border-teal-800/70 text-[#0F766E] dark:text-teal-400 flex items-center justify-center shrink-0">
            <MousePointerClick className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white leading-tight">
              অটো-বাটন রুলস
            </h3>
            <p className="text-[12.5px] text-slate-600 dark:text-slate-400 mt-0.5">
              নির্দিষ্ট ধরনের বট উত্তরের সাথে স্বয়ংক্রিয়ভাবে বাটন যুক্ত হবে
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          data-testid="auto-button-rules-save-btn"
          className="min-h-[38px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D625B] disabled:opacity-50 text-white text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : savedOk ? (
            <Check className="w-3.5 h-3.5" />
          ) : null}
          <span>{savedOk ? 'সংরক্ষিত হয়েছে' : 'সংরক্ষণ করুন'}</span>
        </button>
      </div>

      <div className="divide-y divide-slate-200/80 dark:divide-slate-800 px-5">
        {AUTO_BUTTON_CATEGORIES.map((cat) => {
          const rule = rules[cat.key];
          const chosenSet = rule.buttonSetId
            ? savedSets.find((s) => s.id === rule.buttonSetId)
            : undefined;
          const activePreviewBtns =
            chosenSet?.buttons || getDefaultAutoButtonsForCategory(cat.key, siteSettings);

          return (
            <div
              key={cat.key}
              data-testid={`auto-button-rule-row-${cat.key}`}
              className="py-4 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <label
                    htmlFor={`auto-button-switch-${cat.key}`}
                    className="block text-[14px] font-semibold text-slate-900 dark:text-white cursor-pointer"
                  >
                    {cat.labelBn}
                  </label>
                  <p className="text-[12.5px] text-slate-600 dark:text-slate-400 mt-0.5">
                    {cat.descriptionBn}
                  </p>
                </div>

                <button
                  id={`auto-button-switch-${cat.key}`}
                  type="button"
                  role="switch"
                  aria-checked={rule.enabled}
                  aria-label={cat.labelBn}
                  data-testid={`auto-button-toggle-${cat.key}`}
                  onClick={() => toggleCategory(cat.key, !rule.enabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40 ${
                    rule.enabled
                      ? 'bg-[#0F766E] border-[#0F766E]'
                      : 'bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-slate-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform duration-150 ${
                      rule.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {rule.enabled && (
                <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <select
                    aria-label={`${cat.labelBn} বাটন সেট`}
                    data-testid={`auto-button-set-select-${cat.key}`}
                    value={rule.buttonSetId || ''}
                    onChange={(e) => changeSet(cat.key, e.target.value)}
                    className="sm:w-64 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-[12.5px] text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
                  >
                    <option value="">ডিফল্ট বাটন ({cat.labelBn})</option>
                    {savedSets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>

                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {activePreviewBtns.map((b) => (
                      <span
                        key={b.id}
                        className="px-2 py-0.5 rounded-md border border-teal-200 dark:border-teal-800/70 bg-teal-50/70 dark:bg-teal-950/40 text-[11.5px] font-medium text-[#0F766E] dark:text-teal-300 truncate max-w-[160px]"
                      >
                        {b.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {saveErr && (
        <div className="px-5 pb-4">
          <p className="text-[12.5px] font-medium text-rose-600 dark:text-rose-400">
            {saveErr}
          </p>
        </div>
      )}
    </section>
  );
};
