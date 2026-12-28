import React, { useState } from 'react';
import { Check, AlertCircle, CheckCircle2, Loader2, SlidersHorizontal } from 'lucide-react';
import type { SiteSettings, StorefrontTemplateConfig, StorefrontTemplateId } from '../../types';
import {
  STOREFRONT_TEMPLATE_REGISTRY,
  buildTemplateSwitchPatch,
  resolveActiveTemplateId,
  type StorefrontTemplateDefinition,
} from '../../utils/storefrontTemplates';
import { StorefrontTemplateEditPanel } from './StorefrontTemplateEditPanel';

interface StorefrontTemplatePickerProps {
  settings: SiteSettings;
  onSwitchTemplate: (
    patch: Pick<SiteSettings, 'activeStorefrontTemplateId' | 'storefrontTemplateSettings'>,
    nextTemplateId: StorefrontTemplateId
  ) => Promise<void>;
  onSaveTemplateEdit?: (
    patch: Pick<SiteSettings, 'storefrontTemplateSettings'>,
    templateId: StorefrontTemplateId,
    action: 'save' | 'reset'
  ) => Promise<void>;
  onPreviewTemplate?: (
    templateId: StorefrontTemplateId,
    draftConfig: StorefrontTemplateConfig
  ) => void;
}

const TemplateWireframePreview: React.FC<{ variant: 'current' | 'softvally' }> = ({ variant }) => {
  if (variant === 'softvally') {
    return (
      <div
        aria-hidden="true"
        className="w-full aspect-[16/10] rounded-xl bg-[#FFF5F8] border border-[#F1D8E2] p-2 flex flex-col gap-1.5 overflow-hidden"
      >
        <div className="h-2 rounded-sm bg-[#6E2642]" />
        <div className="h-3.5 rounded-md bg-white border border-[#F1E2E7] px-2 flex items-center justify-between">
          <div className="w-10 h-1.5 rounded-sm bg-[#BE3E6D]" />
          <div className="w-16 h-2 rounded-full bg-[#FFF2F6] border border-[#F0D8E0]" />
          <div className="flex gap-1">
            <div className="w-2 h-2 rounded-full bg-[#F1D2DE]" />
            <div className="w-2 h-2 rounded-full bg-[#BE3E6D]" />
          </div>
        </div>
        <div className="flex-1 min-h-0 rounded-lg bg-[#FCEBF1] border border-[#F0D8E0] p-2 flex flex-col justify-end gap-1">
          <div className="w-2/5 h-2 rounded-sm bg-[#6E2642]/75" />
          <div className="w-12 h-2.5 rounded-full bg-[#BE3E6D]" />
        </div>
        <div className="grid grid-cols-4 gap-1.5 h-9">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="rounded-md bg-white border border-[#F1E2E7] p-1 flex flex-col gap-0.5"
            >
              <div className="flex-1 rounded-sm bg-[#FAF0F4]" />
              <div className="w-3/4 h-1 rounded-sm bg-[#BE3E6D]/60" />
            </div>
          ))}
        </div>
        <div className="h-2 rounded-sm bg-[#20151C]" />
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className="w-full aspect-[16/10] rounded-xl bg-[#FAF6F0] dark:bg-slate-800/80 border border-[#E7E0CF] dark:border-slate-700 p-2.5 flex flex-col gap-2 overflow-hidden"
    >
      <div className="h-3.5 rounded-md bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 px-2 flex items-center justify-between">
        <div className="w-11 h-1.5 rounded-sm bg-[#0F766E]" />
        <div className="flex gap-1.5">
          <div className="w-6 h-1.5 rounded-sm bg-slate-300 dark:bg-slate-600" />
          <div className="w-6 h-1.5 rounded-sm bg-slate-300 dark:bg-slate-600" />
          <div className="w-6 h-1.5 rounded-sm bg-slate-300 dark:bg-slate-600" />
        </div>
        <div className="w-4 h-2 rounded-sm bg-[#F2A007]/80" />
      </div>
      <div className="flex-1 min-h-0 rounded-lg bg-[#0F766E]/15 dark:bg-[#0F766E]/25 border border-[#0F766E]/25 p-2.5 flex flex-col justify-center gap-1.5">
        <div className="w-2/5 h-2.5 rounded-sm bg-[#0F766E]/75" />
        <div className="w-3/5 h-1.5 rounded-sm bg-slate-400/70 dark:bg-slate-500" />
        <div className="w-14 h-3 rounded-sm bg-[#0F766E]" />
      </div>
      <div className="grid grid-cols-3 gap-1.5 h-10">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="rounded-md bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 p-1 flex flex-col gap-1"
          >
            <div className="flex-1 rounded-sm bg-slate-200/80 dark:bg-slate-700" />
            <div className="w-2/3 h-1 rounded-sm bg-[#0F766E]/50" />
          </div>
        ))}
      </div>
    </div>
  );
};

export const StorefrontTemplatePicker: React.FC<StorefrontTemplatePickerProps> = ({
  settings,
  onSwitchTemplate,
  onSaveTemplateEdit,
  onPreviewTemplate,
}) => {
  const activeTemplateId = resolveActiveTemplateId(settings);
  const [editingTemplate, setEditingTemplate] = useState<StorefrontTemplateDefinition | null>(null);
  const [pendingTemplate, setPendingTemplate] = useState<StorefrontTemplateDefinition | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  if (editingTemplate && onSaveTemplateEdit) {
    return (
      <StorefrontTemplateEditPanel
        template={editingTemplate}
        settings={settings}
        onBack={() => setEditingTemplate(null)}
        onSaveEdit={onSaveTemplateEdit}
        onPreviewTemplate={onPreviewTemplate}
      />
    );
  }

  const handleConfirmSwitch = async () => {
    if (!pendingTemplate || isSaving) return;
    const patch = buildTemplateSwitchPatch(settings, pendingTemplate.id);
    if (!patch) {
      setPendingTemplate(null);
      return;
    }

    setIsSaving(true);
    setFeedback(null);
    try {
      await onSwitchTemplate(patch, pendingTemplate.id);
      setFeedback({
        type: 'success',
        message: `"${pendingTemplate.nameBn}" চালু করা হয়েছে।`,
      });
      setPendingTemplate(null);
    } catch {
      setFeedback({
        type: 'error',
        message: 'টেমপ্লেট সংরক্ষণ করা যায়নি। আগের ডিজাইন অপরিবর্তিত আছে।',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div data-testid="storefront-template-picker" className="space-y-4">
      {feedback && (
        <div
          role="status"
          data-testid={`template-picker-${feedback.type}`}
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {STOREFRONT_TEMPLATE_REGISTRY.map((tpl) => {
          const isComingSoon = tpl.status === 'coming_soon';
          const isActive = !isComingSoon && activeTemplateId === tpl.id;

          return (
            <article
              key={tpl.id}
              data-testid={`template-card-${tpl.id}`}
              className={`rounded-2xl bg-white dark:bg-slate-900 border p-4 flex flex-col gap-3.5 transition-colors ${
                isActive
                  ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20'
                  : 'border-[#E7E0CF] dark:border-slate-700'
              }`}
            >
              <TemplateWireframePreview variant={tpl.previewVariant} />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {tpl.nameBn}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                    {tpl.descriptionBn}
                  </p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 mt-auto flex flex-wrap items-center justify-between gap-2.5">
                {isActive ? (
                  <span
                    data-testid={`template-active-badge-${tpl.id}`}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 text-xs font-bold"
                  >
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    সক্রিয়
                  </span>
                ) : isComingSoon ? (
                  <span
                    data-testid={`template-coming-soon-badge-${tpl.id}`}
                    aria-disabled="true"
                    className="inline-flex items-center min-h-[36px] px-3 rounded-lg bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 text-xs font-semibold select-none"
                  >
                    শীঘ্রই আসছে
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid={`template-use-btn-${tpl.id}`}
                    disabled={isSaving}
                    onClick={() => {
                      setFeedback(null);
                      setPendingTemplate(tpl);
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:opacity-60 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    ব্যবহার করুন
                  </button>
                )}

                {!isComingSoon && onSaveTemplateEdit && (
                  <button
                    type="button"
                    data-testid={`template-edit-btn-${tpl.id}`}
                    onClick={() => {
                      setFeedback(null);
                      setEditingTemplate(tpl);
                    }}
                    className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    টেমপ্লেট এডিট
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {pendingTemplate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="template-confirm-title"
          data-testid="template-switch-confirm-modal"
          className="fixed inset-0 z-[120] bg-slate-900/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xl">
            <h4
              id="template-confirm-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              টেমপ্লেট পরিবর্তন করবেন?
            </h4>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              &ldquo;{pendingTemplate.nameBn}&rdquo; সক্রিয় করা হবে।
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                data-testid="template-switch-cancel"
                disabled={isSaving}
                onClick={() => setPendingTemplate(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-60"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="template-switch-confirm"
                disabled={isSaving}
                onClick={handleConfirmSwitch}
                className="min-h-[40px] px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                নিশ্চিত করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
