import type {
  HeroBannerItem,
  SiteSettings,
  StorefrontTemplateAnnouncementConfig,
  StorefrontTemplateColors,
  StorefrontTemplateConfig,
  StorefrontTemplateHeroOptions,
  StorefrontTemplateHomeSectionConfig,
  StorefrontTemplateHomeSectionId,
  StorefrontTemplateId,
  StorefrontTemplateProductCardOptions,
  StorefrontTemplateStatus,
  StorefrontTemplateWidgetOptions,
  StorefrontTemplatesMap,
} from '../types/index.ts';
import { resolveBrandColors, normalizeHexColor } from './brandColorEngine.ts';
import { resolveHomepageSections } from './homepageSectionsEngine.ts';

export const DEFAULT_STOREFRONT_TEMPLATE_ID: StorefrontTemplateId = 'current';

export interface StorefrontTemplateDefinition {
  id: StorefrontTemplateId;
  nameBn: string;
  descriptionBn: string;
  status: StorefrontTemplateStatus;
  previewVariant: 'current' | 'softvally';
}

export const STOREFRONT_TEMPLATE_REGISTRY: readonly StorefrontTemplateDefinition[] = Object.freeze([
  {
    id: 'current',
    nameBn: 'বর্তমান ডিজাইন',
    descriptionBn: 'এখনকার লাইভ স্টোরফ্রন্ট ডিজাইন।',
    status: 'available',
    previewVariant: 'current',
  },
  {
    id: 'softvally',
    nameBn: 'Softvally স্টাইল',
    descriptionBn: 'নরম প্যাস্টেল পিঙ্ক ও ক্রিম প্রিমিয়াম স্টোরফ্রন্ট।',
    status: 'available',
    previewVariant: 'softvally',
  },
]);

export interface TemplateRecommendedDefaults {
  colors: Required<StorefrontTemplateColors>;
  announcementBg: string;
}

export const TEMPLATE_RECOMMENDED_DEFAULTS: Record<StorefrontTemplateId, TemplateRecommendedDefaults> = {
  current: {
    colors: {
      primary: '#0F766E',
      accent: '#F2A007',
      background: '#FAF6F0',
      headerBg: '#FFFFFF',
      footerBg: '#FFFFFF',
    },
    announcementBg: '#0F766E',
  },
  softvally: {
    colors: {
      primary: '#BE3E6D',
      accent: '#BE3E6D',
      background: '#FFF7F9',
      headerBg: '#FFFBFD',
      footerBg: '#20151C',
    },
    announcementBg: '#BE3E6D',
  },
};

export interface TemplateHomeSectionMeta {
  id: StorefrontTemplateHomeSectionId;
  labelBn: string;
}

export const DEFAULT_TEMPLATE_HOME_SECTIONS: readonly TemplateHomeSectionMeta[] = Object.freeze([
  { id: 'categories', labelBn: 'ক্যাটাগরি টাইলস' },
  { id: 'promo_strip', labelBn: 'প্রমো ব্যানার' },
  { id: 'trending', labelBn: 'ট্রেন্ডিং কালেকশন' },
  { id: 'arrivals', labelBn: 'নতুন / বেস্ট সেলার' },
  { id: 'reviews', labelBn: 'ক্রেতাদের রিভিউ' },
  { id: 'newsletter', labelBn: 'নিউজলেটার' },
]);

const VALID_HOME_SECTION_IDS = new Set<string>(DEFAULT_TEMPLATE_HOME_SECTIONS.map((s) => s.id));

const TEMPLATE_BY_ID: ReadonlyMap<string, StorefrontTemplateDefinition> = new Map(
  STOREFRONT_TEMPLATE_REGISTRY.map((tpl) => [tpl.id, tpl])
);

export function getStorefrontTemplateDefinition(
  templateId?: string | null
): StorefrontTemplateDefinition | undefined {
  if (!templateId) return undefined;
  return TEMPLATE_BY_ID.get(String(templateId).trim());
}

export function isSelectableStorefrontTemplate(templateId?: string | null): templateId is StorefrontTemplateId {
  const def = getStorefrontTemplateDefinition(templateId);
  return Boolean(def && def.status === 'available');
}

/**
 * Resolves the active storefront template ID strictly from saved settings.
 * Falls back safely to 'current' when unset, unknown, or still marked 'coming_soon'.
 */
export function resolveActiveTemplateId(
  settings?: Partial<SiteSettings> | null
): StorefrontTemplateId {
  const raw = settings?.activeStorefrontTemplateId;
  if (typeof raw === 'string' && isSelectableStorefrontTemplate(raw)) {
    return raw;
  }
  return DEFAULT_STOREFRONT_TEMPLATE_ID;
}

function safeClone<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return value;
  }
}

function resolveDefaultAnnouncementText(liveSettings?: Partial<SiteSettings> | null): string {
  const custom =
    (typeof liveSettings?.announcementBarText === 'string' ? liveSettings.announcementBarText.trim() : '') ||
    (typeof liveSettings?.headerTrustStripText === 'string' ? liveSettings.headerTrustStripText.trim() : '');
  if (custom) return custom;

  const threshold = Number(liveSettings?.freeDeliveryThreshold ?? 0);
  if (Number.isFinite(threshold) && threshold > 0) {
    return `সারা বাংলাদেশে ক্যাশ অন ডেলিভারি • ৳${Math.round(threshold).toLocaleString('en-US')}+ অর্ডারে ফ্রি ডেলিভারি`;
  }
  return 'সারা বাংলাদেশে ক্যাশ অন ডেলিভারি • পণ্য দেখে পেমেন্ট করুন';
}

export function normalizeTemplateHomeSections(
  raw: unknown
): StorefrontTemplateHomeSectionConfig[] {
  const seen = new Set<string>();
  const out: StorefrontTemplateHomeSectionConfig[] = [];

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const id = String((item as any).id || '').trim();
      if (!VALID_HOME_SECTION_IDS.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id: id as StorefrontTemplateHomeSectionId,
        enabled: (item as any).enabled !== false,
      });
    }
  }

  // Append any missing canonical sections so new sections are never lost
  for (const meta of DEFAULT_TEMPLATE_HOME_SECTIONS) {
    if (!seen.has(meta.id)) {
      out.push({ id: meta.id, enabled: true });
    }
  }

  return out;
}

function resolveColorOrFallback(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return normalizeHexColor(trimmed, fallback);
}

/**
 * Extracts a safe, isolated per-template configuration seeded from recommended defaults
 * and live settings. Does not mutate or overwrite any live top-level setting fields.
 */
export function buildDefaultTemplateConfig(
  templateId: StorefrontTemplateId,
  liveSettings?: Partial<SiteSettings> | null
): StorefrontTemplateConfig {
  const recommended = TEMPLATE_RECOMMENDED_DEFAULTS[templateId] || TEMPLATE_RECOMMENDED_DEFAULTS.current;
  const resolvedColors =
    templateId === 'current'
      ? resolveBrandColors(liveSettings || null)
      : recommended.colors;

  const sections = resolveHomepageSections((liveSettings || {}) as SiteSettings);
  const sectionOrder = Array.isArray(sections)
    ? sections
        .filter((s: any) => s && typeof s.id === 'string' && !s.removed)
        .map((s: any) => s.id)
    : [];

  const liveBanners = Array.isArray(liveSettings?.heroBanners)
    ? liveSettings!.heroBanners!
    : [];
  const bannerIds = liveBanners
    .map((b, idx) => (b?.id ? String(b.id) : `hero-${idx}`))
    .filter(Boolean);

  const announcement: StorefrontTemplateAnnouncementConfig = {
    enabled:
      typeof liveSettings?.showAnnouncementBar === 'boolean'
        ? liveSettings.showAnnouncementBar
        : true,
    text: resolveDefaultAnnouncementText(liveSettings),
    bgColor: recommended.announcementBg,
  };

  const heroOptions: StorefrontTemplateHeroOptions = {
    autoplay: true,
    showDots: true,
    selectedBannerIds: bannerIds,
    bannerOrder: bannerIds,
  };

  const productCard: StorefrontTemplateProductCardOptions = {
    showDiscountBadge: true,
    showWishlistHeart: true,
    showBuyNowButton: true,
  };

  const widgets: StorefrontTemplateWidgetOptions = {
    showMobileBottomNav: true,
    showChatButton: true,
  };

  return {
    templateId,
    colors: {
      primary: resolveColorOrFallback(resolvedColors.primary, recommended.colors.primary),
      accent: resolveColorOrFallback(resolvedColors.accent, recommended.colors.accent),
      background: recommended.colors.background,
      headerBg: resolveColorOrFallback(resolvedColors.headerBg, recommended.colors.headerBg),
      footerBg: resolveColorOrFallback(resolvedColors.footerBg, recommended.colors.footerBg),
    },
    announcement,
    heroOptions,
    homeSections: DEFAULT_TEMPLATE_HOME_SECTIONS.map((s) => ({ id: s.id, enabled: true })),
    productCard,
    widgets,
    banner: {
      heroBanners: safeClone(liveBanners),
      ...(liveSettings?.flashSaleBanner
        ? { flashSaleBanner: safeClone(liveSettings.flashSaleBanner) }
        : {}),
      promoGridEnabled:
        typeof liveSettings?.promoGrid?.enabled === 'boolean'
          ? liveSettings.promoGrid.enabled
          : true,
    },
    sectionOrder,
  };
}

function normalizeSingleTemplateConfig(
  templateId: StorefrontTemplateId,
  rawConfig: any,
  liveSettings?: Partial<SiteSettings> | null
): StorefrontTemplateConfig {
  const fallback = buildDefaultTemplateConfig(templateId, liveSettings);
  if (!rawConfig || typeof rawConfig !== 'object') {
    return fallback;
  }

  const rawColors =
    rawConfig.colors && typeof rawConfig.colors === 'object' ? rawConfig.colors : {};
  const rawAnnouncement =
    rawConfig.announcement && typeof rawConfig.announcement === 'object'
      ? rawConfig.announcement
      : {};
  const rawHero =
    rawConfig.heroOptions && typeof rawConfig.heroOptions === 'object'
      ? rawConfig.heroOptions
      : {};
  const rawCard =
    rawConfig.productCard && typeof rawConfig.productCard === 'object'
      ? rawConfig.productCard
      : {};
  const rawWidgets =
    rawConfig.widgets && typeof rawConfig.widgets === 'object' ? rawConfig.widgets : {};
  const rawBanner =
    rawConfig.banner && typeof rawConfig.banner === 'object' ? rawConfig.banner : {};

  const resolvedPrimary = resolveColorOrFallback(rawColors.primary, fallback.colors.primary);
  const resolvedAccent = resolveColorOrFallback(rawColors.accent, fallback.colors.accent);
  const resolvedHeaderBg = resolveColorOrFallback(rawColors.headerBg, fallback.colors.headerBg);
  const resolvedFooterBg = resolveColorOrFallback(rawColors.footerBg, fallback.colors.footerBg);
  const resolvedAnnouncementBg = resolveColorOrFallback(
    rawAnnouncement.bgColor,
    fallback.announcement?.bgColor || TEMPLATE_RECOMMENDED_DEFAULTS[templateId].announcementBg
  );

  // Repair legacy 'current' template color leaks (#F2A007 orange, #FFFFFF footer, old #6E2642 maroon bar)
  const isSv = templateId === 'softvally';
  const finalPrimary =
    isSv && (resolvedPrimary === '#F2A007' || resolvedPrimary === '#0F766E')
      ? TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.primary
      : resolvedPrimary;
  const finalAccent =
    isSv && (resolvedAccent === '#F2A007' || resolvedAccent === '#0F766E')
      ? TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.accent
      : resolvedAccent;
  const finalHeaderBg =
    isSv && resolvedHeaderBg === '#FFFFFF'
      ? TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.headerBg
      : resolvedHeaderBg;
  const finalFooterBg =
    isSv && (resolvedFooterBg === '#FFFFFF' || resolvedFooterBg === '#FAF6F0')
      ? TEMPLATE_RECOMMENDED_DEFAULTS.softvally.colors.footerBg
      : resolvedFooterBg;
  const finalAnnouncementBg =
    isSv && (resolvedAnnouncementBg === '#6E2642' || resolvedAnnouncementBg === '#0F766E')
      ? TEMPLATE_RECOMMENDED_DEFAULTS.softvally.announcementBg
      : resolvedAnnouncementBg;

  return {
    templateId,
    colors: {
      primary: finalPrimary,
      accent: finalAccent,
      background: resolveColorOrFallback(
        rawColors.background,
        fallback.colors.background || TEMPLATE_RECOMMENDED_DEFAULTS[templateId].colors.background
      ),
      headerBg: finalHeaderBg,
      footerBg: finalFooterBg,
    },
    announcement: {
      enabled:
        typeof rawAnnouncement.enabled === 'boolean'
          ? rawAnnouncement.enabled
          : Boolean(fallback.announcement?.enabled ?? true),
      text:
        typeof rawAnnouncement.text === 'string' && rawAnnouncement.text.trim()
          ? rawAnnouncement.text.trim()
          : fallback.announcement?.text || resolveDefaultAnnouncementText(liveSettings),
      bgColor: finalAnnouncementBg,
    },
    heroOptions: {
      autoplay:
        typeof rawHero.autoplay === 'boolean'
          ? rawHero.autoplay
          : Boolean(fallback.heroOptions?.autoplay ?? true),
      showDots:
        typeof rawHero.showDots === 'boolean'
          ? rawHero.showDots
          : Boolean(fallback.heroOptions?.showDots ?? true),
      ...(Array.isArray(rawHero.selectedBannerIds)
        ? {
            selectedBannerIds: rawHero.selectedBannerIds.filter(
              (id: any): id is string => typeof id === 'string' && Boolean(id.trim())
            ),
          }
        : fallback.heroOptions?.selectedBannerIds
          ? { selectedBannerIds: [...fallback.heroOptions.selectedBannerIds] }
          : {}),
      ...(Array.isArray(rawHero.bannerOrder)
        ? {
            bannerOrder: rawHero.bannerOrder.filter(
              (id: any): id is string => typeof id === 'string' && Boolean(id.trim())
            ),
          }
        : fallback.heroOptions?.bannerOrder
          ? { bannerOrder: [...fallback.heroOptions.bannerOrder] }
          : {}),
    },
    homeSections: normalizeTemplateHomeSections(rawConfig.homeSections),
    productCard: {
      showDiscountBadge:
        typeof rawCard.showDiscountBadge === 'boolean'
          ? rawCard.showDiscountBadge
          : true,
      showWishlistHeart:
        typeof rawCard.showWishlistHeart === 'boolean'
          ? rawCard.showWishlistHeart
          : true,
      showBuyNowButton:
        typeof rawCard.showBuyNowButton === 'boolean'
          ? rawCard.showBuyNowButton
          : true,
    },
    widgets: {
      showMobileBottomNav:
        typeof rawWidgets.showMobileBottomNav === 'boolean'
          ? rawWidgets.showMobileBottomNav
          : true,
      showChatButton:
        typeof rawWidgets.showChatButton === 'boolean'
          ? rawWidgets.showChatButton
          : true,
    },
    banner: {
      heroBanners: Array.isArray(rawBanner.heroBanners)
        ? safeClone(rawBanner.heroBanners)
        : fallback.banner.heroBanners,
      ...(rawBanner.flashSaleBanner && typeof rawBanner.flashSaleBanner === 'object'
        ? { flashSaleBanner: safeClone(rawBanner.flashSaleBanner) }
        : fallback.banner.flashSaleBanner
          ? { flashSaleBanner: fallback.banner.flashSaleBanner }
          : {}),
      promoGridEnabled:
        typeof rawBanner.promoGridEnabled === 'boolean'
          ? rawBanner.promoGridEnabled
          : fallback.banner.promoGridEnabled,
    },
    sectionOrder: Array.isArray(rawConfig.sectionOrder)
      ? rawConfig.sectionOrder.filter((id: any): id is string => typeof id === 'string' && Boolean(id.trim()))
      : fallback.sectionOrder,
    ...(typeof rawConfig.updatedAt === 'string' && rawConfig.updatedAt.trim()
      ? { updatedAt: rawConfig.updatedAt.trim() }
      : {}),
  };
}

/**
 * Ensures every registered template ID has its own isolated settings object
 * without overwriting previously customized values of any other template.
 */
export function resolveTemplateSettingsMap(
  settings?: Partial<SiteSettings> | null
): StorefrontTemplatesMap {
  const rawMap =
    settings?.storefrontTemplateSettings && typeof settings.storefrontTemplateSettings === 'object'
      ? settings.storefrontTemplateSettings
      : {};

  const out: StorefrontTemplatesMap = {};
  for (const def of STOREFRONT_TEMPLATE_REGISTRY) {
    out[def.id] = normalizeSingleTemplateConfig(def.id, (rawMap as Record<string, any>)[def.id], settings);
  }
  return out;
}

export function resolveSingleTemplateConfig(
  settings: Partial<SiteSettings> | null | undefined,
  templateId: StorefrontTemplateId
): StorefrontTemplateConfig {
  const map = resolveTemplateSettingsMap(settings);
  return map[templateId] || buildDefaultTemplateConfig(templateId, settings);
}

/**
 * Updates settings for one template ID without touching any other template's config.
 */
export function updateSingleTemplateSettings(
  settings: Partial<SiteSettings>,
  templateId: StorefrontTemplateId,
  patch: Partial<Omit<StorefrontTemplateConfig, 'templateId'>>
): StorefrontTemplatesMap {
  const currentMap = resolveTemplateSettingsMap(settings);
  const existing = currentMap[templateId] || buildDefaultTemplateConfig(templateId, settings);
  const merged = normalizeSingleTemplateConfig(
    templateId,
    {
      ...existing,
      ...patch,
      colors: patch.colors ? { ...existing.colors, ...patch.colors } : { ...existing.colors },
      announcement: patch.announcement
        ? { ...existing.announcement, ...patch.announcement }
        : existing.announcement,
      heroOptions: patch.heroOptions
        ? { ...existing.heroOptions, ...patch.heroOptions }
        : existing.heroOptions,
      homeSections: patch.homeSections ? patch.homeSections : existing.homeSections,
      productCard: patch.productCard
        ? { ...existing.productCard, ...patch.productCard }
        : existing.productCard,
      widgets: patch.widgets
        ? { ...existing.widgets, ...patch.widgets }
        : existing.widgets,
      banner: patch.banner ? { ...existing.banner, ...patch.banner } : safeClone(existing.banner),
      sectionOrder: Array.isArray(patch.sectionOrder)
        ? [...patch.sectionOrder]
        : [...existing.sectionOrder],
      updatedAt: new Date().toISOString(),
    },
    settings
  );

  return {
    ...currentMap,
    [templateId]: merged,
  };
}

/**
 * Builds the minimal settings patch to switch the active storefront template.
 * Returns null if the requested template is unknown or not yet available.
 */
export function buildTemplateSwitchPatch(
  currentSettings: Partial<SiteSettings>,
  nextTemplateId: string
): Pick<SiteSettings, 'activeStorefrontTemplateId' | 'storefrontTemplateSettings'> | null {
  if (!isSelectableStorefrontTemplate(nextTemplateId)) {
    return null;
  }
  return {
    activeStorefrontTemplateId: nextTemplateId,
    storefrontTemplateSettings: resolveTemplateSettingsMap(currentSettings),
  };
}

/**
 * Builds an isolated patch saving edits for a single template ID only.
 */
export function buildTemplateEditSavePatch(
  currentSettings: Partial<SiteSettings>,
  templateId: StorefrontTemplateId,
  nextConfig: StorefrontTemplateConfig
): Pick<SiteSettings, 'storefrontTemplateSettings'> {
  return {
    storefrontTemplateSettings: updateSingleTemplateSettings(currentSettings, templateId, nextConfig),
  };
}

/**
 * Builds a patch that resets ONLY the specified template back to its defaults,
 * leaving all other templates and live store data untouched.
 */
export function buildTemplateResetPatch(
  currentSettings: Partial<SiteSettings>,
  templateId: StorefrontTemplateId
): Pick<SiteSettings, 'storefrontTemplateSettings'> {
  const currentMap = resolveTemplateSettingsMap(currentSettings);
  const resetEntry = buildDefaultTemplateConfig(templateId, currentSettings);
  return {
    storefrontTemplateSettings: {
      ...currentMap,
      [templateId]: {
        ...resetEntry,
        updatedAt: new Date().toISOString(),
      },
    },
  };
}

/**
 * Orders and filters live hero banners strictly according to template heroOptions.
 * Falls back cleanly to all live banners if no selection was explicitly narrowed.
 */
export function applyHeroOptionsToBanners(
  liveBanners: HeroBannerItem[] | undefined,
  heroOptions?: StorefrontTemplateHeroOptions
): HeroBannerItem[] {
  const list = Array.isArray(liveBanners) ? liveBanners : [];
  if (list.length === 0) return [];
  if (!heroOptions) return list;

  const keyed = list.map((b, idx) => ({
    id: b?.id ? String(b.id) : `hero-${idx}`,
    banner: b,
  }));

  const hasExplicitSelection = Array.isArray(heroOptions.selectedBannerIds);
  const selectedSet = hasExplicitSelection
    ? new Set(heroOptions.selectedBannerIds!)
    : null;

  const orderIndex = new Map<string, number>();
  if (Array.isArray(heroOptions.bannerOrder)) {
    heroOptions.bannerOrder.forEach((id, idx) => orderIndex.set(id, idx));
  }

  return keyed
    .filter((entry) => (!selectedSet ? true : selectedSet.has(entry.id)))
    .sort((a, b) => {
      const idxA = orderIndex.has(a.id) ? orderIndex.get(a.id)! : 9999;
      const idxB = orderIndex.has(b.id) ? orderIndex.get(b.id)! : 9999;
      return idxA - idxB;
    })
    .map((entry) => entry.banner);
}

/**
 * Produces an effective read-only SiteSettings view for storefront rendering or preview
 * without mutating the underlying live settings document.
 */
export function applyTemplateConfigToSettings(
  liveSettings: SiteSettings,
  templateId: StorefrontTemplateId,
  config?: StorefrontTemplateConfig | null
): SiteSettings {
  if (!config) return liveSettings;
  const recommended = TEMPLATE_RECOMMENDED_DEFAULTS[templateId] || TEMPLATE_RECOMMENDED_DEFAULTS.current;
  const filteredBanners = applyHeroOptionsToBanners(liveSettings.heroBanners, config.heroOptions);

  return {
    ...liveSettings,
    activeStorefrontTemplateId: templateId,
    brandColors: {
      ...(liveSettings.brandColors || {}),
      primary: config.colors.primary || recommended.colors.primary,
      accent: config.colors.accent || recommended.colors.accent,
      headerBg: config.colors.headerBg || recommended.colors.headerBg,
      footerBg: config.colors.footerBg || recommended.colors.footerBg,
    },
    ...(config.announcement
      ? {
          showAnnouncementBar: config.announcement.enabled,
          announcementBarText: config.announcement.text,
        }
      : {}),
    heroBanners: filteredBanners,
    heroAutoplay: config.heroOptions?.autoplay ?? liveSettings.heroAutoplay ?? true,
    heroShowDots: config.heroOptions?.showDots ?? liveSettings.heroShowDots ?? true,
  };
}

function darkenHexSimple(hex: string, factor = 0.14): string {
  const clean = normalizeHexColor(hex, '#BE3E6D').slice(1);
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - factor)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - factor)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - factor)));
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
    .toString(16)
    .padStart(2, '0')}`.toUpperCase();
}

/**
 * Generates minimal scoped CSS variables for the active storefront template root.
 * Strictly validates hex values so untrusted strings can never break CSS.
 */
export function buildTemplateScopedCss(
  templateId: StorefrontTemplateId,
  config?: StorefrontTemplateConfig | null
): string {
  if (!config) return '';
  const defaults = TEMPLATE_RECOMMENDED_DEFAULTS[templateId] || TEMPLATE_RECOMMENDED_DEFAULTS.current;
  const accent = normalizeHexColor(config.colors.accent || config.colors.primary, defaults.colors.accent);
  const accentHover = darkenHexSimple(accent, 0.14);
  const bg = normalizeHexColor(config.colors.background, defaults.colors.background);
  const headerBg = normalizeHexColor(config.colors.headerBg, defaults.colors.headerBg);
  const footerBg = normalizeHexColor(config.colors.footerBg, defaults.colors.footerBg);
  const announcementBg = normalizeHexColor(config.announcement?.bgColor, defaults.announcementBg);

  if (templateId === 'softvally') {
    return `[data-storefront-template="softvally"] {
  --sv-accent: ${accent};
  --sv-accent-hover: ${accentHover};
  --sv-bg: ${bg};
  --sv-header-bg: ${headerBg};
  --sv-footer-bg: ${footerBg};
  --sv-announcement-bg: ${announcementBg};
  background: ${bg} !important;
}`;
  }

  return `[data-storefront-template="current"] {
  --tpl-bg: ${bg};
  --tpl-header-bg: ${headerBg};
  --tpl-footer-bg: ${footerBg};
  --tpl-announcement-bg: ${announcementBg};
  background-color: ${bg};
}
[data-storefront-template="current"] header[data-header-style] {
  background-color: ${headerBg};
}
[data-storefront-template="current"] footer[data-storefront-footer="true"] {
  background-color: ${footerBg};
}`;
}

