import React, { useState, useEffect, useRef, Suspense } from 'react';
import {
  Settings,
  Store,
  CheckCircle,
  AlertCircle,
  Globe,
  ScrollText,
  LayoutTemplate,
  FileText,
  Layers,
} from 'lucide-react';
import { saveSettingsToDB, saveHeroBannersToDB } from '../../lib/firebase';
import { AdminSectionSkeleton } from './AdminSectionSkeleton';
import { AdminStoreProfile } from './AdminStoreProfile';
import { sanitizeAuthorizedStoreIdentity } from '../../utils/storeProfileEngine';
import { useLanguage } from '../../context/LanguageContext';
import type { StoreDesignPageKey } from '../../utils/storePageBuilder';
import {
  type SettingsSubTab,
  normalizeSettingsSubTab,
  resolveAllowedSettingsSubTab,
  resolveSettingsAreaPermissions,
} from '../../utils/settingsRelocation';

export type { SettingsSubTab };

const StoreDesignBuilder = React.lazy(() =>
  import('./StoreDesignBuilder').then((m) => ({
    default: m.StoreDesignBuilder,
  }))
);
const StorefrontTemplatePicker = React.lazy(() =>
  import('./StorefrontTemplatePicker').then((m) => ({
    default: m.StorefrontTemplatePicker,
  }))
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
  CategoryItem,
  Product,
  Coupon,
  NavItem,
  StorefrontTemplateConfig,
  StorefrontTemplateId,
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
  onPreviewTemplate?: (
    templateId: StorefrontTemplateId,
    draftConfig: StorefrontTemplateConfig
  ) => void;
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
  onPreviewTemplate,
}) => {
  const { t } = useLanguage();

  const resolvedRole: UserRole = currentRole || currentUserRole || 'super_admin';
  const resolvedPermissions = effectivePermissions ?? currentStaff?.permissions;
  const areaPerms = resolveSettingsAreaPermissions(resolvedRole, resolvedPermissions);

  const [activeTab, setActiveTab] = useState<SettingsSubTab>(() => {
    const requested = normalizeSettingsSubTab(initialSubTab);
    return resolveAllowedSettingsSubTab(requested, areaPerms) || 'hero';
  });
  const [builderInitialPage, setBuilderInitialPage] = useState<StoreDesignPageKey>(() => {
    if (initialSubTab === 'nav_items') return 'header';
    if (initialSubTab === 'footer') return 'footer';
    if (initialSubTab === 'other_pages') return 'about';
    return 'home';
  });

  const latestSettingsRef = useRef<SiteSettings>(settings);
  useEffect(() => {
    latestSettingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (initialSubTab) {
      if (initialSubTab === 'nav_items') setBuilderInitialPage('header');
      else if (initialSubTab === 'footer') setBuilderInitialPage('footer');
      else if (initialSubTab === 'other_pages') setBuilderInitialPage('about');
      else if (initialSubTab === 'hero' || initialSubTab === 'sections' || initialSubTab === 'promo_grid' || initialSubTab === 'promo') {
        setBuilderInitialPage('home');
      }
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
    const normalized = normalizeSettingsSubTab(nextSubTab) || nextSubTab;
    if (normalized === 'other_pages') {
      setBuilderInitialPage('about');
    } else if (normalized === 'hero') {
      setBuilderInitialPage('home');
    }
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
      paymentGateways: clean.paymentGateways,
      paymentGatewaysUpdatedAt: clean.paymentGatewaysUpdatedAt,
      bkashNumber: clean.bkashNumber,
      bkashType: clean.bkashType,
      nagadNumber: clean.nagadNumber,
      nagadType: clean.nagadType,
      rocketNumber: clean.rocketNumber,
      paymentInstructionsNotice: clean.paymentInstructionsNotice,
      enableCod: clean.enableCod,
      enableFullPayment: clean.enableFullPayment,
      enableDeliveryOnlyPayment: clean.enableDeliveryOnlyPayment,
    }));
  }, [
    settings.id,
    settings.paymentGateways,
    settings.paymentGatewaysUpdatedAt,
    settings.bkashNumber,
    settings.nagadNumber,
    settings.rocketNumber,
  ]);

  // Hero Banners state (strictly owner-configured; empty array stays empty)
  const [heroBanners, setHeroBanners] = useState<HeroBannerSlide[]>(
    Array.isArray(settings.heroBanners) ? settings.heroBanners : []
  );
  const isHeroBannersDirtyRef = useRef(false);
  const isSavingHeroDirectlyRef = useRef(false);
  const lastSavedHeroBannersRef = useRef<string>('');

  useEffect(() => {
    if (isHeroBannersDirtyRef.current || isSavingHeroDirectlyRef.current) {
      return;
    }
    if (Array.isArray(settings.heroBanners)) {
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
    const previous = latestSettingsRef.current;
    const merged: SiteSettings = {
      ...previous,
      ...patch,
    };
    latestSettingsRef.current = merged;

    try {
      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(patch));
      } else {
        await saveSettingsToDB(merged);
      }
      setStoreProfileBaseline((prev) => ({ ...prev, ...patch }));
      setStoreProfileDraft((prev) => ({ ...prev, ...patch }));
    } catch (err) {
      latestSettingsRef.current = previous;
      throw err;
    }
  };

  const handleSaveStoreProfile = async (nextSettings: SiteSettings) => {
    setIsSaving(true);
    try {
      const profilePatch: Partial<SiteSettings> = {
        siteNameBn: nextSettings.siteNameBn,
        siteNameEn: nextSettings.siteNameEn,
        siteName: nextSettings.siteName,
        tagline: nextSettings.tagline,
        bengaliTagline: nextSettings.bengaliTagline,
        phone: nextSettings.phone,
        primaryPhoneLabel: nextSettings.primaryPhoneLabel,
        secondaryPhone: nextSettings.secondaryPhone,
        secondaryPhoneLabel: nextSettings.secondaryPhoneLabel,
        whatsappNumber: nextSettings.whatsappNumber,
        officialWhatsAppAgentNumber: nextSettings.officialWhatsAppAgentNumber,
        email: nextSettings.email,
        extraEmails: nextSettings.extraEmails,
        officialEmails: nextSettings.officialEmails,
        helplines: nextSettings.helplines,
        address: nextSettings.address,
        experienceCenterAddress: nextSettings.experienceCenterAddress,
        facebookUrl: nextSettings.facebookUrl,
        messengerLink: nextSettings.messengerLink,
        youtubeUrl: nextSettings.youtubeUrl,
        tiktokUrl: nextSettings.tiktokUrl,
        instagramUrl: nextSettings.instagramUrl,
        customLogo: nextSettings.customLogo,
        customLogoUrl: nextSettings.customLogoUrl,
        customDarkLogo: nextSettings.customDarkLogo,
        faviconUrl: nextSettings.faviconUrl,
        shareImageUrl: nextSettings.shareImageUrl,
        footerAboutLine: nextSettings.footerAboutLine,
        ourStory: nextSettings.ourStory,
        copyrightText: nextSettings.copyrightText,
        footerNote: nextSettings.footerNote,
        footerShowBkash: nextSettings.footerShowBkash,
        footerShowNagad: nextSettings.footerShowNagad,
        footerShowRocket: nextSettings.footerShowRocket,
        footerShowUpay: nextSettings.footerShowUpay,
        footerShowCod: nextSettings.footerShowCod,
        footerShowPayVerify: nextSettings.footerShowPayVerify,
        footerPaymentLogos: nextSettings.footerPaymentLogos,
        tradeLicenceNumber: nextSettings.tradeLicenceNumber,
        showQrContactCard: nextSettings.showQrContactCard,
        printTemplate: nextSettings.printTemplate,
        supportHours: '',
        weeklyHours: undefined,
        showHeaderOpenStatusPill: false,
        storeProfileUpdatedAt: nextSettings.storeProfileUpdatedAt,
      };
      const merged: SiteSettings = {
        ...latestSettingsRef.current,
        ...profilePatch,
      };
      latestSettingsRef.current = merged;
      setStoreProfileDraft(merged);
      setStoreProfileBaseline(merged);

      if (onUpdateSettings) {
        await Promise.resolve(onUpdateSettings(profilePatch));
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
      heroShowDots?: boolean;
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
        ...(typeof extraSettings?.heroShowDots === 'boolean'
          ? { heroShowDots: extraSettings.heroShowDots }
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

  const activeSectionTitleBn = (() => {
    switch (activeTab) {
      case 'profile':
        return 'দোকানের তথ্য';
      case 'templates':
        return 'টেমপ্লেট';
      case 'other_pages':
        return 'অন্যান্য পেজ';
      case 'seo':
        return 'গুগল ও শেয়ার';
      case 'policies':
        return 'নীতিমালা';
      default:
        return 'ওয়েবসাইট সাজানো';
    }
  })();

  const isWebsiteDesignActive =
    activeTab === 'hero' ||
    activeTab === 'sections' ||
    activeTab === 'promo_grid' ||
    activeTab === 'promo' ||
    activeTab === 'nav_items';

  return (
    <div id="admin-store-settings" className="space-y-5">
      {/* Top Heading — dynamically matches active section */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Settings className="w-5 h-5 text-[#0F766E]" />
          <span>{t(activeSectionTitleBn, activeSectionTitleBn)}</span>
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

      <div
        data-testid="settings-store-design-group"
        className="rounded-2xl bg-[#FFF9EC] dark:bg-slate-900/90 border border-[#E7E0CF] dark:border-slate-800 p-3 shadow-2xs"
      >
        <div className="flex flex-wrap items-center gap-2">
          {areaPerms.canViewCoreSettings && (
            <>
              <button
                type="button"
                data-testid="settings-subtab-profile"
                onClick={() => handleSelectSubTab('profile')}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'profile'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7E0CF] dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <Store className="w-4 h-4 shrink-0" />
                <span>দোকানের তথ্য</span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-hero"
                onClick={() => handleSelectSubTab('hero')}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  isWebsiteDesignActive
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7E0CF] dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <LayoutTemplate className="w-4 h-4 shrink-0" />
                <span>ওয়েবসাইট সাজানো</span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-templates"
                onClick={() => handleSelectSubTab('templates')}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'templates'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7E0CF] dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <Layers className="w-4 h-4 shrink-0" />
                <span>টেমপ্লেট</span>
              </button>

              <button
                type="button"
                data-testid="settings-subtab-other-pages"
                onClick={() => handleSelectSubTab('other_pages')}
                className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                  activeTab === 'other_pages'
                    ? 'bg-[#0F766E] text-white shadow-xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7E0CF] dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>অন্যান্য পেজ</span>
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
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7E0CF] dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
              }`}
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>গুগল ও শেয়ার</span>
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
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-[#E7E0CF] dark:border-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]'
              }`}
            >
              <ScrollText className="w-4 h-4 shrink-0" />
              <span>নীতিমালা</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Settings Body */}
      <Suspense fallback={<AdminSectionSkeleton variant="settings" />}>
        {(isWebsiteDesignActive || activeTab === 'other_pages') &&
          areaPerms.canViewCoreSettings && (
            <StoreDesignBuilder
              settings={settings}
              categories={categories}
              products={products}
              initialPage={builderInitialPage}
              pageGroupFilter={activeTab === 'other_pages' ? 'other' : 'website'}
              onOpenStoreProfile={() => handleSelectSubTab('profile')}
              onSavePatch={handleSavePatch}
              onSaveHeroBanners={handleSaveHeroBannersInstant}
              onSaveNavItems={handleSaveNavItemsInstant}
            />
          )}

        {activeTab === 'templates' && areaPerms.canViewCoreSettings && (
          <StorefrontTemplatePicker
            settings={settings}
            onSwitchTemplate={async (patch, nextTemplateId) => {
              const prevTemplateId = settings.activeStorefrontTemplateId || 'current';
              await handleSavePatch(patch);
              onRecordAuditLog?.(
                'STOREFRONT_TEMPLATE_SWITCHED',
                'Store Design',
                'site-settings-main',
                `স্টোরফ্রন্ট টেমপ্লেট পরিবর্তন: ${prevTemplateId} → ${nextTemplateId}`,
                {
                  fromStatus: prevTemplateId,
                  toStatus: nextTemplateId,
                  entityType: 'storefront_template',
                  entityId: nextTemplateId,
                }
              );
            }}
            onSaveTemplateEdit={async (patch, templateId, action) => {
              await handleSavePatch(patch);
              onRecordAuditLog?.(
                action === 'reset'
                  ? 'STOREFRONT_TEMPLATE_RESET'
                  : 'STOREFRONT_TEMPLATE_EDITED',
                'Store Design',
                'site-settings-main',
                action === 'reset'
                  ? `স্টোরফ্রন্ট টেমপ্লেট ডিফল্টে ফিরিয়ে নেওয়া হয়েছে: ${templateId}`
                  : `স্টোরফ্রন্ট টেমপ্লেট এডিট সংরক্ষিত হয়েছে: ${templateId}`,
                {
                  entityType: 'storefront_template',
                  entityId: templateId,
                }
              );
            }}
            onPreviewTemplate={onPreviewTemplate}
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
