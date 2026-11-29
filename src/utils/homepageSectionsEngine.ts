import type {
  SiteSettings,
  FlashSaleBannerSettings,
} from '../types/index.ts';
import { DEFAULT_FLASH_SALE_BANNER } from '../data/defaultPolicies.ts';
import { normalizeMidPromoBanner } from './midPromoBannerEngine.ts';

export type HomepageSectionKind =
  | 'hero'
  | 'top_offer_bar'
  | 'promo_grid'
  | 'slider_1'
  | 'mid_promo'
  | 'slider_2'
  | 'trust_strip'
  | 'recently_viewed'
  | 'category_grid'
  | 'custom_banner'
  | 'custom_slider'
  | 'image_text';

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
  customBanner?: FlashSaleBannerSettings;
  customImageText?: HomepageCustomImageTextData;
  customCategoryGrid?: HomepageCustomCategoryGridData;
  customSlider?: HomepageCustomSliderData;
}

export type MidPromoBannerRecord = FlashSaleBannerSettings & {
  id: string;
};

export interface HomepageLibraryItem {
  libraryKey: 'hero' | 'promo_grid' | 'banner' | 'slider' | 'category_grid' | 'image_text';
  labelBn: string;
  kind: HomepageSectionKind;
}

export const HOMEPAGE_SECTION_LIBRARY: HomepageLibraryItem[] = [
  { libraryKey: 'hero', labelBn: 'হিরো স্লাইড', kind: 'hero' },
  { libraryKey: 'promo_grid', labelBn: 'প্রোমো গ্রিড', kind: 'promo_grid' },
  { libraryKey: 'banner', labelBn: 'ব্যানার', kind: 'mid_promo' },
  { libraryKey: 'slider', labelBn: 'পণ্য স্লাইডার', kind: 'custom_slider' },
  { libraryKey: 'category_grid', labelBn: 'ক্যাটাগরি গ্রিড', kind: 'category_grid' },
  { libraryKey: 'image_text', labelBn: 'ছবি+লেখা', kind: 'image_text' },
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

export function buildDefaultHomepageSections(
  settings?: Partial<SiteSettings> | null
): HomepageSectionConfig[] {
  const s = settings || {};
  const trustEnabled = resolveUnifiedTrustStripEnabled(s);
  return [
    {
      id: 'sec-hero',
      kind: 'hero',
      nameBn: 'হিরো স্লাইড',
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
    {
      id: 'sec-slider-1',
      kind: 'slider_1',
      nameBn: 'পণ্য স্লাইডার ১',
      enabled: s.homeSliderSections?.section1?.enabled !== false,
    },
    {
      id: 'sec-mid-promo',
      kind: 'mid_promo',
      nameBn: 'মিড প্রোমো ব্যানার',
      enabled: s.flashSaleBanner?.enabled !== false,
    },
    {
      id: 'sec-slider-2',
      kind: 'slider_2',
      nameBn: 'পণ্য স্লাইডার ২',
      enabled: s.homeSliderSections?.section2?.enabled !== false,
    },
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
 * Normalizes `settings.homepageSections` and synchronizes the 8 core section switches
 * with their underlying live settings so `হোমপেজ` and `হেডার বার` never drift apart.
 */
export function resolveHomepageSections(
  settings?: Partial<SiteSettings> | null
): HomepageSectionConfig[] {
  const s = settings || {};
  const defaults = buildDefaultHomepageSections(s);
  const rawList = Array.isArray((s as any).homepageSections)
    ? ((s as any).homepageSections as HomepageSectionConfig[])
    : null;

  if (!rawList || rawList.length === 0) {
    return defaults;
  }

  const trustEnabled = resolveUnifiedTrustStripEnabled(s);

  const synced = rawList
    .filter((item) => item && typeof item === 'object' && item.id && item.kind)
    .map((item) => {
      const copy: HomepageSectionConfig = { ...item };
      switch (copy.kind) {
        case 'hero':
          if (copy.id === 'sec-hero') {
            copy.nameBn = 'হিরো স্লাইড';
            copy.enabled =
              typeof (s as any).heroSectionEnabled === 'boolean'
                ? (s as any).heroSectionEnabled
                : copy.enabled !== false;
          }
          break;
        case 'top_offer_bar':
          copy.nameBn = 'টপ অফার বার';
          copy.enabled = s.announcementBarEnabled !== false;
          break;
        case 'promo_grid':
          if (copy.id === 'sec-promo-grid') {
            copy.nameBn = 'প্রোমো গ্রিড';
            copy.enabled =
              typeof s.promoGrid?.enabled === 'boolean'
                ? s.promoGrid.enabled
                : copy.enabled !== false;
          }
          break;
        case 'slider_1':
          copy.nameBn = 'পণ্য স্লাইডার ১';
          copy.enabled =
            typeof s.homeSliderSections?.section1?.enabled === 'boolean'
              ? s.homeSliderSections.section1.enabled
              : copy.enabled !== false;
          break;
        case 'mid_promo':
          if (copy.id === 'sec-mid-promo') {
            copy.nameBn = 'মিড প্রোমো ব্যানার';
            copy.enabled =
              typeof s.flashSaleBanner?.enabled === 'boolean'
                ? s.flashSaleBanner.enabled
                : copy.enabled !== false;
          }
          break;
        case 'slider_2':
          copy.nameBn = 'পণ্য স্লাইডার ২';
          copy.enabled =
            typeof s.homeSliderSections?.section2?.enabled === 'boolean'
              ? s.homeSliderSections.section2.enabled
              : copy.enabled !== false;
          break;
        case 'trust_strip':
          copy.nameBn = 'ট্রাস্ট ব্যাজ স্ট্রিপ';
          copy.enabled = trustEnabled;
          break;
        case 'recently_viewed':
          copy.nameBn = 'সম্প্রতি দেখা পণ্য';
          copy.enabled =
            typeof s.homeSliderSections?.showRecentlyViewedOnHome === 'boolean'
              ? s.homeSliderSections.showRecentlyViewedOnHome
              : copy.enabled !== false;
          break;
        default:
          break;
      }
      return copy;
    });

  // Ensure any missing default core section exists (in case an older partial array was saved)
  for (const def of defaults) {
    if (!synced.some((x) => x.id === def.id)) {
      synced.push(def);
    }
  }

  return synced;
}

/**
 * Builds the full SiteSettings patch when a homepage section list or a specific section's
 * enabled state is updated, ensuring 1-to-1 sync with `announcementBarEnabled`, `showHeaderTrustStrip`,
 * `showTrustBadgesStrip`, `promoGrid.enabled`, `flashSaleBanner.enabled`, and `homeSliderSections`.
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
        ...(currentSettings.promoGrid || { enabled: true, cards: [] }),
        enabled: effectiveEnabled,
      };
    } else if (sec.kind === 'slider_1') {
      patch.homeSliderSections = {
        ...(currentSettings.homeSliderSections || {}),
        ...(patch.homeSliderSections || {}),
        section1: {
          titleBn: currentSettings.homeSliderSections?.section1?.titleBn || 'জনপ্রিয় কালেকশন',
          titleEn: currentSettings.homeSliderSections?.section1?.titleEn || 'Popular Collection',
          ...(currentSettings.homeSliderSections?.section1 || {}),
          enabled: effectiveEnabled,
        },
      };
    } else if (sec.id === 'sec-mid-promo' && sec.kind === 'mid_promo') {
      const baseFlash = normalizeMidPromoBanner(
        currentSettings.flashSaleBanner || DEFAULT_FLASH_SALE_BANNER
      );
      patch.flashSaleBanner = {
        ...baseFlash,
        enabled: effectiveEnabled,
      };
    } else if (sec.kind === 'slider_2') {
      patch.homeSliderSections = {
        ...(currentSettings.homeSliderSections || {}),
        ...(patch.homeSliderSections || {}),
        section2: {
          titleBn: currentSettings.homeSliderSections?.section2?.titleBn || 'বেস্ট সেলস ও হট ডিল',
          titleEn: currentSettings.homeSliderSections?.section2?.titleEn || 'Best Sales & Hot Deals',
          ...(currentSettings.homeSliderSections?.section2 || {}),
          enabled: effectiveEnabled,
        },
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
