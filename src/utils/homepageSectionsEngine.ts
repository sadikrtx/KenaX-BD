import type {
  SiteSettings,
  FlashSaleBannerSettings,
  Category,
  HomeProductTabSection,
} from '../types/index.ts';
import { DEFAULT_FLASH_SALE_BANNER } from '../data/defaultPolicies.ts';
import { normalizeMidPromoBanner } from './midPromoBannerEngine.ts';
import { toBanglaDigits } from './formatters.ts';

export type HomepageSectionKind =
  | 'hero'
  | 'top_offer_bar'
  | 'promo_grid'
  | 'product_slider'
  | 'slider_1'
  | 'mid_promo'
  | 'slider_2'
  | 'trust_strip'
  | 'recently_viewed'
  | 'category_grid'
  | 'custom_banner'
  | 'custom_slider'
  | 'image_text';

export type ProductSliderSourceMode =
  | 'categories'
  | 'auto_rule'
  | 'manual'
  | 'all';

export type ProductSliderAutoRule =
  | 'popular'
  | 'trending'
  | 'best_sales'
  | 'hot_deals'
  | 'newest';

export interface HomepageProductSliderConfig {
  sourceMode: ProductSliderSourceMode;
  categoryNames?: string[];
  autoRule?: ProductSliderAutoRule;
  productIds?: string[];
  limit: number;
}

export interface HomepageCustomImageTextData {
  title: string;
  body: string;
  image: string;
  imageSide: 'left' | 'right';
  buttonText: string;
  buttonLink: string;
}

export interface HomepageCustomCategoryGridData {
  title: string;
  displayStyle: 'box' | 'circle' | 'icon';
}

export interface HomepageCustomSliderData {
  title: string;
  categoryFilter: string;
  sortBy: 'popular' | 'newest' | 'discount';
  limit: number;
}

export interface HomepageSectionConfig {
  id: string;
  kind: HomepageSectionKind;
  nameBn: string;
  enabled: boolean;
  removed?: boolean;
  productSlider?: HomepageProductSliderConfig;
  customBanner?: FlashSaleBannerSettings;
  customImageText?: HomepageCustomImageTextData;
  customCategoryGrid?: HomepageCustomCategoryGridData;
  customSlider?: HomepageCustomSliderData;
}

export type MidPromoBannerRecord = FlashSaleBannerSettings & {
  id: string;
};

export interface HomepageLibraryItem {
  libraryKey: 'hero' | 'product_slider' | 'promo_grid' | 'banner';
  labelBn: string;
  kind: HomepageSectionKind;
}

export const HOMEPAGE_SECTION_LIBRARY: HomepageLibraryItem[] = [
  { libraryKey: 'hero', labelBn: 'স্লাইড ব্যানার', kind: 'hero' },
  { libraryKey: 'product_slider', labelBn: 'পণ্য স্লাইডার', kind: 'product_slider' },
  { libraryKey: 'promo_grid', labelBn: 'প্রোমো গ্রিড', kind: 'promo_grid' },
  { libraryKey: 'banner', labelBn: 'ব্যানার', kind: 'custom_banner' },
];

export function resolveUnifiedTrustStripEnabled(settings?: Partial<SiteSettings> | null): boolean {
  if (!settings) return true;
  if (typeof settings.showHeaderTrustStrip === 'boolean') {
    return settings.showHeaderTrustStrip;
  }
  if (typeof settings.showTrustBadgesStrip === 'boolean') {
    return settings.showTrustBadgesStrip;
  }
  return true;
}

/**
 * Finds the store's actual Fashion category name when categories are available.
 * - If an explicit `categories` array is provided and contains no fashion category, returns `null`
 *   so migration falls back cleanly to `manual` (empty selection) instead of an invalid category.
 * - If `categories` is omitted (e.g. early sanitization before category state hydrates), uses `'Fashion & Clothing'`.
 */
export function findFashionCategoryName(categories?: Category[] | null): string | null {
  if (!Array.isArray(categories)) {
    return 'Fashion & Clothing';
  }
  if (categories.length === 0) {
    return null;
  }
  const match = categories.find((cat) => {
    const name = String(cat?.name || '').toLowerCase();
    const bn = String((cat as Category & { banglaName?: string })?.banglaName || '').toLowerCase();
    const slug = String(cat?.slug || '').toLowerCase();
    return (
      name.includes('fashion') ||
      name.includes('clothing') ||
      bn.includes('ফ্যাশন') ||
      bn.includes('পোশাক') ||
      slug.includes('fashion')
    );
  });
  return match?.name || null;
}

export function normalizeProductSliderConfig(
  raw?: Partial<HomepageProductSliderConfig> | null,
  legacyCustom?: Partial<HomepageCustomSliderData> | null
): HomepageProductSliderConfig {
  const limitRaw = Number(raw?.limit ?? legacyCustom?.limit ?? 12);
  const limit = Number.isFinite(limitRaw) ? Math.min(30, Math.max(1, Math.round(limitRaw))) : 12;

  if (raw && typeof raw === 'object' && raw.sourceMode) {
    const mode = raw.sourceMode;
    if (mode === 'categories') {
      const categoryNames = Array.isArray(raw.categoryNames)
        ? raw.categoryNames.map((c) => String(c || '').trim()).filter(Boolean)
        : [];
      return {
        sourceMode: 'categories',
        categoryNames,
        limit,
      };
    }
    if (mode === 'manual') {
      const productIds = Array.isArray(raw.productIds)
        ? raw.productIds.map((id) => String(id || '').trim()).filter(Boolean)
        : [];
      return {
        sourceMode: 'manual',
        productIds,
        limit,
      };
    }
    if (mode === 'all') {
      return {
        sourceMode: 'all',
        limit,
      };
    }
    const validRules: ProductSliderAutoRule[] = [
      'popular',
      'trending',
      'best_sales',
      'hot_deals',
      'newest',
    ];
    const autoRule: ProductSliderAutoRule = validRules.includes(raw.autoRule as ProductSliderAutoRule)
      ? (raw.autoRule as ProductSliderAutoRule)
      : 'popular';
    return {
      sourceMode: 'auto_rule',
      autoRule,
      limit,
    };
  }

  if (legacyCustom && typeof legacyCustom === 'object') {
    const filter = String(legacyCustom.categoryFilter || '').trim();
    if (filter && filter.toLowerCase() !== 'all') {
      return {
        sourceMode: 'categories',
        categoryNames: [filter],
        limit,
      };
    }
    const autoRule: ProductSliderAutoRule =
      legacyCustom.sortBy === 'newest'
        ? 'newest'
        : legacyCustom.sortBy === 'discount'
        ? 'hot_deals'
        : 'popular';
    return {
      sourceMode: 'auto_rule',
      autoRule,
      limit,
    };
  }

  return {
    sourceMode: 'auto_rule',
    autoRule: 'popular',
    limit,
  };
}

function convertLegacyTabSectionToSlider(
  tab: HomeProductTabSection,
  parentEnabled: boolean,
  categories?: Category[] | null
): HomepageSectionConfig {
  const idLower = String(tab.id || '').toLowerCase();
  const cleanName = String(tab.nameBn || '').trim() || 'পণ্য স্লাইডার';
  const enabled = parentEnabled && tab.enabled !== false;

  let productSlider: HomepageProductSliderConfig;
  switch (tab.sourceType) {
    case 'manual':
      productSlider = {
        sourceMode: 'manual',
        productIds: Array.isArray(tab.productIds) ? [...tab.productIds] : [],
        limit: 12,
      };
      break;
    case 'category': {
      const val = String(tab.sourceValue || '').trim();
      const matchedCat =
        val && (!Array.isArray(categories) || categories.length === 0 || categories.some((c) => c.name === val))
          ? val
          : idLower === 'fashion'
          ? findFashionCategoryName(categories)
          : val || null;
      productSlider = matchedCat
        ? { sourceMode: 'categories', categoryNames: [matchedCat], limit: 12 }
        : { sourceMode: 'manual', productIds: [], limit: 12 };
      break;
    }
    case 'auto_trending':
      productSlider = { sourceMode: 'auto_rule', autoRule: 'trending', limit: 12 };
      break;
    case 'auto_best_sales':
      productSlider = { sourceMode: 'auto_rule', autoRule: 'best_sales', limit: 12 };
      break;
    case 'auto_hot_deals':
      productSlider = { sourceMode: 'auto_rule', autoRule: 'hot_deals', limit: 12 };
      break;
    case 'auto_popular':
    default:
      productSlider = { sourceMode: 'auto_rule', autoRule: 'popular', limit: 12 };
      break;
  }

  const normalizedId =
    idLower === 'popular'
      ? 'sec-slider-popular'
      : idLower === 'trending'
      ? 'sec-slider-trending'
      : idLower === 'fashion'
      ? 'sec-slider-fashion'
      : idLower === 'best-sales'
      ? 'sec-slider-best-sales'
      : idLower === 'hot-deals'
      ? 'sec-slider-hot-deals'
      : `sec-slider-${idLower.replace(/[^a-z0-9_-]/g, '') || Date.now()}`;

  return {
    id: normalizedId,
    kind: 'product_slider',
    nameBn: cleanName,
    enabled,
    productSlider,
  };
}

function buildMigratedSlider1Sections(
  settings: Partial<SiteSettings>,
  parentEnabled: boolean,
  categories?: Category[] | null
): HomepageSectionConfig[] {
  const sec1 = settings.homeSliderSections?.section1;
  if (Array.isArray(sec1?.tabSections) && sec1.tabSections.length > 0) {
    return sec1.tabSections
      .filter((t): t is HomeProductTabSection => Boolean(t && typeof t === 'object' && t.id))
      .map((t) => convertLegacyTabSectionToSlider(t, parentEnabled, categories));
  }

  const hiddenSet = new Set((sec1?.hiddenTabs || []).map((id) => String(id || '').toLowerCase()));
  const labels = sec1?.tabLabels || {};
  const fashionCategory = findFashionCategoryName(categories);

  const pickLabel = (key: string, defaultEn: string, defaultBn: string) => {
    const raw = String(labels[key] || '').trim();
    if (!raw || raw.toLowerCase() === defaultEn.toLowerCase()) return defaultBn;
    return raw;
  };

  return [
    {
      id: 'sec-slider-popular',
      kind: 'product_slider',
      nameBn: pickLabel('popular', 'Popular', 'পপুলার'),
      enabled: parentEnabled && !hiddenSet.has('popular'),
      productSlider: {
        sourceMode: 'auto_rule',
        autoRule: 'popular',
        limit: 12,
      },
    },
    {
      id: 'sec-slider-trending',
      kind: 'product_slider',
      nameBn: pickLabel('trending', 'Trending', 'ট্রেন্ডিং'),
      enabled: parentEnabled && !hiddenSet.has('trending'),
      productSlider: {
        sourceMode: 'auto_rule',
        autoRule: 'trending',
        limit: 12,
      },
    },
    {
      id: 'sec-slider-fashion',
      kind: 'product_slider',
      nameBn: pickLabel('fashion', 'Fashion', 'ফ্যাশন'),
      enabled: parentEnabled && !hiddenSet.has('fashion'),
      productSlider: fashionCategory
        ? {
            sourceMode: 'categories',
            categoryNames: [fashionCategory],
            limit: 12,
          }
        : {
            sourceMode: 'manual',
            productIds: [],
            limit: 12,
          },
    },
  ];
}

function buildMigratedSlider2Sections(
  settings: Partial<SiteSettings>,
  parentEnabled: boolean,
  categories?: Category[] | null
): HomepageSectionConfig[] {
  const sec2 = settings.homeSliderSections?.section2;
  if (Array.isArray(sec2?.tabSections) && sec2.tabSections.length > 0) {
    return sec2.tabSections
      .filter((t): t is HomeProductTabSection => Boolean(t && typeof t === 'object' && t.id))
      .map((t) => convertLegacyTabSectionToSlider(t, parentEnabled, categories));
  }

  const hiddenSet = new Set((sec2?.hiddenTabs || []).map((id) => String(id || '').toLowerCase()));
  const labels = sec2?.tabLabels || {};

  const pickLabel = (key: string, defaultEn: string, defaultBn: string) => {
    const raw = String(labels[key] || '').trim();
    if (!raw || raw.toLowerCase() === defaultEn.toLowerCase()) return defaultBn;
    return raw;
  };

  return [
    {
      id: 'sec-slider-best-sales',
      kind: 'product_slider',
      nameBn: pickLabel('best-sales', 'Best Sales', 'বেস্ট সেলস'),
      enabled: parentEnabled && !hiddenSet.has('best-sales'),
      productSlider: {
        sourceMode: 'auto_rule',
        autoRule: 'best_sales',
        limit: 12,
      },
    },
    {
      id: 'sec-slider-hot-deals',
      kind: 'product_slider',
      nameBn: pickLabel('hot-deals', 'Hot Deals', 'হট ডিল'),
      enabled: parentEnabled && !hiddenSet.has('hot-deals'),
      productSlider: {
        sourceMode: 'auto_rule',
        autoRule: 'hot_deals',
        limit: 12,
      },
    },
  ];
}

export function buildDefaultHomepageSections(
  settings?: Partial<SiteSettings> | null,
  categories?: Category[] | null
): HomepageSectionConfig[] {
  const s = settings || {};
  const trustEnabled = resolveUnifiedTrustStripEnabled(s);
  const slider1Enabled = s.homeSliderSections?.section1?.enabled !== false;
  const slider2Enabled = s.homeSliderSections?.section2?.enabled !== false;

  return [
    {
      id: 'sec-hero',
      kind: 'hero',
      nameBn: 'স্লাইড ব্যানার',
      enabled: (s as any).heroSectionEnabled !== false,
    },
    {
      id: 'sec-top-offer-bar',
      kind: 'top_offer_bar',
      nameBn: 'টপ অফার বার',
      enabled: s.announcementBarEnabled !== false,
    },
    {
      id: 'sec-promo-grid',
      kind: 'promo_grid',
      nameBn: 'প্রোমো গ্রিড',
      enabled: s.promoGrid?.enabled !== false,
    },
    ...buildMigratedSlider1Sections(s, slider1Enabled, categories),
    {
      id: 'sec-mid-promo',
      kind: 'mid_promo',
      nameBn: 'মিড প্রোমো ব্যানার',
      enabled: s.flashSaleBanner?.enabled !== false,
    },
    ...buildMigratedSlider2Sections(s, slider2Enabled, categories),
    {
      id: 'sec-trust-strip',
      kind: 'trust_strip',
      nameBn: 'ট্রাস্ট ব্যাজ স্ট্রিপ',
      enabled: trustEnabled,
    },
    {
      id: 'sec-recently-viewed',
      kind: 'recently_viewed',
      nameBn: 'সম্প্রতি দেখা পণ্য',
      enabled: s.homeSliderSections?.showRecentlyViewedOnHome !== false,
    },
  ];
}

/**
 * Single source of truth for `হোমপেজ`, `সেকশন`, and the live storefront.
 * - Migrates legacy `slider_1` (`পপুলার`, `ট্রেন্ডিং`, `ফ্যাশন`) and `slider_2` (`বেস্ট সেলস`, `হট ডিল`)
 *   in-place into independent `product_slider` sections, preserving order and on/off states.
 * - Upgrades legacy `custom_slider` records in-place into `product_slider`.
 * - Preserves every section's custom `nameBn` verbatim so `হোমপেজ`, `সেকশন`, and storefront NEVER drift.
 */
export function resolveHomepageSections(
  settings?: Partial<SiteSettings> | null,
  categories?: Category[] | null
): HomepageSectionConfig[] {
  const s = settings || {};
  const defaults = buildDefaultHomepageSections(s, categories);
  const rawList = Array.isArray((s as any).homepageSections)
    ? ((s as any).homepageSections as HomepageSectionConfig[])
    : null;

  if (!rawList || rawList.length === 0) {
    return defaults;
  }

  const trustEnabled = resolveUnifiedTrustStripEnabled(s);
  const synced: HomepageSectionConfig[] = [];
  const seenIds = new Set<string>();

  const pushUnique = (sec: HomepageSectionConfig) => {
    if (!sec.id) return;
    if (seenIds.has(sec.id)) return;
    seenIds.add(sec.id);
    synced.push(sec);
  };

  for (const item of rawList) {
    if (!item || typeof item !== 'object' || !item.id || !item.kind) continue;

    // Migrate legacy slider_1 in-place into its independent product_slider sections
    if (item.kind === 'slider_1') {
      const parentEnabled =
        typeof s.homeSliderSections?.section1?.enabled === 'boolean'
          ? s.homeSliderSections.section1.enabled
          : item.enabled !== false;
      const migrated = buildMigratedSlider1Sections(s, parentEnabled, categories);
      for (const m of migrated) {
        pushUnique(item.removed ? { ...m, removed: true } : { ...m });
      }
      continue;
    }

    // Migrate legacy slider_2 in-place into its independent product_slider sections
    if (item.kind === 'slider_2') {
      const parentEnabled =
        typeof s.homeSliderSections?.section2?.enabled === 'boolean'
          ? s.homeSliderSections.section2.enabled
          : item.enabled !== false;
      const migrated = buildMigratedSlider2Sections(s, parentEnabled, categories);
      for (const m of migrated) {
        pushUnique(item.removed ? { ...m, removed: true } : { ...m });
      }
      continue;
    }

    // Upgrade legacy custom_slider in-place into product_slider
    if (item.kind === 'custom_slider' || item.kind === 'product_slider') {
      const cleanName =
        String(item.nameBn || item.customSlider?.title || '').trim() || 'পণ্য স্লাইডার';
      pushUnique({
        ...item,
        kind: 'product_slider',
        nameBn: cleanName,
        enabled: item.enabled !== false,
        productSlider: normalizeProductSliderConfig(item.productSlider, item.customSlider),
      });
      continue;
    }

    const copy: HomepageSectionConfig = { ...item };
    const existingName = String(copy.nameBn || '').trim();

    switch (copy.kind) {
      case 'hero':
        copy.nameBn = existingName || 'স্লাইড ব্যানার';
        if (copy.id === 'sec-hero') {
          copy.enabled =
            typeof (s as any).heroSectionEnabled === 'boolean'
              ? (s as any).heroSectionEnabled
              : copy.enabled !== false;
        }
        break;
      case 'top_offer_bar':
        copy.nameBn = existingName || 'টপ অফার বার';
        copy.enabled = s.announcementBarEnabled !== false;
        break;
      case 'promo_grid':
        copy.nameBn = existingName || 'প্রোমো গ্রিড';
        if (copy.id === 'sec-promo-grid') {
          copy.enabled =
            typeof s.promoGrid?.enabled === 'boolean'
              ? s.promoGrid.enabled
              : copy.enabled !== false;
        }
        break;
      case 'mid_promo':
        copy.nameBn = existingName || 'মিড প্রোমো ব্যানার';
        if (copy.id === 'sec-mid-promo') {
          copy.enabled =
            typeof s.flashSaleBanner?.enabled === 'boolean'
              ? s.flashSaleBanner.enabled
              : copy.enabled !== false;
        }
        break;
      case 'trust_strip':
        copy.nameBn = existingName || 'ট্রাস্ট ব্যাজ স্ট্রিপ';
        copy.enabled = trustEnabled;
        break;
      case 'recently_viewed':
        copy.nameBn = existingName || 'সম্প্রতি দেখা পণ্য';
        copy.enabled =
          typeof s.homeSliderSections?.showRecentlyViewedOnHome === 'boolean'
            ? s.homeSliderSections.showRecentlyViewedOnHome
            : copy.enabled !== false;
        break;
      default:
        copy.nameBn = existingName || 'সেকশন';
        break;
    }

    pushUnique(copy);
  }

  // Ensure any missing non-slider core section exists (never re-add user-deleted product_slider sections)
  for (const def of defaults) {
    if (def.kind === 'product_slider') continue;
    if (!seenIds.has(def.id)) {
      pushUnique(def);
    }
  }

  return synced;
}

/**
 * Creates a brand-new section record from the unified section-type picker
 * so both `হোমপেজ` and `সেকশন` produce identical records.
 */
export function createNewHomepageSection(
  libraryKey: HomepageLibraryItem['libraryKey'],
  existingSections: HomepageSectionConfig[],
  settings: Partial<SiteSettings>
): HomepageSectionConfig {
  const newId = `sec-${libraryKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  if (libraryKey === 'product_slider') {
    const existingNames = new Set(
      existingSections.map((s) => String(s.nameBn || '').trim())
    );
    let num = 3;
    while (existingNames.has(`স্লাইডার ${toBanglaDigits(num)}`)) {
      num += 1;
    }
    const nameBn = `স্লাইডার ${toBanglaDigits(num)}`;
    return {
      id: newId,
      kind: 'product_slider',
      nameBn,
      enabled: true,
      productSlider: {
        sourceMode: 'auto_rule',
        autoRule: 'popular',
        limit: 12,
      },
    };
  }

  if (libraryKey === 'banner') {
    const bannerCount = existingSections.filter(
      (s) => !s.removed && (s.kind === 'custom_banner' || s.kind === 'mid_promo')
    ).length;
    return {
      id: newId,
      kind: 'custom_banner',
      nameBn: bannerCount > 0 ? `ব্যানার ${toBanglaDigits(bannerCount + 1)}` : 'ব্যানার',
      enabled: true,
      customBanner: normalizeMidPromoBanner(
        settings.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
      ),
    };
  }

  if (libraryKey === 'promo_grid') {
    return {
      id: newId,
      kind: 'promo_grid',
      nameBn: 'প্রোমো গ্রিড',
      enabled: true,
    };
  }

  return {
    id: newId,
    kind: 'hero',
    nameBn: 'স্লাইড ব্যানার',
    enabled: true,
  };
}

/**
 * Duplicates a section immediately below itself in `homepageSections`.
 */
export function duplicateHomepageSection(
  allSections: HomepageSectionConfig[],
  targetId: string
): { nextSections: HomepageSectionConfig[]; clonedSection: HomepageSectionConfig | null } {
  const idx = allSections.findIndex((s) => s.id === targetId);
  if (idx < 0) return { nextSections: allSections, clonedSection: null };
  const original = allSections[idx];
  const cloned: HomepageSectionConfig = {
    ...original,
    id: `${original.id}-copy-${Date.now()}`,
    nameBn: `${original.nameBn} (কপি)`,
    removed: false,
  };
  if (original.productSlider) {
    cloned.productSlider = {
      ...original.productSlider,
      ...(original.productSlider.categoryNames
        ? { categoryNames: [...original.productSlider.categoryNames] }
        : {}),
      ...(original.productSlider.productIds
        ? { productIds: [...original.productSlider.productIds] }
        : {}),
    };
  }
  if (original.customBanner) {
    cloned.customBanner = { ...original.customBanner };
  }
  if (original.customImageText) {
    cloned.customImageText = { ...original.customImageText };
  }
  if (original.customCategoryGrid) {
    cloned.customCategoryGrid = { ...original.customCategoryGrid };
  }
  const nextSections = [...allSections];
  nextSections.splice(idx + 1, 0, cloned);
  return { nextSections, clonedSection: cloned };
}

/**
 * Builds the SiteSettings patch when `homepageSections` is updated, syncing the core
 * mirrored booleans while carrying over every other Store Design setting untouched.
 */
export function buildHomepageSectionsPatch(
  currentSettings: SiteSettings,
  nextSections: HomepageSectionConfig[]
): Partial<SiteSettings> {
  const patch: Partial<SiteSettings> = {
    homepageSections: nextSections,
  };

  for (const sec of nextSections) {
    const effectiveEnabled = !sec.removed && sec.enabled !== false;
    if (sec.id === 'sec-hero' && sec.kind === 'hero') {
      (patch as any).heroSectionEnabled = effectiveEnabled;
    } else if (sec.kind === 'top_offer_bar') {
      patch.announcementBarEnabled = effectiveEnabled;
    } else if (sec.id === 'sec-promo-grid' && sec.kind === 'promo_grid') {
      patch.promoGrid = {
        ...(currentSettings.promoGrid || {
          enabled: true,
          layout: 'classic_1_2',
          showOnDesktop: true,
          showOnMobile: true,
          banners: [],
        }),
        enabled: effectiveEnabled,
      };
    } else if (sec.id === 'sec-mid-promo' && sec.kind === 'mid_promo') {
      const baseFlash = normalizeMidPromoBanner(
        currentSettings.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
      );
      patch.flashSaleBanner = {
        ...baseFlash,
        enabled: effectiveEnabled,
      };
    } else if (sec.kind === 'trust_strip') {
      patch.showHeaderTrustStrip = effectiveEnabled;
      patch.showTrustBadgesStrip = effectiveEnabled;
    } else if (sec.kind === 'recently_viewed') {
      patch.homeSliderSections = {
        ...(currentSettings.homeSliderSections || {}),
        ...(patch.homeSliderSections || {}),
        showRecentlyViewedOnHome: effectiveEnabled,
      };
    }
  }

  return patch;
}

/**
 * Normalizes the list of Mid Promo Banners (`midPromoBanners`) while keeping
 * `settings.flashSaleBanner` 100% in sync with the primary banner.
 */
export function resolveMidPromoBannersList(
  settings?: Partial<SiteSettings> | null
): MidPromoBannerRecord[] {
  const s = settings || {};
  const primary = normalizeMidPromoBanner(s.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER);
  const rawList = Array.isArray((s as any).midPromoBanners)
    ? ((s as any).midPromoBanners as any[])
    : null;

  if (!rawList || rawList.length === 0) {
    return [
      {
        ...primary,
        id: 'mid-banner-1',
      },
    ];
  }

  const cleaned = rawList
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => ({
      ...normalizeMidPromoBanner(item),
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `mid-banner-${idx + 1}`,
    }));

  if (cleaned.length === 0) {
    return [
      {
        ...primary,
        id: 'mid-banner-1',
      },
    ];
  }

  return cleaned;
}
