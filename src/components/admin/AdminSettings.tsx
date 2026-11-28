import React, { useState, useEffect, useRef, Suspense } from 'react';
import {
  Settings,
  Store,
  CheckCircle,
  Sparkles,
  Image as ImageIcon,
  Tag,
  AlertCircle,
  Globe,
  ScrollText,
} from 'lucide-react';
import { saveSettingsToDB, saveHeroBannersToDB } from '../../lib/firebase';
import { AdminSectionSkeleton } from './AdminSectionSkeleton';
import { AdminStoreProfile } from './AdminStoreProfile';
import { AdminHomepageBarsControl } from './AdminHomepageBarsControl';
import {
  sanitizeAuthorizedStoreIdentity,
} from '../../utils/storeProfileEngine';
import { useLanguage } from '../../context/LanguageContext';
import {
  type SettingsSubTab,
  normalizeSettingsSubTab,
  resolveAllowedSettingsSubTab,
  resolveSettingsAreaPermissions,
} from '../../utils/settingsRelocation';

export type { SettingsSubTab };

// Lazy-loaded Settings Sub-Sections
const AdminHeroSlidesManager = React.lazy(() =>
  import('./AdminHeroSlidesManager').then((m) => ({ default: m.AdminHeroSlidesManager }))
);
const AdminNavItemsManager = React.lazy(() =>
  import('./AdminNavItemsManager').then((m) => ({ default: m.AdminNavItemsManager }))
);
const AdminPromoGridManager = React.lazy(() =>
  import('./AdminPromoGridManager').then((m) => ({ default: m.AdminPromoGridManager }))
);
const AdminMidPromoBanner = React.lazy(() =>
  import('./AdminMidPromoBanner').then((m) => ({ default: m.AdminMidPromoBanner }))
);
const AdminSEOSettings = React.lazy(() =>
  import('./AdminSEOSettings').then((m) => ({ default: m.AdminSEOSettings }))
);
const AdminPoliciesSettings = React.lazy(() =>
  import('./AdminPoliciesSettings').then((m) => ({ default: m.AdminPoliciesSettings }))
);
import {
  SiteSettings,
  UserRole,
  StaffUser,
  HeroBannerSlide,
  DEFAULT_HERO_BANNERS,
  PromoGridSettings,
  CategoryItem,
  Product,
  Coupon,
  NavItem,
} from '../../types';
import { DEFAULT_PROMO_GRID_SETTINGS } from '../../data/defaultPromoBanners';
import { toBanglaNumber } from '../../utils/heroAndNavHelpers';

interface AdminSettingsProps {
  settings: SiteSettings;
  onUpdateSettings: (newSettings: Partial<SiteSettings>) => Promise<void> | void;
  categories?: CategoryItem[];
  products?: Product[];
  coupons?: Coupon[];
  currentUserRole?: UserRole;
  currentRole?: UserRole;
  currentStaff?: StaffUser | null;
  effectivePermissions?: string[];
  onRecordAuditLog?: (
    action: string,
    module: string,
    targetId: string,
    details: string,
    meta?: {
      fromStatus?: string;
      toStatus?: string;
      staffEmail?: string;
      before?: Record<string, any> | string | number | boolean | null;
      after?: Record<string, any> | string | number | boolean | null;
      entityType?: string;
      entityId?: string;
      entityLabel?: string;
    }
  ) => void;
  initialSubTab?: SettingsSubTab | 'footer';
  onSubTabChange?: (subTab: SettingsSubTab) => void;
}

export const AdminSettings: React.FC<AdminSettingsProps> = ({
  settings,
  onUpdateSettings,
  categories = [],
  products = [],
  coupons = [],
  currentUserRole,
  currentRole,
  currentStaff,
  effectivePermissions,
  onRecordAuditLog,
  initialSubTab,
  onSubTabChange,
}) => {
  const { language, t } = useLanguage();
  const isBn = language === 'bn';

  const resolvedRole: UserRole = currentRole || currentUserRole || 'super_admin';
  const resolvedPermissions = effectivePermissions ?? currentStaff?.permissions;
  const areaPerms = resolveSettingsAreaPermissions(resolvedRole, resolvedPermissions);

  const [activeTab, setActiveTab] = useState<SettingsSubTab>(() => {
    const requested = normalizeSettingsSubTab(initialSubTab);
    return resolveAllowedSettingsSubTab(requested, areaPerms) || 'hero';
  });

  useEffect(() => {
    if (initialSubTab) {
      const requested = normalizeSettingsSubTab(initialSubTab);
      const allowed = resolveAllowedSettingsSubTab(requested, areaPerms);
      if (allowed) {
        setActiveTab(allowed);
      }
    }
  }, [initialSubTab, areaPerms.canViewCoreSettings, areaPerms.canViewSeo, areaPerms.canViewPolicies]);

  useEffect(() => {
    const allowed = resolveAllowedSettingsSubTab(activeTab, areaPerms);
    if (allowed && allowed !== activeTab) {
      setActiveTab(allowed);
    }
  }, [activeTab, areaPerms.canViewCoreSettings, areaPerms.canViewSeo, areaPerms.canViewPolicies]);

  const handleSelectSubTab = (nextSubTab: SettingsSubTab) => {
    setActiveTab(nextSubTab);
    onSubTabChange?.(nextSubTab);
  };

  const [isSaving, setIsSaving] = useState(false);
  const [headerBarToggles, setHeaderBarToggles] = useState({
    announcementBarEnabled: settings.announcementBarEnabled !== false,
    showHeaderTrustStrip: settings.showHeaderTrustStrip !== false,
    showHeaderOpenStatusPill: settings.showHeaderOpenStatusPill !== false,
  });
  const [savingHeaderBarKey, setSavingHeaderBarKey] = useState<
    'announcementBarEnabled' | 'showHeaderTrustStrip' | 'showHeaderOpenStatusPill' | null
  >(null);

  useEffect(() => {
    setHeaderBarToggles({
      announcementBarEnabled: settings.announcementBarEnabled !== false,
      showHeaderTrustStrip: settings.showHeaderTrustStrip !== false,
      showHeaderOpenStatusPill: settings.showHeaderOpenStatusPill !== false,
    });
  }, [
    settings.announcementBarEnabled,
    settings.showHeaderTrustStrip,
    settings.showHeaderOpenStatusPill,
  ]);

  // Promo Grid (kept synced with Firestore so SEO form submit never overwrites with stale state)
  const [promoGridSettings, setPromoGridSettings] = useState<PromoGridSettings>(
    settings.promoGrid || DEFAULT_PROMO_GRID_SETTINGS
  );

  useEffect(() => {
    if (settings.promoGrid) {
      setPromoGridSettings(settings.promoGrid);
    }
  }, [settings.promoGrid]);

  // Always ensure we start at the top of Store Settings view
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.scrollTop = 0;
  }, [activeTab]);

  // Form State (sanitized with §3 authorized KenaX BD values)
  const sanitizedIncoming = sanitizeAuthorizedStoreIdentity(settings);
  const [storeProfileDraft, setStoreProfileDraft] = useState<SiteSettings>(sanitizedIncoming);
  const [storeProfileBaseline, setStoreProfileBaseline] = useState<SiteSettings>(sanitizedIncoming);
  const [storeProfileToast, setStoreProfileToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lastSavedProfileTime, setLastSavedProfileTime] = useState<string | null>(null);

  useEffect(() => {
    const clean = sanitizeAuthorizedStoreIdentity(settings);
    setStoreProfileBaseline(clean);
    setStoreProfileDraft((prev) => ({
      ...clean,
      ...prev,
      // Keep synchronized with external updates when not dirty
      phone: clean.phone,
      email: clean.email,
      address: clean.address,
      whatsappNumber: clean.whatsappNumber,
    }));
  }, [settings.id]);

  // Hero Banners & Badges
  const [heroBanners, setHeroBanners] = useState<HeroBannerSlide[]>(
    settings.heroBanners && settings.heroBanners.length > 0 ? settings.heroBanners : DEFAULT_HERO_BANNERS
  );
  const isHeroBannersDirtyRef = useRef(false);
  const isSavingHeroDirectlyRef = useRef(false);
  const lastSavedHeroBannersRef = useRef<string>('');

  useEffect(() => {
    if (isHeroBannersDirtyRef.current || isSavingHeroDirectlyRef.current) {
      return;
    }
    if (settings.heroBanners && Array.isArray(settings.heroBanners) && settings.heroBanners.length > 0) {
      const incomingStr = JSON.stringify(settings.heroBanners);
      if (lastSavedHeroBannersRef.current && incomingStr === lastSavedHeroBannersRef.current) {
        return;
      }
      setHeroBanners(settings.heroBanners);
    }
  }, [settings.heroBanners]);

  const showProfileFeedback = (type: 'success' | 'error', message: string) => {
    setStoreProfileToast({ type, message });
    setTimeout(() => {
      setStoreProfileToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const handleSaveStoreProfile = async (nextSettings: SiteSettings) => {
    setIsSaving(true);
    try {
      const merged: SiteSettings = {
        ...settings,
        ...nextSettings,
      };
      setStoreProfileDraft(merged);
      setStoreProfileBaseline(merged);

      await saveSettingsToDB(merged);
      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(merged)).catch(() => {});
      }

      const nowStr = new Date().toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastSavedProfileTime(nowStr);
      showProfileFeedback('success', 'স্টোর প্রোফাইল সফলভাবে সেভ হয়েছে!');

      if (onRecordAuditLog) {
        onRecordAuditLog(
          'STORE_PROFILE_UPDATED',
          'Store Profile',
          'site-settings-main',
          `স্টোর প্রোফাইল আপডেট করা হয়েছে (${merged.siteNameBn || merged.siteName})`,
          {
            entityType: 'store_profile',
            entityId: 'site-settings-main',
            entityLabel: merged.siteName,
          }
        );
      }
    } catch (err) {
      console.error('Failed to save store profile:', err);
      showProfileFeedback('error', 'স্টোর প্রোফাইল সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setIsSaving(false);
    }
  };

  // Instant direct save for Hero Slides to ensure permanent Firestore persistence
  const handleSaveHeroBannersInstant = async (
    customBanners?: HeroBannerSlide[],
    extraSettings?: {
      heroTransition?: 'fade' | 'slide' | 'zoom';
      heroRotationSeconds?: number;
    }
  ) => {
    const bannersToSave = customBanners || heroBanners;
    isSavingHeroDirectlyRef.current = true;

    const savedStr = JSON.stringify(bannersToSave);
    lastSavedHeroBannersRef.current = savedStr;
    setHeroBanners(bannersToSave);

    try {
      // 1. Direct targeted write to Firestore, server endpoint & local storage
      await saveHeroBannersToDB(bannersToSave);

      const patch: Partial<SiteSettings> = {
        heroBanners: bannersToSave,
        ...(extraSettings?.heroTransition ? { heroTransition: extraSettings.heroTransition } : {}),
        ...(extraSettings?.heroRotationSeconds
          ? { heroRotationSeconds: extraSettings.heroRotationSeconds }
          : {}),
      };

      // 2. Also inform parent state & full settings document
      await saveSettingsToDB({ ...settings, ...patch });
      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(patch)).catch(() => {});
      }

      isHeroBannersDirtyRef.current = false;
    } catch (err) {
      console.error('Failed to instantly save hero slides to Firestore:', err);
      throw err;
    } finally {
      // Keep save lock active for 3 seconds to absorb stale Firestore onSnapshot callbacks
      setTimeout(() => {
        isSavingHeroDirectlyRef.current = false;
      }, 3000);
    }
  };

  const handleSaveNavItemsInstant = async (
    updatedNavItems: NavItem[],
    updatedHeaderStyle?: 'classic' | 'fimon'
  ) => {
    const patch: Partial<SiteSettings> = {
      navigationItems: updatedNavItems,
      ...(updatedHeaderStyle ? { headerStyle: updatedHeaderStyle } : {}),
    };
    const updated = { ...settings, ...patch };
    await saveSettingsToDB(updated);
    if (onUpdateSettings) {
      await Promise.resolve(onUpdateSettings(patch));
    }
  };

  const handleSaveHomepageBarsPatch = async (patch: Partial<SiteSettings>) => {
    const updated: SiteSettings = { ...settings, ...patch };
    await saveSettingsToDB(updated);
    if (onUpdateSettings) {
      await Promise.resolve(onUpdateSettings(patch));
    }
    setStoreProfileBaseline((prev) => ({ ...prev, ...patch }));
    setStoreProfileDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleToggleHeaderBar = async (
    key: 'announcementBarEnabled' | 'showHeaderTrustStrip' | 'showHeaderOpenStatusPill'
  ) => {
    const prevValue = headerBarToggles[key];
    const nextValue = !prevValue;
    setHeaderBarToggles((prev) => ({ ...prev, [key]: nextValue }));
    setSavingHeaderBarKey(key);
    try {
      await handleSaveHomepageBarsPatch({ [key]: nextValue });
    } catch {
      setHeaderBarToggles((prev) => ({ ...prev, [key]: prevValue }));
      showProfileFeedback('error', 'সেটিংস সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।');
    } finally {
      setSavingHeaderBarKey(null);
    }
  };

  return (
    <div id="admin-store-settings" className="space-y-6">
      {/* টপ হেডার: সেটিংস */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#0F766E]" />
            <span>{t('সেটিংস', 'Settings')}</span>
          </h2>
        </div>
      </div>

      {storeProfileToast && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2 animate-in fade-in shadow-2xs ${
            storeProfileToast.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-800 border-red-200'
          }`}
        >
          {storeProfileToast.type === 'success' ? (
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span>{storeProfileToast.message}</span>
        </div>
      )}

      {/* Settings Areas in exact order:
          1. হিরো স্লাইড, 2. প্রোমো গ্রিড, 3. মিড প্রোমো ব্যানার, 4. হেডার মেনু ও প্রাধান্য,
          5. স্টোর প্রোফাইল, 6. SEO ও মেটা ট্যাগ, 7. স্টোর পলিসি */}
      <div
        data-testid="settings-store-design-group"
        className="rounded-2xl bg-[#FFF9EC] dark:bg-slate-900/90 border border-[#F2A007]/35 dark:border-amber-500/30 p-3.5 sm:p-4 space-y-3 shadow-2xs"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-[#0F766E]" />
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white tracking-tight">
              {t('স্টোর ডিজাইন', 'Store Design')}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {areaPerms.canViewCoreSettings && (
            <>
              <button
                type="button"
                data-testid="settings-subtab-hero"
                onClick={() => handleSelectSubTab('hero')}
                className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'hero'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                <ImageIcon className="w-4 h-4 shrink-0" />
                <span>
                  {isBn
                    ? `হিরো স্লাইড (${toBanglaNumber(heroBanners.length)})`
                    : `Hero Slides (${heroBanners.length})`}
                </span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-promo-grid"
                onClick={() => handleSelectSubTab('promo_grid')}
                className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'promo_grid'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>
                  {isBn
                    ? `প্রোমো গ্রিড (${toBanglaNumber((promoGridSettings.banners || []).length)})`
                    : `Promo Grid (${(promoGridSettings.banners || []).length})`}
                </span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-mid-promo"
                onClick={() => handleSelectSubTab('promo')}
                className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'promo'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                <Tag className="w-4 h-4 shrink-0" />
                <span>{t('মিড প্রোমো ব্যানার', 'Mid Promo Banner')}</span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-nav"
                onClick={() => handleSelectSubTab('nav_items')}
                className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'nav_items'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                <Tag className="w-4 h-4 shrink-0" />
                <span>{t('হেডার মেনু ও প্রাধান্য', 'Header Navigation')}</span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-profile"
                onClick={() => handleSelectSubTab('profile')}
                className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'profile'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300'
                }`}
              >
                <Store className="w-4 h-4 shrink-0" />
                <span>{t('স্টোর প্রোফাইল', 'Store Profile')}</span>
              </button>
            </>
          )}

          {areaPerms.canViewSeo && (
            <button
              type="button"
              data-testid="settings-subtab-seo"
              onClick={() => handleSelectSubTab('seo')}
              className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'seo'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>{t('SEO ও মেটা ট্যাগ', 'SEO & Meta Tags')}</span>
            </button>
          )}

          {areaPerms.canViewPolicies && (
            <button
              type="button"
              data-testid="settings-subtab-policies"
              onClick={() => handleSelectSubTab('policies')}
              className={`min-h-[40px] px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'policies'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E] dark:hover:text-teal-300'
              }`}
            >
              <ScrollText className="w-4 h-4 shrink-0" />
              <span>{t('স্টোর পলিসি', 'Store Policies')}</span>
            </button>
          )}
        </div>

        {areaPerms.canViewCoreSettings && (
          <section
            data-testid="settings-header-bars-section"
            className="pt-3 border-t border-[#F2A007]/25 dark:border-slate-700/80 space-y-2.5"
          >
            <h4 className="text-xs font-extrabold text-slate-900 dark:text-white tracking-tight">
              {t('হেডার বার', 'Header Bars')}
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {(
                [
                  {
                    key: 'announcementBarEnabled',
                    testId: 'header-bar-toggle-announcement',
                    label: t('টপ ঘোষণা বার', 'Top Announcement Bar'),
                  },
                  {
                    key: 'showHeaderTrustStrip',
                    testId: 'header-bar-toggle-trust-strip',
                    label: t('হেডার ট্রাস্ট স্ট্রিপ', 'Header Trust Strip'),
                  },
                  {
                    key: 'showHeaderOpenStatusPill',
                    testId: 'header-bar-toggle-open-status',
                    label: t('"এখন খোলা আছে" ব্যাজ', 'Open Now Badge'),
                  },
                ] as const
              ).map((item) => {
                const isOn = headerBarToggles[item.key];
                const isBusy = savingHeaderBarKey === item.key;
                return (
                  <div
                    key={item.key}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
                  >
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                      {item.label}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isOn}
                      aria-label={item.label}
                      data-testid={item.testId}
                      disabled={isBusy}
                      onClick={() => handleToggleHeaderBar(item.key)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-60 ${
                        isOn ? 'bg-[#0F766E]' : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                          isOn ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Main Settings Body */}
      <Suspense fallback={<AdminSectionSkeleton variant="settings" />}>
        {activeTab === 'hero' && areaPerms.canViewCoreSettings && (
          <div className="space-y-5">
            <AdminHomepageBarsControl
              settings={settings}
              onSavePatch={handleSaveHomepageBarsPatch}
            />

            <AdminHeroSlidesManager
              slides={heroBanners}
              heroTransition={settings.heroTransition}
              heroRotationSeconds={settings.heroRotationSeconds}
              categories={categories}
              products={products}
              onSave={handleSaveHeroBannersInstant}
            />
          </div>
        )}

        {activeTab === 'promo_grid' && areaPerms.canViewCoreSettings && (
          <AdminPromoGridManager
            promoGridSettings={settings.promoGrid}
            categories={categories}
            products={products}
            onSavePromoGrid={async (updatedPromoGrid) => {
              setPromoGridSettings(updatedPromoGrid);
              if (onUpdateSettings) {
                await Promise.resolve(onUpdateSettings({ promoGrid: updatedPromoGrid }));
              }
            }}
          />
        )}

        {activeTab === 'promo' && areaPerms.canViewCoreSettings && (
          <AdminMidPromoBanner
            bannerSettings={settings.flashSaleBanner}
            categories={categories}
            products={products}
            coupons={coupons}
            onSaveBanner={async (updatedBanner) => {
              if (onUpdateSettings) {
                await Promise.resolve(onUpdateSettings({ flashSaleBanner: updatedBanner }));
              }
            }}
          />
        )}

        {activeTab === 'nav_items' && areaPerms.canViewCoreSettings && (
          <AdminNavItemsManager
            items={settings.navigationItems}
            headerStyle={settings.headerStyle}
            categories={categories}
            products={products}
            siteName={settings.siteNameBn || settings.siteName}
            customLogoUrl={settings.customLogo}
            onSave={handleSaveNavItemsInstant}
          />
        )}

        {activeTab === 'profile' && areaPerms.canViewCoreSettings && (
          <AdminStoreProfile
            formData={storeProfileDraft}
            setFormData={setStoreProfileDraft}
            savedBaseline={storeProfileBaseline}
            onSaveProfile={handleSaveStoreProfile}
            isSaving={isSaving}
            lastSavedTimeLabel={lastSavedProfileTime}
            showFeedback={showProfileFeedback}
          />
        )}

        {activeTab === 'seo' && areaPerms.canViewSeo && (
          <AdminSEOSettings
            siteSettings={settings}
            onUpdateSettings={async (newSet) => {
              await Promise.resolve(onUpdateSettings(newSet));
              onRecordAuditLog?.(
                'SEO Settings Updated',
                'settings',
                'site-settings-seo',
                'Updated SEO meta title, description, keywords, and Open Graph cards',
                { entityType: 'setting', entityId: 'site-settings-seo' }
              );
            }}
            canEdit={areaPerms.canEditSeo}
          />
        )}

        {activeTab === 'policies' && areaPerms.canViewPolicies && (
          <AdminPoliciesSettings
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            onRecordAudit={(action, category, targetId, details) => {
              onRecordAuditLog?.(
                action,
                category,
                targetId || 'store-policies',
                details || ''
              );
            }}
            currentStaffName={currentStaff?.name || currentStaff?.email || 'অ্যাডমিন'}
          />
        )}
      </Suspense>
    </div>
  );
};

