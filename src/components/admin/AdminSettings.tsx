import React, { useState, useEffect, useRef, Suspense } from 'react';
import {
  Settings,
  Store,
  CheckCircle,
  AlertCircle,
  Globe,
  ScrollText,
  LayoutTemplate,
  Navigation,
} from 'lucide-react';
import { saveSettingsToDB, saveHeroBannersToDB } from '../../lib/firebase';
import { AdminSectionSkeleton } from './AdminSectionSkeleton';
import { AdminStoreProfile } from './AdminStoreProfile';
import { sanitizeAuthorizedStoreIdentity } from '../../utils/storeProfileEngine';
import { useLanguage } from '../../context/LanguageContext';
import {
  type SettingsSubTab,
  normalizeSettingsSubTab,
  resolveAllowedSettingsSubTab,
  resolveSettingsAreaPermissions,
} from '../../utils/settingsRelocation';

export type { SettingsSubTab };

// Lazy-loaded Settings Sub-Sections (5 Clean Parts)
const AdminHomepageSectionManager = React.lazy(() =>
  import('./AdminHomepageSectionManager').then((m) => ({
    default: m.AdminHomepageSectionManager,
  }))
);
const AdminNavItemsManager = React.lazy(() =>
  import('./AdminNavItemsManager').then((m) => ({ default: m.AdminNavItemsManager }))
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
  CategoryItem,
  Product,
  Coupon,
  NavItem,
} from '../../types';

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
  const { t } = useLanguage();

  const resolvedRole: UserRole = currentRole || currentUserRole || 'super_admin';
  const resolvedPermissions = effectivePermissions ?? currentStaff?.permissions;
  const areaPerms = resolveSettingsAreaPermissions(resolvedRole, resolvedPermissions);

  const [activeTab, setActiveTab] = useState<SettingsSubTab>(() => {
    const requested = normalizeSettingsSubTab(initialSubTab);
    return resolveAllowedSettingsSubTab(requested, areaPerms) || 'hero';
  });

  const latestSettingsRef = useRef<SiteSettings>(settings);
  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (initialSubTab) {
      const requested = normalizeSettingsSubTab(initialSubTab);
      const allowed = resolveAllowedSettingsSubTab(requested, areaPerms);
      if (allowed) {
        setActiveTab(allowed);
      }
    }
  }, [
    initialSubTab,
    areaPerms.canViewCoreSettings,
    areaPerms.canViewSeo,
    areaPerms.canViewPolicies,
  ]);

  useEffect(() => {
    const allowed = resolveAllowedSettingsSubTab(activeTab, areaPerms);
    if (allowed && allowed !== activeTab) {
      setActiveTab(allowed);
    }
  }, [activeTab, areaPerms.canViewCoreSettings, areaPerms.canViewSeo, areaPerms.canViewPolicies]);

  const handleSelectSubTab = (nextSubTab: SettingsSubTab) => {
    const normalized = normalizeSettingsSubTab(nextSubTab);
    setActiveTab(normalized);
    onSubTabChange?.(normalized);
  };

  const [isSaving, setIsSaving] = useState(false);

  // Scroll to top on part switch
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.scrollTop = 0;
  }, [activeTab]);

  // Store Profile state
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
      phone: clean.phone,
      email: clean.email,
      address: clean.address,
      whatsappNumber: clean.whatsappNumber,
    }));
  }, [settings.id]);

  // Hero Banners state
  const [heroBanners, setHeroBanners] = useState<HeroBannerSlide[]>(
    settings.heroBanners && settings.heroBanners.length > 0
      ? settings.heroBanners
      : DEFAULT_HERO_BANNERS
  );
  const isHeroBannersDirtyRef = useRef(false);
  const isSavingHeroDirectlyRef = useRef(false);
  const lastSavedHeroBannersRef = useRef<string>('');

  useEffect(() => {
    if (isHeroBannersDirtyRef.current || isSavingHeroDirectlyRef.current) {
      return;
    }
    if (
      settings.heroBanners &&
      Array.isArray(settings.heroBanners) &&
      settings.heroBanners.length > 0
    ) {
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
    }, 4000);
  };

  const handleSavePatch = async (patch: Partial<SiteSettings>) => {
    const merged: SiteSettings = {
      ...latestSettingsRef.current,
      ...patch,
    };
    latestSettingsRef.current = merged;

    if (onUpdateSettings) {
      await Promise.resolve(onUpdateSettings(patch));
    } else {
      await saveSettingsToDB(merged);
    }
    setStoreProfileBaseline((prev) => ({ ...prev, ...patch }));
    setStoreProfileDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSaveStoreProfile = async (nextSettings: SiteSettings) => {
    setIsSaving(true);
    try {
      const merged: SiteSettings = {
        ...latestSettingsRef.current,
        ...nextSettings,
      };
      latestSettingsRef.current = merged;
      setStoreProfileDraft(merged);
      setStoreProfileBaseline(merged);

      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(merged));
      } else {
        await saveSettingsToDB(merged);
      }

      const nowStr = new Date().toLocaleTimeString('bn-BD', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setLastSavedProfileTime(nowStr);
      showProfileFeedback('success', 'সংরক্ষিত ✓');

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
      showProfileFeedback('error', 'সেভ করতে সমস্যা হয়েছে');
    } finally {
      setIsSaving(false);
    }
  };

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
      await saveHeroBannersToDB(bannersToSave);

      const patch: Partial<SiteSettings> = {
        heroBanners: bannersToSave,
        ...(extraSettings?.heroTransition ? { heroTransition: extraSettings.heroTransition } : {}),
        ...(extraSettings?.heroRotationSeconds
          ? { heroRotationSeconds: extraSettings.heroRotationSeconds }
          : {}),
      };

      await handleSavePatch(patch);
      isHeroBannersDirtyRef.current = false;
    } catch (err) {
      console.error('Failed to instantly save hero slides to Firestore:', err);
      throw err;
    } finally {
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
    await handleSavePatch(patch);
  };

  return (
    <div id="admin-store-settings" className="space-y-5">
      {/* Top Heading — no subtitle */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Settings className="w-5 h-5 text-[#0F766E]" />
          <span>{t('স্টোর ডিজাইন', 'Store Design')}</span>
        </h2>
      </div>

      {storeProfileToast && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center gap-2 animate-in fade-in shadow-2xs ${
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

      {/* §1 Five Clean Parts:
          1. (ক) হোমপেজ
          2. (খ) হেডার
          3. (গ) স্টোর প্রোফাইল
          4. (ঘ) SEO ও শেয়ার
          5. (ঙ) পলিসি
          (No repeated "হেডার বার" card at the top of every part — header controls live ONLY inside হেডার) */}
      <div
        data-testid="settings-store-design-group"
        className="rounded-2xl bg-[#FFF9EC] dark:bg-slate-900/90 border border-[#F2A007]/35 dark:border-amber-500/30 p-3 sm:p-3.5 shadow-2xs"
      >
        <div className="flex flex-wrap items-center gap-2">
          {areaPerms.canViewCoreSettings && (
            <>
              <button
                type="button"
                data-testid="settings-subtab-hero"
                onClick={() => handleSelectSubTab('hero')}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'hero' || activeTab === 'promo_grid' || activeTab === 'promo'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <LayoutTemplate className="w-4 h-4 shrink-0" />
                <span>হোমপেজ</span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-nav"
                onClick={() => handleSelectSubTab('nav_items')}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'nav_items'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <Navigation className="w-4 h-4 shrink-0" />
                <span>হেডার</span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-profile"
                onClick={() => handleSelectSubTab('profile')}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'profile'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <Store className="w-4 h-4 shrink-0" />
                <span>স্টোর প্রোফাইল</span>
              </button>
            </>
          )}

          {areaPerms.canViewSeo && (
            <button
              type="button"
              data-testid="settings-subtab-seo"
              onClick={() => handleSelectSubTab('seo')}
              className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'seo'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>SEO ও শেয়ার</span>
            </button>
          )}

          {areaPerms.canViewPolicies && (
            <button
              type="button"
              data-testid="settings-subtab-policies"
              onClick={() => handleSelectSubTab('policies')}
              className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                activeTab === 'policies'
                  ? 'bg-[#0F766E] text-white shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
              }`}
            >
              <ScrollText className="w-4 h-4 shrink-0" />
              <span>পলিসি</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Settings Body */}
      <Suspense fallback={<AdminSectionSkeleton variant="settings" />}>
        {(activeTab === 'hero' || activeTab === 'promo_grid' || activeTab === 'promo') &&
          areaPerms.canViewCoreSettings && (
            <AdminHomepageSectionManager
              settings={settings}
              categories={categories}
              products={products}
              onSavePatch={handleSavePatch}
              onSaveHeroBanners={handleSaveHeroBannersInstant}
              onOpenHeaderBarEditor={() => handleSelectSubTab('nav_items')}
            />
          )}

        {activeTab === 'nav_items' && areaPerms.canViewCoreSettings && (
          <AdminNavItemsManager
            items={settings.navigationItems || []}
            headerStyle={settings.headerStyle}
            categories={categories}
            products={products}
            siteName={settings.siteNameBn || settings.siteName}
            customLogoUrl={settings.customLogo}
            settings={settings}
            onSave={async (updatedItems, extra) => {
              await handleSaveNavItemsInstant(updatedItems, extra?.headerStyle);
            }}
            onSavePatch={handleSavePatch}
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
              await handleSavePatch(newSet);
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
            onUpdateSettings={handleSavePatch}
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
