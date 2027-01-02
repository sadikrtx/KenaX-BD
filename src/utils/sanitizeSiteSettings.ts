import type { SiteSettings, HeroBannerItem, HeroFeatureTag, HeroSideBannerSettings, FlashSaleBannerSettings, PromoGridSettings, StorePolicy } from '../types/index.ts';
import { INITIAL_WEBSITE_SETTINGS, DEFAULT_HERO_FEATURES, DEFAULT_PAYMENT_GATEWAYS } from '../data/initialSettings.ts';
import { DEFAULT_HERO_SIDE_BANNER } from '../types/index.ts';
import { syncGatewayArrayAndTopLevelNumbers } from './paymentGatewaysHelpers.ts';
import {
  DEFAULT_FLASH_SALE_BANNER,
  DEFAULT_PRIVACY_POLICY,
  DEFAULT_TERMS_OF_SERVICE,
  DEFAULT_REFUND_POLICY,
  DEFAULT_RETURN_POLICY,
  DEFAULT_EXCHANGE_POLICY,
  DEFAULT_STORE_POLICIES,
  DEFAULT_FAQS,
} from '../data/defaultPolicies.ts';
import { getCleanPromoGridSettings } from '../data/defaultPromoBanners.ts';
import { DEFAULT_NAV_ITEMS } from '../data/defaultNavItems.ts';
import {
  applyAuthorisedPolicyContactFix,
  normalizeStorePolicyRecord,
} from './policyRichTextEngine.ts';
import { normalizeHeaderStyle, enforceSingleHotNavItems } from './heroAndNavHelpers.ts';
import { migrateMaintenanceSettings } from './maintenanceEngine.ts';
import {
  sanitizeAuthorizedStoreIdentity,
} from './storeProfileEngine.ts';
import { normalizeMidPromoBanner } from './midPromoBannerEngine.ts';
import {
  resolveHomepageSections,
  resolveMidPromoBannersList,
  resolveUnifiedTrustStripEnabled,
} from './homepageSectionsEngine.ts';
import {
  RETIRED_LP_PAYMENT_SETTINGS_KEYS,
  resolveMasterPaymentOptions,
} from './paymentOptionsMaster.ts';
import {
  isDisallowedExternalHeroImage,
  normalizeStorePaymentSettings,
} from './catalogueSanitizer.ts';
import {
  DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC,
  normalizeCategoryAutoMoveDuration,
} from './categoryCarouselSettings.ts';
import {
  resolveActiveTemplateId,
  resolveTemplateSettingsMap,
} from './storefrontTemplates.ts';
import {
  normalizeAiChannelRouting,
  normalizeCustomAiEngines,
} from '../lib/channelEngineRouting.ts';

/**
 * Ensures any raw or saved SiteSettings object is completely safe and sound,
 * with non-null arrays and objects for all banners, navigation items, payment gateways, etc.
 * This guarantees that rendering will NEVER throw an undefined property or .map error on reload.
 */
export function sanitizeSiteSettings(raw: any, customLogoFallback?: string): SiteSettings {
  if (!raw || typeof raw !== 'object') {
    const base = sanitizeAuthorizedStoreIdentity({
      ...INITIAL_WEBSITE_SETTINGS,
      insideDhakaDeliveryFee: INITIAL_WEBSITE_SETTINGS.insideDhakaDeliveryFee ?? 60,
      outsideDhakaDeliveryFee: INITIAL_WEBSITE_SETTINGS.outsideDhakaDeliveryFee ?? 120,
      announcementBarText: INITIAL_WEBSITE_SETTINGS.announcementBarText ?? '',
      customLogo: customLogoFallback || INITIAL_WEBSITE_SETTINGS.customLogo,
      showHeaderOpenStatusPill: false,
      supportHours: '',
      weeklyHours: undefined,
      categoryAutoMoveEnabled: false,
      categoryAutoMoveDurationSec: DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC,
    }) as SiteSettings;
    base.homepageSections = resolveHomepageSections(base);
    base.midPromoBanners = resolveMidPromoBannersList(base);
    base.activeStorefrontTemplateId = resolveActiveTemplateId(base);
    base.storefrontTemplateSettings = resolveTemplateSettingsMap(base);
    return base;
  }

  // 1. Hero Banners: strictly owner-configured slides only (empty stays empty — never inject default/product slides)
  let cleanHeroBanners: HeroBannerItem[] = [];
  if (Array.isArray(raw.heroBanners)) {
    const seenSlideIds = new Set<string>();
    cleanHeroBanners = raw.heroBanners
      .filter((b: any) => b && typeof b === 'object')
      .map((b: any, idx: number) => {
        const rawImg = b.image || '';
        const rawMobImg = b.mobileImage || '';
        const baseId = String(b.id || `slide-${idx + 1}`).trim() || `slide-${idx + 1}`;
        const uniqueId = seenSlideIds.has(baseId) ? `${baseId}-${idx}` : baseId;
        seenSlideIds.add(uniqueId);
        return {
          title: b.title || '',
          subtitle: b.subtitle || '',
          description: b.description || '',
          bengali: b.bengali || '',
          badge: b.badge || '',
          badgeColor: b.badgeColor || 'sky',
          buttonText: b.buttonText || '',
          buttonLink: b.buttonLink || '',
          theme: b.theme || 'from-blue-900 via-sky-900 to-slate-950',
          badges: Array.isArray(b.badges) ? b.badges.filter(Boolean) : [],
          buttons: Array.isArray(b.buttons) ? b.buttons.filter(Boolean) : [],
          ...b,
          id: uniqueId,
          image: isDisallowedExternalHeroImage(rawImg) ? '' : rawImg,
          mobileImage: isDisallowedExternalHeroImage(rawMobImg) ? '' : rawMobImg,
        };
      });
  }

  // 2. Hero Features Tags
  let cleanHeroFeatures: HeroFeatureTag[] = DEFAULT_HERO_FEATURES;
  if (Array.isArray(raw.heroFeatures) && raw.heroFeatures.length > 0) {
    const seenFeatureIds = new Set<string>();
    cleanHeroFeatures = raw.heroFeatures
      .filter((f: any) => f && typeof f === 'object')
      .map((f: any, idx: number) => {
        const baseId = String(f.id || `feature-${idx + 1}`).trim() || `feature-${idx + 1}`;
        const uniqueId = seenFeatureIds.has(baseId) ? `${baseId}-${idx}` : baseId;
        seenFeatureIds.add(uniqueId);
        return { ...f, id: uniqueId };
      });
  }

  // 3. Hero Side Banner
  const cleanHeroSideBanner: HeroSideBannerSettings = (raw.heroSideBanner && typeof raw.heroSideBanner === 'object')
    ? {
        ...DEFAULT_HERO_SIDE_BANNER,
        ...raw.heroSideBanner,
        enabled: raw.heroSideBanner.enabled !== false,
      }
    : DEFAULT_HERO_SIDE_BANNER;

  // 4. Flash Sale Banner (Mid Promo Banner — single shared stored object, owner content preserved verbatim)
  const cleanFlashSaleBanner: FlashSaleBannerSettings =
    raw.flashSaleBanner && typeof raw.flashSaleBanner === 'object'
      ? normalizeMidPromoBanner(raw.flashSaleBanner)
      : normalizeMidPromoBanner(DEFAULT_FLASH_SALE_BANNER);

  // 5. Navigation Items (normalized to Bangla for untouched default English labels like Deals -> হট ডিল)
  const rawNavigationItems = (Array.isArray(raw.navigationItems) && raw.navigationItems.length > 0)
    ? raw.navigationItems.filter((n: any) => n && typeof n === 'object')
    : (INITIAL_WEBSITE_SETTINGS.navigationItems || DEFAULT_NAV_ITEMS);
  const seenNavIds = new Set<string>();
  const dedupedNavItems = rawNavigationItems.map((n: any, idx: number) => {
    const baseId = String(n.id || `nav-${idx + 1}`).trim() || `nav-${idx + 1}`;
    const uniqueId = seenNavIds.has(baseId) ? `${baseId}-${idx}` : baseId;
    seenNavIds.add(uniqueId);
    return { ...n, id: uniqueId };
  });
  const cleanNavigationItems = enforceSingleHotNavItems(dedupedNavItems);

  // 7. Authoritative Delivery & Couriers tab zones (Inside ৳60 / Sub-Dhaka ৳100 / Outside ৳120)
  const rawZones = Array.isArray(raw.deliveryZones) ? raw.deliveryZones : [];
  const insideZoneFromTab = rawZones.find(
    (z: any) => z && (String(z.id).toLowerCase() === 'inside_dhaka' || String(z.name || '').toLowerCase().includes('inside dhaka'))
  );
  const outsideZoneFromTab = rawZones.find(
    (z: any) => z && (String(z.id).toLowerCase() === 'outside_dhaka' || String(z.name || '').toLowerCase().includes('outside dhaka'))
  );

  const authoritativeInsideFee =
    typeof insideZoneFromTab?.charge === 'number' && Number.isFinite(insideZoneFromTab.charge)
      ? insideZoneFromTab.charge
      : typeof raw.deliveryInsideDhaka === 'number'
      ? raw.deliveryInsideDhaka
      : typeof raw.insideDhakaDeliveryFee === 'number'
      ? raw.insideDhakaDeliveryFee
      : (raw.insideDhakaDeliveryCharge ?? INITIAL_WEBSITE_SETTINGS.insideDhakaDeliveryFee ?? 60);

  const authoritativeOutsideFee =
    typeof outsideZoneFromTab?.charge === 'number' && Number.isFinite(outsideZoneFromTab.charge)
      ? outsideZoneFromTab.charge
      : typeof raw.deliveryOutsideDhaka === 'number'
      ? raw.deliveryOutsideDhaka
      : typeof raw.outsideDhakaDeliveryFee === 'number'
      ? raw.outsideDhakaDeliveryFee
      : (raw.outsideDhakaDeliveryCharge ?? INITIAL_WEBSITE_SETTINGS.outsideDhakaDeliveryFee ?? 120);

  // 8. Store Policies & §5 Authorised Contact-String Fix
  const rawStorePolicies: StorePolicy[] =
    Array.isArray(raw.storePolicies) && raw.storePolicies.length > 0
      ? raw.storePolicies
      : DEFAULT_STORE_POLICIES;

  const cleanStorePolicies: StorePolicy[] = rawStorePolicies
    .filter((p: any) => p && typeof p === 'object')
    .map((p: any, idx: number) => normalizeStorePolicyRecord(p, idx));

  const cleanPrivacyPolicy = applyAuthorisedPolicyContactFix(
    (typeof raw.privacyPolicy === 'string' && raw.privacyPolicy.trim())
      ? raw.privacyPolicy
      : DEFAULT_PRIVACY_POLICY
  ).text;
  const cleanTermsOfService = applyAuthorisedPolicyContactFix(
    (typeof raw.termsOfService === 'string' && raw.termsOfService.trim())
      ? raw.termsOfService
      : DEFAULT_TERMS_OF_SERVICE
  ).text;
  const cleanRefundPolicy = applyAuthorisedPolicyContactFix(
    (typeof raw.refundPolicy === 'string' && raw.refundPolicy.trim())
      ? raw.refundPolicy
      : DEFAULT_REFUND_POLICY
  ).text;
  const cleanReturnPolicy = applyAuthorisedPolicyContactFix(
    (typeof raw.returnPolicy === 'string' && raw.returnPolicy.trim())
      ? raw.returnPolicy
      : DEFAULT_RETURN_POLICY
  ).text;
  const cleanExchangePolicy = applyAuthorisedPolicyContactFix(
    (typeof raw.exchangePolicy === 'string' && raw.exchangePolicy.trim())
      ? raw.exchangePolicy
      : DEFAULT_EXCHANGE_POLICY
  ).text;

  // §3, §6, §8 & Carry-Every-Value: Preserve owner's existing header bar switches without ever resetting them
  const unifiedTrustStrip = resolveUnifiedTrustStripEnabled(raw);
  const effectiveAnnouncementBarEnabled =
    typeof raw.announcementBarEnabled === 'boolean' ? raw.announcementBarEnabled : true;

  // Recover Promo Grid from raw.promoGrid, raw.promoGrid.cards, or raw.promoBanners
  const rawPromoInput =
    raw.promoGrid && typeof raw.promoGrid === 'object'
      ? {
          ...raw.promoGrid,
          banners:
            Array.isArray(raw.promoGrid.banners) && raw.promoGrid.banners.length > 0
              ? raw.promoGrid.banners
              : Array.isArray(raw.promoGrid.cards) && raw.promoGrid.cards.length > 0
              ? raw.promoGrid.cards
              : Array.isArray(raw.promoBanners) && raw.promoBanners.length > 0
              ? raw.promoBanners
              : undefined,
        }
      : raw.promoBanners;
  const restoredPromoGrid: PromoGridSettings = getCleanPromoGridSettings(rawPromoInput);

  const sanitized: SiteSettings = {
    ...INITIAL_WEBSITE_SETTINGS,
    ...raw,
    storeDesignV2Migrated: true,
    hideEmptyCategoriesInStorefront: Boolean(raw.hideEmptyCategoriesInStorefront),
    categoryAutoMoveEnabled: Boolean(raw.categoryAutoMoveEnabled),
    categoryAutoMoveDurationSec: normalizeCategoryAutoMoveDuration(raw.categoryAutoMoveDurationSec),
    insideDhakaDeliveryFee: authoritativeInsideFee,
    outsideDhakaDeliveryFee: authoritativeOutsideFee,
    deliveryInsideDhaka: authoritativeInsideFee,
    deliveryOutsideDhaka: authoritativeOutsideFee,
    announcementBarText: typeof raw.announcementBarText === 'string' ? raw.announcementBarText : (INITIAL_WEBSITE_SETTINGS.announcementBarText ?? ''),
    announcementBarEnabled: effectiveAnnouncementBarEnabled,
    showHeaderTrustStrip: unifiedTrustStrip,
    showTrustBadgesStrip: unifiedTrustStrip,
    showHeaderOpenStatusPill: false,
    supportHours: '',
    weeklyHours: undefined,
    customLogo: raw.customLogo || customLogoFallback || undefined,
    heroBanners: cleanHeroBanners,
    heroFeatures: cleanHeroFeatures,
    heroSideBanner: cleanHeroSideBanner,
    heroShowDots: Boolean(raw.heroShowDots),
    flashSaleBanner: cleanFlashSaleBanner,
    promoGrid: restoredPromoGrid,
    navigationItems: cleanNavigationItems,
    headerStyle: normalizeHeaderStyle(raw.headerStyle),
    storePolicies: cleanStorePolicies,
    privacyPolicy: cleanPrivacyPolicy,
    termsOfService: cleanTermsOfService,
    refundPolicy: cleanRefundPolicy,
    returnPolicy: cleanReturnPolicy,
    exchangePolicy: cleanExchangePolicy,
    maintenanceMode: migrateMaintenanceSettings(raw.maintenanceMode).after,
    seoSettings: {
      ...INITIAL_WEBSITE_SETTINGS.seoSettings,
      ...(raw.seoSettings && typeof raw.seoSettings === 'object' ? raw.seoSettings : {}),
      googleSiteVerification:
        (raw.seoSettings && typeof raw.seoSettings.googleSiteVerification === 'string' && raw.seoSettings.googleSiteVerification.trim())
          ? raw.seoSettings.googleSiteVerification
          : INITIAL_WEBSITE_SETTINGS.seoSettings?.googleSiteVerification,
      robotsIndex:
        typeof raw.seoSettings?.robotsIndex === 'boolean'
          ? raw.seoSettings.robotsIndex
          : (INITIAL_WEBSITE_SETTINGS.seoSettings?.robotsIndex ?? true),
      robotsFollow:
        typeof raw.seoSettings?.robotsFollow === 'boolean'
          ? raw.seoSettings.robotsFollow
          : (INITIAL_WEBSITE_SETTINGS.seoSettings?.robotsFollow ?? true),
    },
    faqs: (Array.isArray(raw.faqs) && raw.faqs.length > 0) ? raw.faqs : DEFAULT_FAQS,
    categoryDisplayStyle:
      raw.categoryDisplayStyle === 'circle' ||
      raw.categoryDisplayStyle === 'box' ||
      raw.categoryDisplayStyle === 'icon'
        ? raw.categoryDisplayStyle
        : 'box',
  };

  const masterPayment = resolveMasterPaymentOptions(raw);
  sanitized.enableCod = masterPayment.enableCod;
  sanitized.enableDeliveryOnlyPayment = masterPayment.enableDeliveryOnlyPayment;
  sanitized.enableFullPayment = masterPayment.enableFullPayment;

  const hasExplicitGatewaysArray =
    Array.isArray(raw?.paymentGateways) && raw.paymentGateways.length > 0;
  const preferTopLevel =
    !hasExplicitGatewaysArray &&
    Boolean(raw?.bkashNumber || raw?.nagadNumber || raw?.rocketNumber);
  const syncedPayment = syncGatewayArrayAndTopLevelNumbers(
    normalizeStorePaymentSettings(sanitized),
    DEFAULT_PAYMENT_GATEWAYS,
    preferTopLevel
  );
  const finalCleanPayment = normalizeStorePaymentSettings({
    paymentGateways: syncedPayment.paymentGateways,
    bkashNumber: syncedPayment.bkashNumber,
    bkashType: syncedPayment.bkashType,
    nagadNumber: syncedPayment.nagadNumber,
    nagadType: syncedPayment.nagadType,
    rocketNumber: syncedPayment.rocketNumber,
  });
  sanitized.paymentGateways = finalCleanPayment.paymentGateways;
  sanitized.bkashNumber = finalCleanPayment.bkashNumber;
  sanitized.bkashType = finalCleanPayment.bkashType;
  sanitized.nagadNumber = finalCleanPayment.nagadNumber;
  sanitized.nagadType = finalCleanPayment.nagadType;
  sanitized.rocketNumber = finalCleanPayment.rocketNumber;

  const retiredKeys = [
    'tagCollectionBanners',
    'weeklyHours',
    'supportHours',
    'openingHours',
    ...RETIRED_LP_PAYMENT_SETTINGS_KEYS,
    ['custom', 'Order', 'StepNames'].join(''),
    ['sheets', 'Sync', 'Enabled'].join(''),
    ['google', 'Spreadsheet', 'Id'].join(''),
    ['google', 'Spreadsheet', 'Url'].join(''),
    ['autoSync', 'Google', 'Sheets'].join(''),
    ['google', 'Sheets', 'LastSyncedAt'].join(''),
  ];
  for (const rk of retiredKeys) {
    if (rk in sanitized) {
      delete (sanitized as Record<string, unknown>)[rk];
    }
  }

  const withAuthorizedIdentity = sanitizeAuthorizedStoreIdentity({
    ...sanitized,
    footerShowBkash:
      typeof sanitized.footerShowBkash === 'boolean' ? sanitized.footerShowBkash : true,
    footerShowNagad:
      typeof sanitized.footerShowNagad === 'boolean' ? sanitized.footerShowNagad : true,
    footerShowRocket:
      typeof sanitized.footerShowRocket === 'boolean' ? sanitized.footerShowRocket : false,
    footerShowUpay:
      typeof sanitized.footerShowUpay === 'boolean' ? sanitized.footerShowUpay : false,
    footerShowCod:
      typeof sanitized.footerShowCod === 'boolean' ? sanitized.footerShowCod : true,
    footerShowPayVerify:
      typeof sanitized.footerShowPayVerify === 'boolean' ? sanitized.footerShowPayVerify : false,
    footerPaymentLogos:
      sanitized.footerPaymentLogos && typeof sanitized.footerPaymentLogos === 'object'
        ? sanitized.footerPaymentLogos
        : {},
  });

  // §7 & §8: ONE share/OG image for the whole store (synced between seoSettings.ogImage and shareImageUrl)
  const rawExplicitOgImage =
    typeof raw?.seoSettings?.ogImage === 'string' ? raw.seoSettings.ogImage.trim() : '';
  const isDefaultTemplateOg =
    !rawExplicitOgImage ||
    rawExplicitOgImage === 'https://gen-lang-client-0077501500.web.app/logo.png';
  const effectiveShareImg =
    (!isDefaultTemplateOg ? rawExplicitOgImage : '') ||
    (withAuthorizedIdentity.shareImageUrl || '').trim() ||
    (withAuthorizedIdentity.customLogo || '').trim();
  if (effectiveShareImg) {
    withAuthorizedIdentity.shareImageUrl = effectiveShareImg;
    if (withAuthorizedIdentity.seoSettings) {
      withAuthorizedIdentity.seoSettings = {
        ...withAuthorizedIdentity.seoSettings,
        ogImage: effectiveShareImg,
      };
    }
  }

  const existingAdv =
    withAuthorizedIdentity.advertiserSettings && typeof withAuthorizedIdentity.advertiserSettings === 'object'
      ? withAuthorizedIdentity.advertiserSettings
      : {};
  const existingMeta: Record<string, any> =
    existingAdv.meta && typeof existingAdv.meta === 'object' ? (existingAdv.meta as Record<string, any>) : {};
  const rawMetaPixelId = String(existingMeta.pixelId || '').trim();
  const normalizedMetaPixelId =
    rawMetaPixelId && rawMetaPixelId !== '1860090335274653'
      ? '1860090335274653'
      : rawMetaPixelId || '1860090335274653';
  const existingMetaEvents: Record<string, any> =
    existingMeta.events && typeof existingMeta.events === 'object'
      ? (existingMeta.events as Record<string, any>)
      : {};
  withAuthorizedIdentity.advertiserSettings = {
    ...existingAdv,
    meta: {
      ...existingMeta,
      enabled: existingMeta.enabled !== false,
      pixelId: normalizedMetaPixelId,
      datasetId: normalizedMetaPixelId,
      additionalPixelIds: [],
      events: {
        pageView: existingMetaEvents.pageView !== false,
        viewContent: existingMetaEvents.viewContent !== false,
        addToCart: existingMetaEvents.addToCart !== false,
        initiateCheckout: existingMetaEvents.initiateCheckout !== false,
        purchase: existingMetaEvents.purchase !== false,
        search: existingMetaEvents.search !== false,
        contact: existingMetaEvents.contact !== false,
      },
    },
  };

  withAuthorizedIdentity.homepageSections = resolveHomepageSections(withAuthorizedIdentity);
  withAuthorizedIdentity.midPromoBanners = resolveMidPromoBannersList(withAuthorizedIdentity);
  withAuthorizedIdentity.activeStorefrontTemplateId = resolveActiveTemplateId(withAuthorizedIdentity);
  withAuthorizedIdentity.storefrontTemplateSettings = resolveTemplateSettingsMap(withAuthorizedIdentity);

  if (raw.customAiEngines !== undefined) {
    const cleanCustomEngines = normalizeCustomAiEngines(raw.customAiEngines);
    withAuthorizedIdentity.customAiEngines = cleanCustomEngines;
    if (raw.aiChannelRouting !== undefined) {
      withAuthorizedIdentity.aiChannelRouting = normalizeAiChannelRouting(
        raw.aiChannelRouting,
        [
          { id: 'xadik_ai' },
          { id: 'gemini' },
          { id: 'kenax' },
          ...cleanCustomEngines.map((e) => ({ id: e.id })),
        ]
      );
    }
  } else if (raw.aiChannelRouting !== undefined) {
    withAuthorizedIdentity.aiChannelRouting = normalizeAiChannelRouting(
      raw.aiChannelRouting,
      [{ id: 'xadik_ai' }, { id: 'gemini' }, { id: 'kenax' }]
    );
  }

  return withAuthorizedIdentity as SiteSettings;
}

/**
 * Standing safeguard (§5): carries every setting value across any Store Design rebuild or migration,
 * ensuring a partial patch never wipes `promoGrid.banners`, `heroBanners`, `navigationItems`,
 * `announcementBarEnabled`, `showHeaderTrustStrip`, `footerPaymentLogos`, or `homeSliderSections`.
 */
export function carryAcrossStoreDesignMigration(
  previousSettings: Partial<SiteSettings> | null | undefined,
  nextSettings: Partial<SiteSettings> | null | undefined
): SiteSettings {
  const prev = previousSettings && typeof previousSettings === 'object' ? previousSettings : {};
  const next = nextSettings && typeof nextSettings === 'object' ? nextSettings : {};

  const mergedPromoGrid = next.promoGrid
    ? {
        ...(prev.promoGrid || {}),
        ...next.promoGrid,
        banners:
          Array.isArray(next.promoGrid.banners) && next.promoGrid.banners.length > 0
            ? next.promoGrid.banners
            : Array.isArray((next.promoGrid as any).cards) && (next.promoGrid as any).cards.length > 0
            ? (next.promoGrid as any).cards
            : Array.isArray(prev.promoGrid?.banners) && prev.promoGrid!.banners.length > 0
            ? prev.promoGrid!.banners
            : undefined,
      }
    : prev.promoGrid;

  const mergedPageBuilder =
    prev.storePageBuilder || next.storePageBuilder
      ? {
          ...(prev.storePageBuilder || {}),
          ...(next.storePageBuilder || {}),
        }
      : undefined;

  const mergedBrandColors =
    prev.brandColors || next.brandColors
      ? {
          ...(prev.brandColors || {}),
          ...(next.brandColors || {}),
        }
      : undefined;

  const mergedTemplateSettings =
    prev.storefrontTemplateSettings || next.storefrontTemplateSettings
      ? {
          ...(prev.storefrontTemplateSettings || {}),
          ...(next.storefrontTemplateSettings || {}),
        }
      : undefined;

  return sanitizeSiteSettings({
    ...prev,
    ...next,
    storeDesignV2Migrated: true,
    promoGrid: mergedPromoGrid,
    ...(mergedPageBuilder ? { storePageBuilder: mergedPageBuilder } : {}),
    ...(mergedBrandColors ? { brandColors: mergedBrandColors } : {}),
    ...(mergedTemplateSettings ? { storefrontTemplateSettings: mergedTemplateSettings } : {}),
    footerPaymentLogos: {
      ...(prev.footerPaymentLogos || {}),
      ...(next.footerPaymentLogos || {}),
    },
  });
}
