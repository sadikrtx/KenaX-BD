import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Clock,
  Layers,
  LayoutGrid,
  Loader2,
  Megaphone,
  Palette,
  RotateCcw,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type { SiteSettings, HomeSliderSectionsSettings } from '../../types';
import { isLightHexColor } from '../../utils/storeProfileEngine';
import { SECTION_1_TABS, SECTION_2_TABS } from '../../utils/homeCollectionMatcher';
import { useLanguage } from '../../context/LanguageContext';

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export interface AdminHomepageBarsControlProps {
  settings: SiteSettings;
  onSavePatch: (patch: Partial<SiteSettings>) => Promise<void>;
}

export const AdminHomepageBarsControl: React.FC<AdminHomepageBarsControlProps> = ({
  settings,
  onSavePatch,
}) => {
  const { t } = useLanguage();
  const defaultBarBg =
    settings.announcementBarStyle === 'urgent' ? '#B91C1C' : '#0E6B5C';

  const [barEnabled, setBarEnabled] = useState<boolean>(
    settings.announcementBarEnabled !== false
  );
  const [barText, setBarText] = useState<string>(settings.announcementBarText ?? '');
  const [barBgColor, setBarBgColor] = useState<string>(
    settings.announcementBarBgColor && HEX_COLOR_RE.test(settings.announcementBarBgColor.trim())
      ? settings.announcementBarBgColor.trim()
      : ''
  );
  const [trustStripEnabled, setTrustStripEnabled] = useState<boolean>(
    settings.showTrustBadgesStrip !== false
  );
  const [thumbnailPosition, setThumbnailPosition] = useState<'bottom' | 'left'>(
    settings.productThumbnailPosition === 'left' ? 'left' : 'bottom'
  );
  const [sliderSettings, setSliderSettings] = useState<HomeSliderSectionsSettings>(
    () => settings.homeSliderSections || {}
  );
  const [isDirtySliders, setIsDirtySliders] = useState(false);

  const [isDirtyBar, setIsDirtyBar] = useState(false);
  const [savingBar, setSavingBar] = useState(false);
  const [savingTrust, setSavingTrust] = useState(false);
  const [savingThumbPos, setSavingThumbPos] = useState(false);
  const [savingSliders, setSavingSliders] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Keep synced with external setting updates (e.g., from Store Profile tab) when not actively editing
  useEffect(() => {
    if (!isDirtyBar) {
      setBarEnabled(settings.announcementBarEnabled !== false);
      setBarText(settings.announcementBarText ?? '');
      setBarBgColor(
        settings.announcementBarBgColor && HEX_COLOR_RE.test(settings.announcementBarBgColor.trim())
          ? settings.announcementBarBgColor.trim()
          : ''
      );
    }
  }, [
    settings.announcementBarEnabled,
    settings.announcementBarText,
    settings.announcementBarBgColor,
    isDirtyBar,
  ]);

  useEffect(() => {
    setTrustStripEnabled(settings.showTrustBadgesStrip !== false);
  }, [settings.showTrustBadgesStrip]);

  useEffect(() => {
    setThumbnailPosition(settings.productThumbnailPosition === 'left' ? 'left' : 'bottom');
  }, [settings.productThumbnailPosition]);

  useEffect(() => {
    if (!isDirtySliders) {
      setSliderSettings(settings.homeSliderSections || {});
    }
  }, [settings.homeSliderSections, isDirtySliders]);

  const showTimedFeedback = (type: 'success' | 'error', message: string) => {
    setFeedback({ type, message });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.message === message ? null : prev));
    }, 3200);
  };

  const effectivePreviewBg = HEX_COLOR_RE.test(barBgColor.trim())
    ? barBgColor.trim()
    : defaultBarBg;
  const previewIsLightBg = isLightHexColor(effectivePreviewBg);

  const handleToggleBarEnabled = async () => {
    const nextEnabled = !barEnabled;
    setBarEnabled(nextEnabled);
    setSavingBar(true);
    try {
      await onSavePatch({ announcementBarEnabled: nextEnabled });
      showTimedFeedback(
        'success',
        nextEnabled ? 'টপ অফার বার চালু করা হয়েছে।' : 'টপ অফার বার বন্ধ করা হয়েছে।'
      );
    } catch {
      setBarEnabled(!nextEnabled);
      showTimedFeedback('error', 'সেটিংস সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setSavingBar(false);
    }
  };

  const handleSaveBarDetails = async () => {
    const trimmedBg = barBgColor.trim();
    if (trimmedBg && !HEX_COLOR_RE.test(trimmedBg)) {
      showTimedFeedback('error', 'সঠিক হেক্স কালার কোড দিন (যেমন: #0E6B5C)।');
      return;
    }

    setSavingBar(true);
    try {
      await onSavePatch({
        announcementBarEnabled: barEnabled,
        announcementBarText: barText,
        announcementBarBgColor: trimmedBg,
      });
      setIsDirtyBar(false);
      showTimedFeedback('success', 'টপ অফার বারের তথ্য ও রঙ সংরক্ষণ করা হয়েছে।');
    } catch {
      showTimedFeedback('error', 'সংরক্ষণ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setSavingBar(false);
    }
  };

  const handleResetBgColor = async () => {
    setBarBgColor('');
    setIsDirtyBar(false);
    setSavingBar(true);
    try {
      await onSavePatch({ announcementBarBgColor: '' });
      showTimedFeedback('success', 'টপ অফার বারের ডিফল্ট রঙ ফিরিয়ে আনা হয়েছে।');
    } catch {
      showTimedFeedback('error', 'রঙ রিসেট করতে সমস্যা হয়েছে।');
    } finally {
      setSavingBar(false);
    }
  };

  const handleToggleTrustStrip = async () => {
    const nextEnabled = !trustStripEnabled;
    setTrustStripEnabled(nextEnabled);
    setSavingTrust(true);
    try {
      await onSavePatch({ showTrustBadgesStrip: nextEnabled });
      showTimedFeedback(
        'success',
        nextEnabled ? 'ট্রাস্ট ব্যাজ স্ট্রিপ চালু করা হয়েছে।' : 'ট্রাস্ট ব্যাজ স্ট্রিপ বন্ধ করা হয়েছে।'
      );
    } catch {
      setTrustStripEnabled(!nextEnabled);
      showTimedFeedback('error', 'সেটিংস সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setSavingTrust(false);
    }
  };

  const handleChangeThumbnailPosition = async (nextPos: 'bottom' | 'left') => {
    if (nextPos === thumbnailPosition) return;
    const prevPos = thumbnailPosition;
    setThumbnailPosition(nextPos);
    setSavingThumbPos(true);
    try {
      await onSavePatch({ productThumbnailPosition: nextPos });
      showTimedFeedback(
        'success',
        nextPos === 'left'
          ? 'প্রোডাক্ট থাম্বনেইলের অবস্থান "বাম পাশে" সেট করা হয়েছে।'
          : 'প্রোডাক্ট থাম্বনেইলের অবস্থান "নিচে" সেট করা হয়েছে।'
      );
    } catch {
      setThumbnailPosition(prevPos);
      showTimedFeedback('error', 'থাম্বনেইলের অবস্থান সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setSavingThumbPos(false);
    }
  };

  const persistSliderSettings = async (
    next: HomeSliderSectionsSettings,
    successMessage: string
  ) => {
    const prev = sliderSettings;
    setSliderSettings(next);
    setSavingSliders(true);
    try {
      await onSavePatch({ homeSliderSections: next });
      setIsDirtySliders(false);
      showTimedFeedback('success', successMessage);
    } catch {
      setSliderSettings(prev);
      showTimedFeedback('error', 'স্লাইডার সেটিংস সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setSavingSliders(false);
    }
  };

  const handleToggleSliderSection = (sectionKey: 'section1' | 'section2') => {
    const curSection = sliderSettings[sectionKey] || {};
    const nextEnabled = curSection.enabled === false;
    const next: HomeSliderSectionsSettings = {
      ...sliderSettings,
      [sectionKey]: {
        ...curSection,
        enabled: nextEnabled,
      },
    };
    persistSliderSettings(
      next,
      sectionKey === 'section1'
        ? nextEnabled
          ? 'হোমপেজ স্লাইডার সেকশন ১ চালু করা হয়েছে।'
          : 'হোমপেজ স্লাইডার সেকশন ১ বন্ধ করা হয়েছে।'
        : nextEnabled
          ? 'হোমপেজ স্লাইডার সেকশন ২ চালু করা হয়েছে।'
          : 'হোমপেজ স্লাইডার সেকশন ২ বন্ধ করা হয়েছে।'
    );
  };

  const handleToggleSliderTab = (sectionKey: 'section1' | 'section2', tabId: string) => {
    const curSection = sliderSettings[sectionKey] || {};
    const hidden = new Set(curSection.hiddenTabs || []);
    if (hidden.has(tabId)) {
      hidden.delete(tabId);
    } else {
      hidden.add(tabId);
    }
    const next: HomeSliderSectionsSettings = {
      ...sliderSettings,
      [sectionKey]: {
        ...curSection,
        hiddenTabs: Array.from(hidden),
      },
    };
    persistSliderSettings(next, 'স্লাইডার ট্যাব দৃশ্যমানতা আপডেট করা হয়েছে।');
  };

  const handleTabLabelChange = (
    sectionKey: 'section1' | 'section2',
    tabId: string,
    value: string
  ) => {
    setSliderSettings((prev) => ({
      ...prev,
      [sectionKey]: {
        ...(prev[sectionKey] || {}),
        tabLabels: {
          ...(prev[sectionKey]?.tabLabels || {}),
          [tabId]: value,
        },
      },
    }));
    setIsDirtySliders(true);
  };

  const handleToggleHomeRecentlyViewed = () => {
    const nextEnabled = sliderSettings.showRecentlyViewedOnHome === false;
    const next: HomeSliderSectionsSettings = {
      ...sliderSettings,
      showRecentlyViewedOnHome: nextEnabled,
    };
    persistSliderSettings(
      next,
      nextEnabled
        ? 'হোমপেজে "সম্প্রতি দেখা পণ্য" চালু করা হয়েছে।'
        : 'হোমপেজে "সম্প্রতি দেখা পণ্য" বন্ধ করা হয়েছে।'
    );
  };

  return (
    <div
      data-testid="admin-homepage-bars-control"
      className="space-y-3"
    >
      {feedback && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* PART B — Top Offer / Announcement Bar Control */}
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F766E] flex items-center justify-center shrink-0">
                <Megaphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 leading-tight">
                  {t('টপ অফার বার', 'Top Offer Bar')}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  {t(
                    'স্টোরের একেবারে উপরের অফার/ঘোষণা বারটি চালু-বন্ধ করুন এবং ব্যাকগ্রাউন্ড রঙ ও লেখা পরিবর্তন করুন।',
                    'Toggle the storefront top announcement bar and customize its background color and copy.'
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                  barEnabled
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                }`}
              >
                {barEnabled ? 'চালু' : 'বন্ধ'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={barEnabled}
                aria-label="টপ অফার বার চালু বা বন্ধ করুন"
                data-testid="design-top-offer-bar-toggle"
                disabled={savingBar}
                onClick={handleToggleBarEnabled}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-60 ${
                  barEnabled ? 'bg-[#0F766E]' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                    barEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Text & Background Colour Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 pt-1 border-t border-slate-100">
            <div className="sm:col-span-7 space-y-1.5">
              <label
                htmlFor="design-top-bar-text"
                className="block text-xs font-semibold text-slate-700"
              >
                বার টেক্সট
              </label>
              <input
                id="design-top-bar-text"
                type="text"
                data-testid="design-top-offer-bar-text"
                value={barText}
                onChange={(e) => {
                  setBarText(e.target.value);
                  setIsDirtyBar(true);
                }}
                placeholder="যেমন: সারা বাংলাদেশে দ্রুত ক্যাশ অন ডেলিভারি | হটলাইন: +880 1887-713212"
                className="w-full h-10 px-3 rounded-xl border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
              />
              <p className="text-[11px] text-slate-500">
                খালি রাখলে এবং বার চালু থাকলে ডিসকাউন্ট অফার অটো দেখাবে।
              </p>
            </div>

            <div className="sm:col-span-5 space-y-1.5">
              <label
                htmlFor="design-top-bar-color"
                className="flex items-center gap-1.5 text-xs font-semibold text-slate-700"
              >
                <Palette className="w-3.5 h-3.5 text-slate-500" />
                <span>ব্যাকগ্রাউন্ড রঙ</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="design-top-bar-color"
                  type="color"
                  data-testid="design-top-offer-bar-color-picker"
                  aria-label="টপ অফার বারের ব্যাকগ্রাউন্ড রঙ বাছুন"
                  value={effectivePreviewBg}
                  onChange={(e) => {
                    setBarBgColor(e.target.value.toUpperCase());
                    setIsDirtyBar(true);
                  }}
                  className="w-10 h-10 p-1 rounded-xl border border-slate-200 bg-white cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  data-testid="design-top-offer-bar-color-hex"
                  value={barBgColor || effectivePreviewBg}
                  onChange={(e) => {
                    setBarBgColor(e.target.value);
                    setIsDirtyBar(true);
                  }}
                  placeholder={defaultBarBg}
                  maxLength={7}
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-slate-200 text-xs font-mono font-semibold text-slate-800 uppercase focus:outline-none focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15"
                />
                {barBgColor && (
                  <button
                    type="button"
                    onClick={handleResetBgColor}
                    disabled={savingBar}
                    title="ডিফল্ট রঙে ফিরুন"
                    aria-label="ডিফল্ট রঙে ফিরুন"
                    className="h-10 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-semibold flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live Mini Preview + Save Button */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="flex-1 min-w-0">
              {barEnabled ? (
                <div
                  className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold truncate text-center transition-colors ${
                    previewIsLightBg ? 'text-[#1B1B1B]' : 'text-white'
                  }`}
                  style={{ backgroundColor: effectivePreviewBg }}
                >
                  {barText.trim() || 'অটো ডিসকাউন্ট অফার বার — এখনই দেখুন'}
                </div>
              ) : (
                <div className="rounded-lg px-3 py-1.5 text-[11px] font-medium text-slate-500 bg-slate-50 border border-dashed border-slate-200 text-center">
                  বারটি বর্তমানে বন্ধ — স্টোরের উপরে কোনো বার দেখাবে না
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="design-top-offer-bar-save"
              disabled={savingBar || !isDirtyBar}
              onClick={handleSaveBarDetails}
              className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              {savingBar ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>সংরক্ষণ করুন</span>
            </button>
          </div>
        </div>

        {/* PART C — Trust Badges Strip ON/OFF Toggle */}
        <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F766E] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-slate-900 leading-tight">
                    ট্রাস্ট ব্যাজ স্ট্রিপ
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                    হিরো ব্যানারের নিচের ৪টি ভরসার ব্যাজ দেখানো বা লুকানো নিয়ন্ত্রণ করুন।
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={trustStripEnabled}
                aria-label="ট্রাস্ট ব্যাজ স্ট্রিপ চালু বা বন্ধ করুন"
                data-testid="design-trust-badges-toggle"
                disabled={savingTrust}
                onClick={handleToggleTrustStrip}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-60 ${
                  trustStripEnabled ? 'bg-[#0F766E]' : 'bg-slate-200'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                    trustStripEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-1.5 text-[11px] text-slate-600">
              <p className="font-semibold text-slate-700">অন্তর্ভুক্ত ব্যাজসমূহ:</p>
              <ul className="grid grid-cols-1 gap-1 text-slate-500">
                <li>• সারা দেশে ক্যাশ অন ডেলিভারি</li>
                <li>• ১০০% অরিজিনাল পণ্যের নিশ্চয়তা</li>
                <li>• দ্রুত ডেলিভারি (২৪–৭২ ঘণ্টা)</li>
                <li>• সহজ রিটার্ন ও এক্সচেঞ্জ সুবিধা</li>
              </ul>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            <span className="text-xs font-medium text-slate-500">বর্তমান অবস্থা</span>
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                trustStripEnabled
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border border-slate-200'
              }`}
            >
              {trustStripEnabled ? 'হোমপেজে চালু আছে' : 'হোমপেজে বন্ধ আছে'}
            </span>
          </div>
        </div>
      </div>

      {/* PART A — Product Page Thumbnail Position Setting */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F766E] flex items-center justify-center shrink-0">
            <LayoutGrid className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-slate-900 leading-tight">
              থাম্বনেইলের অবস্থান
            </h4>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              প্রোডাক্ট পেজে (ডেস্কটপে) ছবির থাম্বনেইল মূল ছবির নিচে নাকি বাম পাশে দেখাবে তা নির্বাচন করুন। মোবাইলে থাম্বনেইল সর্বদা নিচে অনুভূমিক সারিতে দেখাবে।
            </p>
          </div>
        </div>

        <div
          role="radiogroup"
          aria-label="থাম্বনেইলের অবস্থান"
          className="inline-flex items-center gap-2 shrink-0"
        >
          <button
            type="button"
            role="radio"
            aria-checked={thumbnailPosition === 'bottom'}
            data-testid="design-thumbnail-position-bottom"
            disabled={savingThumbPos}
            onClick={() => handleChangeThumbnailPosition('bottom')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 disabled:opacity-60 ${
              thumbnailPosition === 'bottom'
                ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E] hover:text-[#0F766E]'
            }`}
          >
            <span className="inline-flex flex-col gap-0.5 w-4 h-4 justify-center items-center">
              <span
                className={`w-3.5 h-2 rounded-[2px] ${
                  thumbnailPosition === 'bottom' ? 'bg-white' : 'bg-slate-400'
                }`}
              />
              <span className="flex gap-0.5">
                <span
                  className={`w-1 h-1 rounded-[1px] ${
                    thumbnailPosition === 'bottom' ? 'bg-white/80' : 'bg-slate-300'
                  }`}
                />
                <span
                  className={`w-1 h-1 rounded-[1px] ${
                    thumbnailPosition === 'bottom' ? 'bg-white/80' : 'bg-slate-300'
                  }`}
                />
                <span
                  className={`w-1 h-1 rounded-[1px] ${
                    thumbnailPosition === 'bottom' ? 'bg-white/80' : 'bg-slate-300'
                  }`}
                />
              </span>
            </span>
            <span>নিচে</span>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={thumbnailPosition === 'left'}
            data-testid="design-thumbnail-position-left"
            disabled={savingThumbPos}
            onClick={() => handleChangeThumbnailPosition('left')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center gap-2 disabled:opacity-60 ${
              thumbnailPosition === 'left'
                ? 'bg-[#0F766E] text-white border-[#0F766E] shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F766E] hover:text-[#0F766E]'
            }`}
          >
            <span className="inline-flex gap-0.5 w-4 h-4 justify-center items-center">
              <span className="flex flex-col gap-0.5">
                <span
                  className={`w-1 h-1 rounded-[1px] ${
                    thumbnailPosition === 'left' ? 'bg-white/80' : 'bg-slate-300'
                  }`}
                />
                <span
                  className={`w-1 h-1 rounded-[1px] ${
                    thumbnailPosition === 'left' ? 'bg-white/80' : 'bg-slate-300'
                  }`}
                />
                <span
                  className={`w-1 h-1 rounded-[1px] ${
                    thumbnailPosition === 'left' ? 'bg-white/80' : 'bg-slate-300'
                  }`}
                />
              </span>
              <span
                className={`w-2.5 h-3.5 rounded-[2px] ${
                  thumbnailPosition === 'left' ? 'bg-white' : 'bg-slate-400'
                }`}
              />
            </span>
            <span>বাম পাশে</span>
          </button>
        </div>
      </div>

      {/* PART 1 & 2 — Homepage Tabbed Product Sliders & Recently Viewed Control */}
      <div
        data-testid="design-home-sliders-control"
        className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#ECF5F3] text-[#0F766E] flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h4 className="text-sm font-bold text-slate-900 leading-tight">
                হোমপেজ প্রোডাক্ট স্লাইডার সেকশন
              </h4>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                হোমপেজের ট্যাবযুক্ত প্রোডাক্ট স্লাইডার সেকশন চালু/বন্ধ করুন, প্রতিটি ট্যাব নিয়ন্ত্রণ করুন এবং ট্যাবের নাম পরিবর্তন করুন। যে ট্যাবে কোনো পণ্য নেই সেটি অটো লুকিয়ে থাকবে।
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="design-home-sliders-save"
            disabled={savingSliders || !isDirtySliders}
            onClick={() =>
              persistSliderSettings(sliderSettings, 'হোমপেজ স্লাইডার ট্যাবের নাম সংরক্ষণ করা হয়েছে।')
            }
            className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed shrink-0"
          >
            {savingSliders ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Save className="w-3.5 h-3.5" />
            )}
            <span>ট্যাবের নাম সেভ করুন</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {[
            {
              key: 'section1' as const,
              title: t('সেকশন ১ — জনপ্রিয় · ট্রেন্ডিং · ফ্যাশন', 'Section 1 — Popular · Trending · Fashion'),
              tabs: SECTION_1_TABS,
            },
            {
              key: 'section2' as const,
              title: t('সেকশন ২ — বেস্ট সেলস · হট ডিল', 'Section 2 — Best Sales · Hot Deals'),
              tabs: SECTION_2_TABS,
            },
          ].map((sec) => {
            const cfg = sliderSettings[sec.key] || {};
            const isOn = cfg.enabled !== false;
            const hiddenSet = new Set(cfg.hiddenTabs || []);

            return (
              <div
                key={sec.key}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h5 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {sec.title}
                    </h5>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        isOn
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {isOn ? 'চালু' : 'বন্ধ'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isOn}
                      aria-label={`${sec.title} চালু বা বন্ধ করুন`}
                      data-testid={`design-home-slider-toggle-${sec.key}`}
                      disabled={savingSliders}
                      onClick={() => handleToggleSliderSection(sec.key)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-60 ${
                        isOn ? 'bg-[#0F766E]' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                          isOn ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className={`space-y-2 pt-2 border-t border-slate-200/80 ${isOn ? '' : 'opacity-55'}`}>
                  {sec.tabs.map((tab) => {
                    const isTabVisible = !hiddenSet.has(tab.id);
                    const labelVal = cfg.tabLabels?.[tab.id] ?? '';
                    return (
                      <div
                        key={tab.id}
                        className="flex items-center gap-2.5 bg-white rounded-lg border border-slate-200/90 px-2.5 py-2"
                      >
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isTabVisible}
                          aria-label={`${tab.defaultLabel} ট্যাব চালু বা বন্ধ করুন`}
                          data-testid={`design-home-slider-tab-toggle-${tab.id}`}
                          disabled={savingSliders || !isOn}
                          onClick={() => handleToggleSliderTab(sec.key, tab.id)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                            isTabVisible ? 'bg-[#0F766E]' : 'bg-slate-200'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition ${
                              isTabVisible ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        <input
                          type="text"
                          value={labelVal}
                          disabled={!isOn}
                          onChange={(e) => handleTabLabelChange(sec.key, tab.id, e.target.value)}
                          placeholder={tab.defaultLabel}
                          aria-label={`${tab.defaultLabel} ট্যাবের নাম`}
                          className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#0F766E] disabled:bg-slate-50"
                        />

                        <span className="text-[11px] font-medium text-slate-400 shrink-0 hidden sm:inline">
                          {tab.defaultLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Homepage Recently Viewed Discovery Strip Toggle */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-slate-800">
                {t('হোমপেজে “সম্প্রতি দেখা পণ্য”', '“Recently Viewed” on Homepage')}
              </p>
              <p className="text-[11px] text-slate-500">
                {t(
                  'ভিজিটর আগে কোনো পণ্য দেখলে হোমপেজে আলাদা স্লাইডার হিসেবে দেখাবে।',
                  'Shows a separate slider on the homepage when a visitor has viewed products.'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={sliderSettings.showRecentlyViewedOnHome !== false}
            aria-label="হোমপেজে সম্প্রতি দেখা পণ্য চালু বা বন্ধ করুন"
            data-testid="design-home-recently-viewed-toggle"
            disabled={savingSliders}
            onClick={handleToggleHomeRecentlyViewed}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-60 ${
              sliderSettings.showRecentlyViewedOnHome !== false ? 'bg-[#0F766E]' : 'bg-slate-200'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                sliderSettings.showRecentlyViewedOnHome !== false
                  ? 'translate-x-5'
                  : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </div>
    </div>
  );
};
