import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Eye,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import type {
  HeroBannerItem,
  SiteSettings,
  StorefrontTemplateConfig,
  StorefrontTemplateHomeSectionConfig,
  StorefrontTemplateId,
} from '../../types';
import { normalizeHexColor } from '../../utils/brandColorEngine';
import {
  DEFAULT_TEMPLATE_HOME_SECTIONS,
  TEMPLATE_RECOMMENDED_DEFAULTS,
  buildTemplateEditSavePatch,
  buildTemplateResetPatch,
  resolveSingleTemplateConfig,
  type StorefrontTemplateDefinition,
} from '../../utils/storefrontTemplates';

interface StorefrontTemplateEditPanelProps {
  template: StorefrontTemplateDefinition;
  settings: SiteSettings;
  onBack: () => void;
  onSaveEdit: (
    patch: Pick<SiteSettings, 'storefrontTemplateSettings'>,
    templateId: StorefrontTemplateId,
    action: 'save' | 'reset'
  ) => Promise<void>;
  onPreviewTemplate?: (
    templateId: StorefrontTemplateId,
    draftConfig: StorefrontTemplateConfig
  ) => void;
}

const SECTION_LABEL_MAP = new Map<string, string>(
  DEFAULT_TEMPLATE_HOME_SECTIONS.map((s) => [s.id, s.labelBn])
);

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  testId?: string;
}> = ({ checked, onChange, label, testId }) => (
  <button
    type="button"
    role="switch"
    data-testid={testId}
    aria-checked={checked}
    aria-label={label}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E] ${
      checked ? 'bg-[#0F766E]' : 'bg-slate-300 dark:bg-slate-600'
    }`}
  >
    <span
      className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
        checked ? 'translate-x-5.5' : 'translate-x-1'
      }`}
    />
  </button>
);

const ColorField: React.FC<{
  label: string;
  value: string;
  recommended: string;
  onChange: (hex: string) => void;
  testIdPrefix: string;
}> = ({ label, value, recommended, onChange, testIdPrefix }) => {
  const safePickerValue = normalizeHexColor(value, recommended);
  const isDefault = safePickerValue === normalizeHexColor(recommended, recommended);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          {label}
        </label>
        <button
          type="button"
          onClick={() => onChange(recommended)}
          className={`text-[11px] font-medium px-2 py-0.5 rounded-md border transition-colors cursor-pointer ${
            isDefault
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
              : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600'
          }`}
        >
          ডিফল্ট: {recommended}
        </button>
      </div>
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className="w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-600 shrink-0"
          style={{ backgroundColor: safePickerValue }}
        />
        <input
          type="color"
          data-testid={`${testIdPrefix}-picker`}
          aria-label={label}
          value={safePickerValue}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          className="w-10 h-9 p-0.5 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 cursor-pointer shrink-0"
        />
        <input
          type="text"
          data-testid={`${testIdPrefix}-hex`}
          aria-label={`${label} হেক্স`}
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          onBlur={() => onChange(normalizeHexColor(value, recommended))}
          placeholder={recommended}
          className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
        />
      </div>
    </div>
  );
};

function moveArrayItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

export const StorefrontTemplateEditPanel: React.FC<StorefrontTemplateEditPanelProps> = ({
  template,
  settings,
  onBack,
  onSaveEdit,
  onPreviewTemplate,
}) => {
  const recommended = TEMPLATE_RECOMMENDED_DEFAULTS[template.id];
  const initialConfig = useMemo(
    () => resolveSingleTemplateConfig(settings, template.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [template.id, settings.storefrontTemplateSettings?.[template.id]?.updatedAt]
  );

  const [draft, setDraft] = useState<StorefrontTemplateConfig>(() => initialConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const isChatConfigured = settings.aiBotEnabled !== false;

  const liveBannerEntries = useMemo(() => {
    const raw = Array.isArray(settings.heroBanners) ? settings.heroBanners : [];
    const mapped = raw.map((banner: HeroBannerItem, idx: number) => ({
      id: banner?.id ? String(banner.id) : `hero-${idx}`,
      banner,
    }));
    const order = draft.heroOptions?.bannerOrder || [];
    const orderIdx = new Map<string, number>();
    order.forEach((id, idx) => orderIdx.set(id, idx));
    return [...mapped].sort((a, b) => {
      const ia = orderIdx.has(a.id) ? orderIdx.get(a.id)! : 9999;
      const ib = orderIdx.has(b.id) ? orderIdx.get(b.id)! : 9999;
      return ia - ib;
    });
  }, [settings.heroBanners, draft.heroOptions?.bannerOrder]);

  const selectedBannerSet = useMemo(() => {
    if (Array.isArray(draft.heroOptions?.selectedBannerIds)) {
      return new Set(draft.heroOptions!.selectedBannerIds);
    }
    return new Set(liveBannerEntries.map((e) => e.id));
  }, [draft.heroOptions?.selectedBannerIds, liveBannerEntries]);

  const homeSections: StorefrontTemplateHomeSectionConfig[] = useMemo(
    () =>
      draft.homeSections && draft.homeSections.length > 0
        ? draft.homeSections
        : DEFAULT_TEMPLATE_HOME_SECTIONS.map((s) => ({ id: s.id, enabled: true })),
    [draft.homeSections]
  );

  const updateColor = (key: keyof StorefrontTemplateConfig['colors'], val: string) => {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      colors: { ...prev.colors, [key]: val },
    }));
  };

  const updateAnnouncement = (
    patch: Partial<NonNullable<StorefrontTemplateConfig['announcement']>>
  ) => {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      announcement: {
        enabled: prev.announcement?.enabled ?? true,
        text: prev.announcement?.text ?? '',
        bgColor: prev.announcement?.bgColor ?? recommended.announcementBg,
        ...patch,
      },
    }));
  };

  const updateHeroOptions = (
    patch: Partial<NonNullable<StorefrontTemplateConfig['heroOptions']>>
  ) => {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      heroOptions: {
        autoplay: prev.heroOptions?.autoplay ?? true,
        showDots: prev.heroOptions?.showDots ?? true,
        selectedBannerIds: prev.heroOptions?.selectedBannerIds,
        bannerOrder: prev.heroOptions?.bannerOrder,
        ...patch,
      },
    }));
  };

  const handleToggleBanner = (bannerId: string) => {
    const nextSet = new Set(selectedBannerSet);
    if (nextSet.has(bannerId)) nextSet.delete(bannerId);
    else nextSet.add(bannerId);
    updateHeroOptions({ selectedBannerIds: Array.from(nextSet) });
  };

  const handleMoveBanner = (idx: number, delta: number) => {
    const currentOrder = liveBannerEntries.map((e) => e.id);
    const nextOrder = moveArrayItem(currentOrder, idx, idx + delta);
    updateHeroOptions({ bannerOrder: nextOrder });
  };

  const handleToggleSection = (idx: number, enabled: boolean) => {
    setFeedback(null);
    const next = homeSections.map((sec, i) => (i === idx ? { ...sec, enabled } : sec));
    setDraft((prev) => ({ ...prev, homeSections: next }));
  };

  const handleMoveSection = (idx: number, delta: number) => {
    setFeedback(null);
    const next = moveArrayItem(homeSections, idx, idx + delta);
    setDraft((prev) => ({ ...prev, homeSections: next }));
  };

  const updateProductCard = (
    patch: Partial<NonNullable<StorefrontTemplateConfig['productCard']>>
  ) => {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      productCard: {
        showDiscountBadge: prev.productCard?.showDiscountBadge ?? true,
        showWishlistHeart: prev.productCard?.showWishlistHeart ?? true,
        showBuyNowButton: prev.productCard?.showBuyNowButton ?? true,
        ...patch,
      },
    }));
  };

  const updateWidgets = (patch: Partial<NonNullable<StorefrontTemplateConfig['widgets']>>) => {
    setFeedback(null);
    setDraft((prev) => ({
      ...prev,
      widgets: {
        showMobileBottomNav: prev.widgets?.showMobileBottomNav ?? true,
        showChatButton: prev.widgets?.showChatButton ?? true,
        ...patch,
      },
    }));
  };

  const handleCancel = () => {
    setDraft(resolveSingleTemplateConfig(settings, template.id));
    setFeedback(null);
    onBack();
  };

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const normalizedDraft: StorefrontTemplateConfig = {
        ...draft,
        colors: {
          primary: normalizeHexColor(draft.colors.primary, recommended.colors.primary),
          accent: normalizeHexColor(draft.colors.accent, recommended.colors.accent),
          background: normalizeHexColor(draft.colors.background, recommended.colors.background),
          headerBg: normalizeHexColor(draft.colors.headerBg, recommended.colors.headerBg),
          footerBg: normalizeHexColor(draft.colors.footerBg, recommended.colors.footerBg),
        },
        announcement: {
          enabled: draft.announcement?.enabled ?? true,
          text: (draft.announcement?.text || '').trim() || initialConfig.announcement?.text || '',
          bgColor: normalizeHexColor(draft.announcement?.bgColor, recommended.announcementBg),
        },
      };
      const patch = buildTemplateEditSavePatch(settings, template.id, normalizedDraft);
      await onSaveEdit(patch, template.id, 'save');
      setDraft(normalizedDraft);
      setFeedback({ type: 'success', message: 'টেমপ্লেট সেটিংস সংরক্ষিত হয়েছে।' });
    } catch {
      setFeedback({
        type: 'error',
        message: 'সংরক্ষণ করা যায়নি। আগের সেটিংস অপরিবর্তিত আছে।',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmReset = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const patch = buildTemplateResetPatch(settings, template.id);
      await onSaveEdit(patch, template.id, 'reset');
      const resetConfig = patch.storefrontTemplateSettings?.[template.id];
      if (resetConfig) setDraft(resetConfig);
      setIsResetModalOpen(false);
      setFeedback({ type: 'success', message: 'এই টেমপ্লেটটি ডিফল্টে ফিরে গেছে।' });
    } catch {
      setIsResetModalOpen(false);
      setFeedback({
        type: 'error',
        message: 'ডিফল্টে ফেরানো যায়নি। আগের সেটিংস অপরিবর্তিত আছে।',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div data-testid={`template-edit-panel-${template.id}`} className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 rounded-2xl border border-[#E7E0CF] dark:border-slate-700 p-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="তালিকায় ফিরুন"
            className="w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-600 flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              টেমপ্লেট এডিট — {template.nameBn}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onPreviewTemplate && (
            <button
              type="button"
              data-testid="template-edit-preview-btn"
              onClick={() => onPreviewTemplate(template.id, draft)}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              প্রিভিউ
            </button>
          )}
          <button
            type="button"
            data-testid="template-edit-reset-btn"
            disabled={isSaving}
            onClick={() => setIsResetModalOpen(true)}
            className="min-h-[38px] px-3.5 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs font-bold inline-flex items-center gap-1.5 hover:bg-red-100 cursor-pointer disabled:opacity-60"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            ডিফল্টে ফিরুন
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          data-testid={`template-edit-${feedback.type}`}
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-200 dark:border-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 1. Colours */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 p-4 sm:p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">রং</h3>
          <div className="space-y-3.5">
            <ColorField
              label="প্রাইমারি / অ্যাক্সেন্ট রং"
              value={draft.colors.accent}
              recommended={recommended.colors.accent}
              testIdPrefix="tpl-color-accent"
              onChange={(hex) =>
                setDraft((prev) => ({
                  ...prev,
                  colors: { ...prev.colors, primary: hex, accent: hex },
                }))
              }
            />
            <ColorField
              label="ব্যাকগ্রাউন্ড রং"
              value={draft.colors.background || recommended.colors.background}
              recommended={recommended.colors.background}
              testIdPrefix="tpl-color-bg"
              onChange={(hex) => updateColor('background', hex)}
            />
            <ColorField
              label="হেডার রং"
              value={draft.colors.headerBg}
              recommended={recommended.colors.headerBg}
              testIdPrefix="tpl-color-header"
              onChange={(hex) => updateColor('headerBg', hex)}
            />
            <ColorField
              label="ফুটার রং"
              value={draft.colors.footerBg}
              recommended={recommended.colors.footerBg}
              testIdPrefix="tpl-color-footer"
              onChange={(hex) => updateColor('footerBg', hex)}
            />
          </div>
        </section>

        {/* 2. Announcement Bar */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">অ্যানাউন্সমেন্ট বার</h3>
            <ToggleSwitch
              label="অ্যানাউন্সমেন্ট বার চালু"
              testId="tpl-announcement-toggle"
              checked={draft.announcement?.enabled ?? true}
              onChange={(enabled) => updateAnnouncement({ enabled })}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="tpl-announcement-text"
              className="text-xs font-semibold text-slate-700 dark:text-slate-200 block"
            >
              বার্তা (বাংলা)
            </label>
            <input
              id="tpl-announcement-text"
              type="text"
              data-testid="tpl-announcement-text"
              value={draft.announcement?.text ?? ''}
              onChange={(e) => updateAnnouncement({ text: e.target.value })}
              placeholder="সারা বাংলাদেশে ক্যাশ অন ডেলিভারি"
              className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#0F766E]"
            />
          </div>

          <ColorField
            label="অ্যানাউন্সমেন্ট ব্যাকগ্রাউন্ড"
            value={draft.announcement?.bgColor || recommended.announcementBg}
            recommended={recommended.announcementBg}
            testIdPrefix="tpl-color-announcement"
            onChange={(hex) => updateAnnouncement({ bgColor: hex })}
          />
        </section>

        {/* 3. Hero / Banner */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 p-4 sm:p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">হিরো / ব্যানার</h3>

          <div className="flex items-center justify-between py-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">অটোপ্লে</span>
            <ToggleSwitch
              label="হিরো অটোপ্লে"
              testId="tpl-hero-autoplay"
              checked={draft.heroOptions?.autoplay ?? true}
              onChange={(autoplay) => updateHeroOptions({ autoplay })}
            />
          </div>

          <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800 pt-3">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">ডট দেখান</span>
            <ToggleSwitch
              label="হিরো ডট দেখান"
              testId="tpl-hero-dots"
              checked={draft.heroOptions?.showDots ?? true}
              onChange={(showDots) => updateHeroOptions({ showDots })}
            />
          </div>

          {liveBannerEntries.length > 0 ? (
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              {liveBannerEntries.map((entry, idx) => {
                const isSelected = selectedBannerSet.has(entry.id);
                return (
                  <div
                    key={entry.id}
                    className="flex items-center gap-2.5 p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60"
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggleBanner(entry.id)}
                      aria-label={entry.banner.title || `ব্যানার ${idx + 1}`}
                      className="w-4 h-4 accent-[#0F766E] cursor-pointer shrink-0"
                    />
                    <div className="w-12 h-8 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden shrink-0">
                      {(entry.banner.image || entry.banner.mobileImage) && (
                        <img
                          src={entry.banner.image || entry.banner.mobileImage}
                          alt={entry.banner.title || `ব্যানার ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>
                    <span className="flex-1 min-w-0 text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                      {entry.banner.title || `ব্যানার ${idx + 1}`}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        aria-label="উপরে নিন"
                        onClick={() => handleMoveBanner(idx, -1)}
                        className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-600 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === liveBannerEntries.length - 1}
                        aria-label="নিচে নিন"
                        onClick={() => handleMoveBanner(idx, 1)}
                        className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-600 disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
              এখনো কোনো হিরো ব্যানার নেই।
            </p>
          )}
        </section>

        {/* 4. Home Section Order & Visibility */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            হোম সেকশন অর্ডার ও দৃশ্যমানতা
          </h3>
          <div className="space-y-2">
            {homeSections.map((section, idx) => (
              <div
                key={section.id}
                data-testid={`tpl-section-row-${section.id}`}
                className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60"
              >
                <span className="text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 truncate flex-1">
                  {SECTION_LABEL_MAP.get(section.id) || section.id}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid={`tpl-section-up-${section.id}`}
                    disabled={idx === 0}
                    aria-label="উপরে নিন"
                    onClick={() => handleMoveSection(idx, -1)}
                    className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-600 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    data-testid={`tpl-section-down-${section.id}`}
                    disabled={idx === homeSections.length - 1}
                    aria-label="নিচে নিন"
                    onClick={() => handleMoveSection(idx, 1)}
                    className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-600 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-600 disabled:opacity-35 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <ToggleSwitch
                    label={SECTION_LABEL_MAP.get(section.id) || section.id}
                    testId={`tpl-section-toggle-${section.id}`}
                    checked={section.enabled}
                    onChange={(enabled) => handleToggleSection(idx, enabled)}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 5. Product Card Options */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">প্রোডাক্ট কার্ড</h3>
          <div className="flex items-center justify-between py-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              ডিসকাউন্ট ব্যাজ
            </span>
            <ToggleSwitch
              label="ডিসকাউন্ট ব্যাজ"
              testId="tpl-card-discount"
              checked={draft.productCard?.showDiscountBadge ?? true}
              onChange={(showDiscountBadge) => updateProductCard({ showDiscountBadge })}
            />
          </div>
          <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800 pt-3">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              উইশলিস্ট হার্ট
            </span>
            <ToggleSwitch
              label="উইশলিস্ট হার্ট"
              testId="tpl-card-wishlist"
              checked={draft.productCard?.showWishlistHeart ?? true}
              onChange={(showWishlistHeart) => updateProductCard({ showWishlistHeart })}
            />
          </div>
          <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800 pt-3">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              এখনই কিনুন বাটন
            </span>
            <ToggleSwitch
              label="এখনই কিনুন বাটন"
              testId="tpl-card-buynow"
              checked={draft.productCard?.showBuyNowButton ?? true}
              onChange={(showBuyNowButton) => updateProductCard({ showBuyNowButton })}
            />
          </div>
        </section>

        {/* 6. Mobile Bottom Nav & Chat */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-[#E7E0CF] dark:border-slate-700 p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">নেভিগেশন ও চ্যাট</h3>
          <div className="flex items-center justify-between py-1">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              মোবাইল বটম ন্যাভ
            </span>
            <ToggleSwitch
              label="মোবাইল বটম ন্যাভ"
              testId="tpl-widget-bottomnav"
              checked={draft.widgets?.showMobileBottomNav ?? true}
              onChange={(showMobileBottomNav) => updateWidgets({ showMobileBottomNav })}
            />
          </div>
          {isChatConfigured && (
            <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800 pt-3">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                চ্যাট বাটন
              </span>
              <ToggleSwitch
                label="চ্যাট বাটন"
                testId="tpl-widget-chat"
                checked={draft.widgets?.showChatButton ?? true}
                onChange={(showChatButton) => updateWidgets({ showChatButton })}
              />
            </div>
          )}
        </section>
      </div>

      {/* Bottom Sticky Action Bar */}
      <div className="sticky bottom-3 z-20 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-[#E7E0CF] dark:border-slate-700 shadow-lg p-3 sm:p-4 flex flex-wrap items-center justify-end gap-2.5">
        <button
          type="button"
          data-testid="template-edit-cancel-btn"
          disabled={isSaving}
          onClick={handleCancel}
          className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
        >
          বাতিল
        </button>
        <button
          type="button"
          data-testid="template-edit-save-btn"
          disabled={isSaving}
          onClick={handleSave}
          className="min-h-[40px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
        >
          {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          সেভ করুন
        </button>
      </div>

      {/* Reset Confirm Modal */}
      {isResetModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="template-reset-title"
          data-testid="template-reset-confirm-modal"
          className="fixed inset-0 z-[120] bg-slate-900/45 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 space-y-4 shadow-xl">
            <h4
              id="template-reset-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              ডিফল্টে ফিরবেন?
            </h4>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              শুধু &ldquo;{template.nameBn}&rdquo;-এর এডিট সেটিংস ডিফল্টে ফিরবে।
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                data-testid="template-reset-cancel"
                disabled={isSaving}
                onClick={() => setIsResetModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 cursor-pointer disabled:opacity-60"
              >
                বাতিল
              </button>
              <button
                type="button"
                data-testid="template-reset-confirm"
                disabled={isSaving}
                onClick={handleConfirmReset}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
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
