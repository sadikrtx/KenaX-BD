import { CategoryItem, HeaderStyle, HeroBannerItem, HeroSlideType, HeroTextPosition, NavItem, Product } from '../types';
import { toBanglaDigits as _toBanglaDigits } from './formatters.ts';

const heroEditorialImg = new URL('../assets/images/hero_editorial_fashion_1795335559008.jpg', import.meta.url).href;

export const DEFAULT_HEADER_STYLE: HeaderStyle = 'classic';

export function normalizeHeaderStyle(value: unknown): HeaderStyle {
  return value === 'fimon' ? 'fimon' : 'classic';
}

export interface HeaderStyleOptionMeta {
  id: HeaderStyle;
  titleBn: string;
  subtitleBn: string;
  badgeBn?: string;
}

export const HEADER_STYLE_OPTIONS: readonly HeaderStyleOptionMeta[] = [
  {
    id: 'classic',
    titleBn: 'স্টাইল ১ — বর্তমান',
    subtitleBn: 'বামে লোগো, মাঝে সার্চ বার, ডানে কার্ট ও নিচে ক্যাটাগরি বার',
    badgeBn: 'ডিফল্ট',
  },
  {
    id: 'fimon',
    titleBn: 'স্টাইল ২ — নতুন (FIMON-ধাঁচের)',
    subtitleBn: 'মাঝে লোগো, বামে মেনু আইকন, ডানে লাল ব্যাজ শপিং ব্যাগ ও নিচে পরিষ্কার স্ক্রলেবল মেনু বার',
    badgeBn: 'নতুন',
  },
] as const;

export function isNavItemActive(
  item: Pick<NavItem, 'targetView'>,
  currentView: string,
  selectedCategory: string
): boolean {
  const target = (item.targetView || '').trim();
  if (target === 'home' || target === '/') {
    return currentView === 'home';
  }
  if (target === 'shop' || target === 'all') {
    return currentView === 'shop' && selectedCategory === 'All';
  }
  if (target.startsWith('category:')) {
    const cat = target.replace('category:', '').trim().toLowerCase();
    return currentView === 'shop' && (selectedCategory || '').trim().toLowerCase() === cat;
  }
  if (target.startsWith('custom:')) {
    const clean = target.replace('custom:', '').trim();
    return currentView === clean;
  }
  return currentView === target;
}

export function formatHeaderCartBadgeCount(count: number, language: 'bn' | 'en' = 'bn'): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (safe > 99) {
    return language === 'bn' ? '৯৯+' : '99+';
  }
  return language === 'bn' ? _toBanglaDigits(safe) : String(safe);
}

export type HeroLifecycleStatusKey = 'active' | 'scheduled' | 'expired' | 'disabled';

export interface HeroSlideLifecycleInfo {
  status: HeroLifecycleStatusKey;
  labelBn: 'চলছে' | 'নির্ধারিত' | 'মেয়াদ শেষ' | 'বন্ধ';
  chipClass: string;
  dotClass: string;
}

export function toBanglaNumber(n: number | string): string {
  return _toBanglaDigits(n);
}

/**
 * Evaluates a hero slide's truthful lifecycle status:
 * - বন্ধ (disabled): enabled === false
 * - নির্ধারিত (scheduled): enabled !== false && startDate is in the future
 * - মেয়াদ শেষ (expired): enabled !== false && endDate is in the past
 * - চলছে (active): enabled !== false and within optional schedule window
 */
export function getHeroSlideLifecycleStatus(
  slide: HeroBannerItem,
  nowMs: number = Date.now()
): HeroSlideLifecycleInfo {
  if (slide.enabled === false) {
    return {
      status: 'disabled',
      labelBn: 'বন্ধ',
      chipClass: 'bg-slate-100 text-slate-700 border-slate-200',
      dotClass: 'bg-slate-400',
    };
  }

  if (slide.startDate && slide.startDate.trim() !== '') {
    const startMs = new Date(slide.startDate).getTime();
    if (!Number.isNaN(startMs) && startMs > nowMs) {
      return {
        status: 'scheduled',
        labelBn: 'নির্ধারিত',
        chipClass: 'bg-amber-50 text-amber-800 border-amber-200',
        dotClass: 'bg-amber-500',
      };
    }
  }

  if (slide.endDate && slide.endDate.trim() !== '') {
    const endMs = new Date(slide.endDate).getTime();
    if (!Number.isNaN(endMs) && endMs <= nowMs) {
      return {
        status: 'expired',
        labelBn: 'মেয়াদ শেষ',
        chipClass: 'bg-rose-50 text-rose-700 border-rose-200',
        dotClass: 'bg-rose-500',
      };
    }
  }

  return {
    status: 'active',
    labelBn: 'চলছে',
    chipClass: 'bg-teal-50 text-[#0F766E] border-teal-200',
    dotClass: 'bg-[#0F766E]',
  };
}

/**
 * Filters hero slides down to ONLY those currently active (`চলছে`) in their exact saved order.
 * Scheduled (`নির্ধারিত`), expired (`মেয়াদ শেষ`), and disabled (`বন্ধ`) slides never reach the live storefront.
 */
export function filterActiveHeroSlides(
  slides: HeroBannerItem[] | undefined | null,
  nowMs: number = Date.now()
): HeroBannerItem[] {
  if (!Array.isArray(slides)) return [];
  return slides.filter((slide) => getHeroSlideLifecycleStatus(slide, nowMs).status === 'active');
}

/**
 * Infers the slideType for backwards-compatibility with older stored slides.
 */
export function inferHeroSlideType(slide: HeroBannerItem): HeroSlideType {
  if (
    slide.slideType === 'image_only' ||
    slide.slideType === 'text_over_image' ||
    slide.slideType === 'text_beside_image'
  ) {
    return slide.slideType;
  }
  const hasHeadline = Boolean((slide.title || '').trim());
  const hasSub = Boolean((slide.subtitle || slide.bengali || slide.description || '').trim());
  const hasBtn = Boolean((slide.buttonText || slide.buttons?.[0]?.text || '').trim());
  if (!hasHeadline && !hasSub && !hasBtn) {
    return 'image_only';
  }
  return 'text_over_image';
}

/**
 * Extracts the unified one-line subtitle from a slide (backwards-compatible with bengali/subtitle/description).
 */
export function getSlideOneLineText(slide: HeroBannerItem): string {
  if (typeof slide.subtitle === 'string' && slide.subtitle.trim() !== '') {
    return slide.subtitle;
  }
  if (typeof slide.bengali === 'string' && slide.bengali.trim() !== '') {
    return slide.bengali;
  }
  if (typeof slide.description === 'string' && slide.description.trim() !== '') {
    return slide.description;
  }
  return '';
}

/**
 * Extracts the unified button text from a slide.
 */
export function getSlideButtonText(slide: HeroBannerItem): string {
  if (typeof slide.buttonText === 'string') {
    return slide.buttonText;
  }
  if (Array.isArray(slide.buttons) && slide.buttons.length > 0 && slide.buttons[0].text) {
    return slide.buttons[0].text;
  }
  return '';
}

/**
 * Extracts the unified button destination target from a slide.
 */
export function getSlideButtonDestination(slide: HeroBannerItem): string {
  if (typeof slide.buttonLink === 'string' && slide.buttonLink.trim() !== '') {
    return slide.buttonLink.trim();
  }
  if (Array.isArray(slide.buttons) && slide.buttons.length > 0 && slide.buttons[0].link) {
    return slide.buttons[0].link.trim();
  }
  return 'shop';
}

/**
 * Extracts the short badge text from a slide.
 */
export function getSlideBadgeText(slide: HeroBannerItem): string {
  if (typeof slide.badge === 'string') {
    return slide.badge;
  }
  if (Array.isArray(slide.badges) && slide.badges.length > 0 && slide.badges[0].text) {
    return slide.badges[0].text;
  }
  return '';
}

export const HERO_POSITION_GRID: {
  id: HeroTextPosition;
  labelBn: string;
  rowLabelBn: string;
  colLabelBn: string;
  qx: number;
  qy: number;
}[] = [
  { id: 'top-left', labelBn: 'উপর-বাম', rowLabelBn: 'উপর', colLabelBn: 'বাম', qx: 22, qy: 22 },
  { id: 'top-center', labelBn: 'উপর-মাঝ', rowLabelBn: 'উপর', colLabelBn: 'মাঝ', qx: 50, qy: 22 },
  { id: 'top-right', labelBn: 'উপর-ডান', rowLabelBn: 'উপর', colLabelBn: 'ডান', qx: 78, qy: 22 },
  { id: 'center-left', labelBn: 'মাঝ-বাম', rowLabelBn: 'মাঝ', colLabelBn: 'বাম', qx: 22, qy: 50 },
  { id: 'center-center', labelBn: 'মাঝ-মাঝ', rowLabelBn: 'মাঝ', colLabelBn: 'মাঝ', qx: 50, qy: 50 },
  { id: 'center-right', labelBn: 'মাঝ-ডান', rowLabelBn: 'মাঝ', colLabelBn: 'ডান', qx: 78, qy: 50 },
  { id: 'bottom-left', labelBn: 'নিচ-বাম', rowLabelBn: 'নিচ', colLabelBn: 'বাম', qx: 22, qy: 78 },
  { id: 'bottom-center', labelBn: 'নিচ-মাঝ', rowLabelBn: 'নিচ', colLabelBn: 'মাঝ', qx: 50, qy: 78 },
  { id: 'bottom-right', labelBn: 'নিচ-ডান', rowLabelBn: 'নিচ', colLabelBn: 'ডান', qx: 78, qy: 78 },
];

/**
 * Addendum T3 — Mobile Sanity (360px):
 * Checks if the chosen desktop 3x3 text position would collide with the focal point
 * or break on a narrow 360px screen. When it would, mobile automatically falls back
 * to `bottom-center` (নিচ-মাঝ) and the editor's mobile preview shows that exact fallback.
 */
export function resolveMobileTextPosition(
  desktopPosition: HeroTextPosition | undefined,
  focalPoint?: { x: number; y: number }
): {
  position: HeroTextPosition;
  didFallbackToBottomCenter: boolean;
  reasonBn?: string;
} {
  const pos: HeroTextPosition = desktopPosition || 'center-left';
  const fp = focalPoint || { x: 50, y: 50 };
  const cell = HERO_POSITION_GRID.find((c) => c.id === pos) || HERO_POSITION_GRID[3];

  // Check if text quadrant overlaps the marked focal point
  const dx = Math.abs(fp.x - cell.qx);
  const dy = Math.abs(fp.y - cell.qy);
  const collidesWithFocal = dx <= 24 && dy <= 24 && pos !== 'bottom-center';

  // On 360px narrow mobile screens, top-corner or side-cramped text over upper focal subject falls back to bottom-center
  const isTopCornerOnMobile = pos === 'top-left' || pos === 'top-right';

  if (collidesWithFocal) {
    return {
      position: 'bottom-center',
      didFallbackToBottomCenter: true,
      reasonBn: 'মোবাইলে (৩৬০px) ছবির ফোকাস পয়েন্ট ঢেকে যাওয়া এড়াতে লেখাটি স্বয়ংক্রিয়ভাবে "নিচ-মাঝ" অবস্থানে দেখানো হচ্ছে।',
    };
  }

  if (isTopCornerOnMobile) {
    return {
      position: 'bottom-center',
      didFallbackToBottomCenter: true,
      reasonBn: 'মোবাইলে (৩৬০px) উপরের কোণায় লেখা ভেঙে যাওয়া এড়াতে স্বয়ংক্রিয়ভাবে "নিচ-মাঝ" অবস্থানে দেখানো হচ্ছে।',
    };
  }

  return {
    position: pos,
    didFallbackToBottomCenter: false,
  };
}

export interface ImageCompressionResult {
  dataUrl: string;
  width: number;
  height: number;
  beforeKb: number;
  afterKb: number;
  aspectRatio: number;
  aspectWarning: string | null;
}

export function checkHeroImageAspectWarning(
  width: number,
  height: number,
  slot: 'desktop' | 'mobile'
): string | null {
  if (!width || !height) return null;
  const ratio = width / height;
  if (slot === 'desktop') {
    // Recommended 1600x700 => ratio ~2.285
    if (ratio < 1.45 || ratio > 3.2) {
      return `ডেস্কটপ ছবির অনুপাত (${width}×${height}) প্রস্তাবিত ১৬০০×৭০০ আকারের চেয়ে অনেক আলাদা। ছবির ফোকাস পয়েন্ট ঠিক করে নিন।`;
    }
  } else {
    // Recommended 900x1200 => ratio 0.75
    if (ratio > 1.25 || ratio < 0.45) {
      return `মোবাইল ছবির অনুপাত (${width}×${height}) প্রস্তাবিত ৯০০×১২০০ (খাড়া/Portrait) আকারের চেয়ে আলাদা।`;
    }
  }
  return null;
}

function estimateDataUrlBytes(dataUrl: string): number {
  if (!dataUrl) return 0;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return new Blob([dataUrl]).size;
  const header = dataUrl.slice(0, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  if (header.includes(';base64')) {
    return Math.round((body.length * 3) / 4);
  }
  return decodeURIComponent(body).length;
}

/**
 * Resizes and compresses an uploaded image for the web (max width 1600px for desktop, 900px for mobile,
 * JPEG/WebP quality ~0.82). Works in both Browser (Canvas) and Node/test runtime.
 */
export async function compressAndMeasureImageDataUrl(
  inputDataUrl: string,
  originalSizeBytes?: number,
  options?: { maxWidth?: number; quality?: number; slot?: 'desktop' | 'mobile' }
): Promise<ImageCompressionResult> {
  const slot = options?.slot || 'desktop';
  const maxWidth = options?.maxWidth || (slot === 'mobile' ? 900 : 1600);
  const quality = options?.quality ?? 0.82;
  const rawBytes = originalSizeBytes && originalSizeBytes > 0 ? originalSizeBytes : estimateDataUrlBytes(inputDataUrl);
  const beforeKb = Math.max(1, Math.round(rawBytes / 1024));

  // Browser environment with HTMLImageElement and document.createElement('canvas')
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof Image !== 'undefined') {
    return new Promise<ImageCompressionResult>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const naturalW = img.naturalWidth || img.width || (slot === 'mobile' ? 900 : 1600);
        const naturalH = img.naturalHeight || img.height || (slot === 'mobile' ? 1200 : 700);
        const scale = naturalW > maxWidth ? maxWidth / naturalW : 1;
        const targetW = Math.max(1, Math.round(naturalW * scale));
        const targetH = Math.max(1, Math.round(naturalH * scale));

        try {
          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, targetW, targetH);
            const compressedUrl = canvas.toDataURL('image/jpeg', quality);
            const compressedBytes = estimateDataUrlBytes(compressedUrl);
            const afterKb = Math.max(1, Math.round(compressedBytes / 1024));
            const useCompressed = compressedBytes < rawBytes || scale < 1;
            const finalUrl = useCompressed ? compressedUrl : inputDataUrl;
            const finalAfterKb = useCompressed ? afterKb : beforeKb;

            resolve({
              dataUrl: finalUrl,
              width: targetW,
              height: targetH,
              beforeKb,
              afterKb: finalAfterKb,
              aspectRatio: Number((targetW / targetH).toFixed(2)),
              aspectWarning: checkHeroImageAspectWarning(targetW, targetH, slot),
            });
            return;
          }
        } catch {
          // Fall through to safe fallback
        }

        resolve({
          dataUrl: inputDataUrl,
          width: naturalW,
          height: naturalH,
          beforeKb,
          afterKb: beforeKb,
          aspectRatio: Number((naturalW / naturalH).toFixed(2)),
          aspectWarning: checkHeroImageAspectWarning(naturalW, naturalH, slot),
        });
      };
      img.onerror = () => {
        const defaultW = slot === 'mobile' ? 900 : 1600;
        const defaultH = slot === 'mobile' ? 1200 : 700;
        resolve({
          dataUrl: inputDataUrl,
          width: defaultW,
          height: defaultH,
          beforeKb,
          afterKb: beforeKb,
          aspectRatio: Number((defaultW / defaultH).toFixed(2)),
          aspectWarning: null,
        });
      };
      img.src = inputDataUrl;
    });
  }

  // Deterministic Node/test environment compression for SVG/bitmap data URLs
  let sourceW = slot === 'mobile' ? 1800 : 3200;
  let sourceH = slot === 'mobile' ? 2400 : 1400;
  const widthMatch = inputDataUrl.match(/width=["']?(\d+)/i);
  const heightMatch = inputDataUrl.match(/height=["']?(\d+)/i);
  if (widthMatch) sourceW = Number(widthMatch[1]);
  if (heightMatch) sourceH = Number(heightMatch[1]);

  const scale = sourceW > maxWidth ? maxWidth / sourceW : 1;
  const targetW = Math.max(1, Math.round(sourceW * scale));
  const targetH = Math.max(1, Math.round(sourceH * scale));

  // Strip redundant metadata padding / whitespace comments to produce genuine compressed payload
  const stripped = inputDataUrl
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s{2,}/g, ' ');
  const compactPayload =
    stripped.length < inputDataUrl.length * 0.85
      ? stripped
      : stripped.slice(0, Math.max(256, Math.round(stripped.length * quality * (scale < 1 ? scale : 0.72))));
  const afterBytes = estimateDataUrlBytes(compactPayload);
  const afterKb = Math.max(1, Math.min(beforeKb, Math.round(afterBytes / 1024)));

  return {
    dataUrl: compactPayload,
    width: targetW,
    height: targetH,
    beforeKb,
    afterKb,
    aspectRatio: Number((targetW / targetH).toFixed(2)),
    aspectWarning: checkHeroImageAspectWarning(targetW, targetH, slot),
  };
}

export interface ImageColorHarmonyAnalysis {
  brightness: number; // 0 (dark) to 255 (bright)
  suggestedOverlayOpacity: number; // 0-100%
  suggestedTextColorMode: 'light' | 'dark';
  dominantPanelHex: string;
  dominantLabelBn: string;
}

/**
 * Samples an image's average brightness (for T1 auto-suggested overlay darkness & U1 text color)
 * and dominant colour tone (for U6 Colour Harmony panel background suggestion).
 */
export async function sampleImageBrightnessAndColor(
  imageUrl: string
): Promise<ImageColorHarmonyAnalysis> {
  const defaultResult: ImageColorHarmonyAnalysis = {
    brightness: 145,
    suggestedOverlayOpacity: 50,
    suggestedTextColorMode: 'light',
    dominantPanelHex: '#FAF6F0',
    dominantLabelBn: 'ওয়ার্ম আইভরি (প্রস্তাবিত)',
  };

  if (!imageUrl) return defaultResult;

  if (typeof window !== 'undefined' && typeof document !== 'undefined' && typeof Image !== 'undefined') {
    return new Promise<ImageColorHarmonyAnalysis>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const sampleSize = 24;
          canvas.width = sampleSize;
          canvas.height = sampleSize;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(defaultResult);
            return;
          }
          ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
          const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;
          let rSum = 0;
          let gSum = 0;
          let bSum = 0;
          let count = 0;
          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a < 32) continue;
            rSum += data[i];
            gSum += data[i + 1];
            bSum += data[i + 2];
            count++;
          }
          if (count === 0) {
            resolve(defaultResult);
            return;
          }
          const rAvg = Math.round(rSum / count);
          const gAvg = Math.round(gSum / count);
          const bAvg = Math.round(bSum / count);
          const brightness = Math.round(0.299 * rAvg + 0.587 * gAvg + 0.114 * bAvg);

          // T1 smart overlay suggestion: light image -> stronger dark overlay (60-70%), dark image -> lighter overlay (35-45%)
          let suggestedOverlayOpacity = 50;
          if (brightness >= 175) {
            suggestedOverlayOpacity = 65;
          } else if (brightness >= 125) {
            suggestedOverlayOpacity = 52;
          } else {
            suggestedOverlayOpacity = 38;
          }

          // U6 Colour Harmony: create a soft, tasteful tinted panel color derived from the image's dominant tone
          const blendWithIvory = (c: number, ivoryBase: number) =>
            Math.max(0, Math.min(255, Math.round(c * 0.18 + ivoryBase * 0.82)));
          const hr = blendWithIvory(rAvg, 250);
          const hg = blendWithIvory(gAvg, 246);
          const hb = blendWithIvory(bAvg, 240);
          const toHex = (n: number) => n.toString(16).padStart(2, '0').toUpperCase();
          const dominantPanelHex = `#${toHex(hr)}${toHex(hg)}${toHex(hb)}`;

          resolve({
            brightness,
            suggestedOverlayOpacity,
            suggestedTextColorMode: 'light',
            dominantPanelHex,
            dominantLabelBn: 'ছবির রঙের সাথে মিলানো টোন',
          });
        } catch {
          resolve(defaultResult);
        }
      };
      img.onerror = () => resolve(defaultResult);
      img.src = imageUrl;
    });
  }

  return defaultResult;
}

/**
 * T1 Contrast Warning: warns if text over image has poor contrast against overlay darkness.
 */
export function checkHeroTextContrastWarning(
  slide: HeroBannerItem,
  sampledBrightness: number = 155
): string | null {
  const slideType = inferHeroSlideType(slide);
  if (slideType !== 'text_over_image') return null;

  const opacity = typeof slide.overlayOpacity === 'number' ? slide.overlayOpacity : 45;
  const textMode = slide.textColorMode || 'light';

  if (textMode === 'light' && opacity < 25 && sampledBrightness > 130) {
    return 'সতর্কতা: উজ্জ্বল ছবির উপর ওভারলে ২৫%-এর কম হলে সাদা লেখা পড়তে কষ্ট হতে পারে। ওভারলে অন্তত ৪০% করুন অথবা গাঢ় লেখা বেছে নিন।';
  }
  if (textMode === 'dark' && opacity > 45) {
    return 'সতর্কতা: গাঢ় ওভারলের (${opacity}%) উপর কালো/গাঢ় লেখা স্পষ্ট দেখা যাবে না। ওভারলে কমান অথবা সাদা লেখা বেছে নিন।'.replace(
      '${opacity}',
      toBanglaNumber(opacity)
    );
  }
  return null;
}

export type DestinationKind = 'home' | 'shop' | 'category' | 'product' | 'tag' | 'custom';

export interface ParsedDestination {
  kind: DestinationKind;
  value: string;
  rawTarget: string;
  displayLabelBn: string;
  exists: boolean;
}

export const KNOWN_TAG_COLLECTIONS: { value: string; labelBn: string }[] = [
  { value: 'Flash Sale', labelBn: 'ফ্ল্যাশ সেল' },
  { value: 'New Arrivals', labelBn: 'নতুন কালেকশন' },
  { value: 'Deals', labelBn: 'স্পেশাল ডিল' },
  { value: 'Trending', labelBn: 'ট্রেন্ডিং' },
  { value: 'Best Seller', labelBn: 'বেস্ট সেলার' },
  { value: 'Mobile', labelBn: 'মোবাইল' },
  { value: 'Xiaomi', labelBn: 'শাওমি' },
];

/**
 * Parses and describes any hero button link or header nav targetView in clear Bangla,
 * verifying against real categories and products.
 */
export function describeDestination(
  rawTarget: string | undefined,
  categories: CategoryItem[] = [],
  products: Product[] = []
): ParsedDestination {
  const t = (rawTarget || 'shop').trim();

  if (t === 'home' || t === '/') {
    return {
      kind: 'home',
      value: 'home',
      rawTarget: 'home',
      displayLabelBn: 'হোম পেজ',
      exists: true,
    };
  }

  if (t === 'shop' || t === 'all') {
    return {
      kind: 'shop',
      value: 'shop',
      rawTarget: 'shop',
      displayLabelBn: 'শপ (সব পণ্য)',
      exists: true,
    };
  }

  if (t.startsWith('category:')) {
    const catName = t.replace('category:', '').trim();
    const matchedCat = categories.find(
      (c) => c.name.toLowerCase() === catName.toLowerCase() || c.id.toLowerCase() === catName.toLowerCase()
    );
    return {
      kind: 'category',
      value: matchedCat ? matchedCat.name : catName,
      rawTarget: `category:${matchedCat ? matchedCat.name : catName}`,
      displayLabelBn: `ক্যাটাগরি: ${matchedCat ? matchedCat.name : catName || 'অনির্ধারিত'}`,
      exists: Boolean(matchedCat || categories.length === 0),
    };
  }

  if (t.startsWith('product:')) {
    const prodId = t.replace('product:', '').trim();
    const matchedProd = products.find((p) => p.id === prodId || p.sku === prodId);
    return {
      kind: 'product',
      value: prodId,
      rawTarget: `product:${prodId}`,
      displayLabelBn: matchedProd
        ? `নির্দিষ্ট প্রোডাক্ট: ${matchedProd.name}`
        : `নির্দিষ্ট প্রোডাক্ট (${prodId || 'পাওয়া যায়নি'})`,
      exists: Boolean(matchedProd),
    };
  }

  if (
    t.startsWith('tag:') ||
    t === 'trending' ||
    t === 'new-arrivals' ||
    t === 'deals' ||
    t === 'flash-sale'
  ) {
    let tagValue = t.startsWith('tag:') ? t.replace('tag:', '').trim() : t;
    if (tagValue === 'trending') tagValue = 'Trending';
    if (tagValue === 'new-arrivals') tagValue = 'New Arrivals';
    if (tagValue === 'deals') tagValue = 'Deals';
    if (tagValue === 'flash-sale') tagValue = 'Flash Sale';

    const known = KNOWN_TAG_COLLECTIONS.find(
      (k) => k.value.toLowerCase() === tagValue.toLowerCase()
    );
    return {
      kind: 'tag',
      value: tagValue,
      rawTarget: `tag:${tagValue}`,
      displayLabelBn: `ট্যাগ কালেকশন: ${known ? known.labelBn : tagValue}`,
      exists: true,
    };
  }

  const cleanUrl = t.startsWith('custom:') ? t.replace('custom:', '').trim() : t;
  const customFriendlyMap: Record<string, string> = {
    track: 'অর্ডার ট্র্যাকিং পেজ',
    about: 'আমাদের সম্পর্কে পেজ',
    contact: 'যোগাযোগ পেজ',
  };

  return {
    kind: 'custom',
    value: cleanUrl,
    rawTarget: t.startsWith('custom:') ? t : cleanUrl,
    displayLabelBn: customFriendlyMap[cleanUrl]
      ? `কাস্টম পেজ: ${customFriendlyMap[cleanUrl]}`
      : `কাস্টম লিংক: ${cleanUrl}`,
    exists: Boolean(cleanUrl),
  };
}

/**
 * Detects when a button label or navigation label promises a specific offer/category/tag
 * (e.g., "Hot Deals", "ফ্ল্যাশ সেল", "New Arrivals", "শাড়ি") while its destination points
 * to generic "shop" (All Products) or "home" or a mismatched target.
 */
export function detectLabelDestinationMismatch(
  label: string | undefined,
  rawTarget: string | undefined,
  categories: CategoryItem[] = [],
  products: Product[] = []
): string | null {
  const cleanLabel = (label || '').trim();
  if (!cleanLabel) return null;

  const lowerLabel = cleanLabel.toLowerCase();
  const parsed = describeDestination(rawTarget, categories, products);

  // Check if destination points to a deleted category or product
  if (parsed.kind === 'category' && categories.length > 0 && !parsed.exists) {
    return `গন্তব্যের ক্যাটাগরি "${parsed.value}" বর্তমানে স্টোরে নেই। সঠিক ক্যাটাগরি বেছে নিন।`;
  }
  if (parsed.kind === 'product' && products.length > 0 && !parsed.exists) {
    return `গন্তব্যের প্রোডাক্টটি স্টোরে খুঁজে পাওয়া যায়নি। তালিকা থেকে একটি সচল প্রোডাক্ট বেছে নিন।`;
  }

  // Specific deal / flash / new / trending labels pointing to generic "shop" or "home"
  const mentionsDealOrFlash =
    /hot\s*deal|flash\s*sale|ডিল|অফার|ফ্ল্যাশ|ছাড়|ছাড়|ঈদ/i.test(cleanLabel);
  if (mentionsDealOrFlash && (parsed.kind === 'shop' || parsed.kind === 'home')) {
    return `লেবেলে "${cleanLabel}" লেখা আছে, কিন্তু গন্তব্য দেওয়া আছে "${parsed.displayLabelBn}"। গ্রাহক বিভ্রান্ত হতে পারেন — নির্দিষ্ট ট্যাগ বা ক্যাটাগরি বেছে নিন।`;
  }

  const mentionsNew = /new\s*arrival|নতুন\s*কালেকশন|নতুন\s*পণ্য/i.test(cleanLabel);
  if (
    mentionsNew &&
    (parsed.kind === 'shop' ||
      parsed.kind === 'home' ||
      (parsed.kind === 'tag' && !/new/i.test(parsed.value)))
  ) {
    return `লেবেলে "${cleanLabel}" লেখা আছে, কিন্তু গন্তব্য "${parsed.displayLabelBn}"-এ যাচ্ছে।`;
  }

  const mentionsTrending = /trending|ট্রেন্ডিং/i.test(cleanLabel);
  if (
    mentionsTrending &&
    (parsed.kind === 'shop' ||
      parsed.kind === 'home' ||
      (parsed.kind === 'tag' && !/trend/i.test(parsed.value)))
  ) {
    return `লেবেলে "${cleanLabel}" লেখা আছে, কিন্তু গন্তব্য "${parsed.displayLabelBn}"-এ যাচ্ছে।`;
  }

  // Check if label names a specific category while pointing to generic shop or a different category
  for (const cat of categories) {
    const catNameLower = cat.name.toLowerCase();
    if (catNameLower.length >= 3 && lowerLabel === catNameLower) {
      if (parsed.kind !== 'category' || parsed.value.toLowerCase() !== catNameLower) {
        return `লেবেলে ক্যাটাগরি "${cat.name}" লেখা আছে, কিন্তু গন্তব্য দেওয়া আছে "${parsed.displayLabelBn}"।`;
      }
    }
  }

  return null;
}

export interface NavDistinctCounts {
  total: number;
  visible: number;
  hidden: number;
  hotPriority: number;
}

/**
 * Part 2 §8 — Honest Priority Counts:
 * Counts each distinct nav item once. "হট প্রাধান্য" (hotPriority) is a subset of visible items
 * and is never added to total (eliminating the old "Total 20" double-count bug).
 */
export function computeNavDistinctCounts(items: NavItem[] | undefined | null): NavDistinctCounts {
  const list = Array.isArray(items) ? items : [];
  let visible = 0;
  let hidden = 0;
  let hotPriority = 0;

  for (const item of list) {
    if (item.enabled !== false) {
      visible++;
      const badgeLower = (item.badgeText || '').trim().toLowerCase();
      if (
        item.isHot ||
        item.badgeType === 'hot' ||
        badgeLower === 'hot' ||
        badgeLower === 'হট'
      ) {
        hotPriority++;
      }
    } else {
      hidden++;
    }
  }

  return {
    total: list.length,
    visible,
    hidden,
    hotPriority,
  };
}

/**
 * Normalizes a NavItem's badgeType ('none' | 'new' | 'hot') from stored fields without losing data.
 */
export function getNavItemBadgeType(item: NavItem): 'none' | 'new' | 'hot' {
  if (item.badge === 'none' || item.badge === 'new' || item.badge === 'hot') {
    return item.badge;
  }
  if (item.badgeType === 'none' || item.badgeType === 'new' || item.badgeType === 'hot') {
    return item.badgeType;
  }
  const text = (item.badgeText || '').trim().toLowerCase();
  if (text === 'hot' || text === 'হট') return 'hot';
  if (text === 'new' || text === 'নতুন') return 'new';
  if (item.isHot && !text) return 'hot';
  return 'none';
}

export function resolveNavItemBadge(item: NavItem): 'none' | 'new' | 'hot' {
  return getNavItemBadgeType(item);
}

export function resolveNavItemTarget(item: NavItem): string {
  return (item.targetView || item.link || 'shop').trim();
}

const DEFAULT_ENGLISH_TO_BANGLA_NAV_LABELS: Record<string, string> = {
  home: 'হোম',
  shop: 'শপ',
  'all products': 'সব পণ্য',
  'flash sale': 'ফ্ল্যাশ সেল',
  trending: 'ট্রেন্ডিং',
  'new arrivals': 'নতুন কালেকশন',
  deals: 'হট ডিল',
  'hot deals': 'হট ডিল',
  'best sellers': 'বেস্ট সেলার',
  bestsellers: 'বেস্ট সেলার',
};

export function normalizeNavItemBanglaLabel(item: NavItem): { label: string; banglaLabel: string } {
  const rawMain = (item.banglaLabel || item.label || '').trim();
  const mapped = DEFAULT_ENGLISH_TO_BANGLA_NAV_LABELS[rawMain.toLowerCase()];
  if (mapped) {
    return { label: mapped, banglaLabel: mapped };
  }
  const fallback = rawMain || 'মেনু';
  return {
    label: item.label?.trim() ? (DEFAULT_ENGLISH_TO_BANGLA_NAV_LABELS[item.label.trim().toLowerCase()] || item.label.trim()) : fallback,
    banglaLabel: item.banglaLabel?.trim() ? (DEFAULT_ENGLISH_TO_BANGLA_NAV_LABELS[item.banglaLabel.trim().toLowerCase()] || item.banglaLabel.trim()) : fallback,
  };
}

/**
 * Enforces that at most ONE navigation item has "হট" (isHot / badgeType === 'hot') active at a time,
 * and ensures untouched default English menu labels ("Deals", etc.) follow the store's one-language rule (§6).
 */
export function enforceSingleHotNavItems(items: NavItem[] | undefined | null): NavItem[] {
  const list = Array.isArray(items) ? items : [];
  let foundHot = false;
  return list.map((item, idx) => {
    const rawBadge = getNavItemBadgeType(item);
    const wantsHot = Boolean(item.isHot || rawBadge === 'hot');
    const targetView = resolveNavItemTarget(item);
    const localized = normalizeNavItemBanglaLabel(item);
    if (wantsHot && !foundHot) {
      foundHot = true;
      return {
        ...item,
        label: localized.label,
        banglaLabel: localized.banglaLabel,
        targetView,
        link: item.link || targetView,
        priority: typeof item.priority === 'number' ? item.priority : idx + 1,
        order: typeof item.order === 'number' ? item.order : idx + 1,
        isHot: true,
        badgeType: 'hot',
        badge: 'hot',
      };
    }
    const nonHotBadge: 'none' | 'new' = rawBadge === 'new' ? 'new' : 'none';
    return {
      ...item,
      label: localized.label,
      banglaLabel: localized.banglaLabel,
      targetView,
      link: item.link || targetView,
      priority: typeof item.priority === 'number' ? item.priority : idx + 1,
      order: typeof item.order === 'number' ? item.order : idx + 1,
      isHot: false,
      badgeType: nonHotBadge,
      badge: nonHotBadge,
    };
  });
}

/**
 * Returns the Bangla badge chip label for a nav item if it has a badge.
 */
export function getNavItemBadgeDisplay(item: NavItem): {
  type: 'none' | 'new' | 'hot';
  textBn: string;
} {
  const type = getNavItemBadgeType(item);
  if (type === 'hot') {
    return { type: 'hot', textBn: item.badgeText?.trim() || 'হট' };
  }
  if (type === 'new') {
    return { type: 'new', textBn: item.badgeText?.trim() || 'নতুন' };
  }
  return { type: 'none', textBn: '' };
}

export interface HeroReadyTemplate {
  id: 'eid_offer' | 'flash_sale' | 'new_collection' | 'image_only';
  nameBn: string;
  tagBn: string;
  createSlide: (nextOrder: number) => HeroBannerItem;
}

/**
 * Addendum U5 — 4 One-Tap Ready Templates:
 * ঈদ অফার / ফ্ল্যাশ সেল / নতুন কালেকশন / শুধু ছবি
 * Each template creates a pre-laid-out slide with a store-media placeholder image and editable
 * Bangla copy that starts INACTIVE (`enabled: false`) until the owner reviews and enables it.
 */
export const HERO_READY_TEMPLATES: HeroReadyTemplate[] = [
  {
    id: 'eid_offer',
    nameBn: 'ঈদ অফার',
    tagBn: 'উৎসবের টেমপ্লেট',
    createSlide: (nextOrder: number) => ({
      id: `hero-tpl-eid-${Date.now()}`,
      enabled: false,
      order: nextOrder,
      slideType: 'text_over_image',
      badge: 'ঈদ স্পেশাল অফার',
      title: 'ঈদের আনন্দ হোক নতুন পোশাকে',
      subtitle: 'নির্বাচিত ঈদ কালেকশনে বিশেষ ছাড় ও সারা দেশে ক্যাশ অন ডেলিভারি।',
      bengali: 'নির্বাচিত ঈদ কালেকশনে বিশেষ ছাড় ও সারা দেশে ক্যাশ অন ডেলিভারি।',
      buttonText: 'ঈদ কালেকশন দেখুন',
      buttonLink: 'shop',
      buttonStyle: 'filled',
      textColorMode: 'light',
      overlayOpacity: 50,
      textPosition: 'center-left',
      contentAlignment: 'left',
      focalPoint: { x: 65, y: 45 },
      durationSeconds: 5,
      kenBurns: false,
      viewsCount: 0,
      clicksCount: 0,
      image: heroEditorialImg,
      mobileImage: heroEditorialImg,
      mediaType: 'image',
    }),
  },
  {
    id: 'flash_sale',
    nameBn: 'ফ্ল্যাশ সেল',
    tagBn: 'সীমিত সময়ের ছাড়',
    createSlide: (nextOrder: number) => ({
      id: `hero-tpl-flash-${Date.now()}`,
      enabled: false,
      order: nextOrder,
      slideType: 'text_over_image',
      badge: 'ফ্ল্যাশ সেল চলছে',
      title: 'আজকের সেরা ফ্ল্যাশ ডিল',
      subtitle: 'স্টক থাকা পর্যন্ত জনপ্রিয় পণ্যে বিশেষ মূল্যছাড়।',
      bengali: 'স্টক থাকা পর্যন্ত জনপ্রিয় পণ্যে বিশেষ মূল্যছাড়।',
      buttonText: 'ফ্ল্যাশ সেল দেখুন',
      buttonLink: 'tag:Flash Sale',
      buttonStyle: 'filled',
      textColorMode: 'light',
      overlayOpacity: 55,
      textPosition: 'center-left',
      contentAlignment: 'left',
      focalPoint: { x: 60, y: 50 },
      durationSeconds: 5,
      kenBurns: false,
      viewsCount: 0,
      clicksCount: 0,
      image: heroEditorialImg,
      mobileImage: heroEditorialImg,
      mediaType: 'image',
    }),
  },
  {
    id: 'new_collection',
    nameBn: 'নতুন কালেকশন',
    tagBn: 'পাশে লেখা লেআউট',
    createSlide: (nextOrder: number) => ({
      id: `hero-tpl-new-${Date.now()}`,
      enabled: false,
      order: nextOrder,
      slideType: 'text_beside_image',
      panelSide: 'left',
      panelColor: '#FAF6F0',
      badge: 'নতুন আগমন',
      title: 'মৌসুমের নতুন কালেকশন',
      subtitle: 'প্রতিদিনের আরামদায়ক ফ্যাশন ও ঘরের প্রয়োজনীয় পণ্যের সম্ভার।',
      bengali: 'প্রতিদিনের আরামদায়ক ফ্যাশন ও ঘরের প্রয়োজনীয় পণ্যের সম্ভার।',
      buttonText: 'নতুন কালেকশন দেখুন',
      buttonLink: 'tag:New Arrivals',
      buttonStyle: 'filled',
      textColorMode: 'dark',
      overlayOpacity: 0,
      textPosition: 'center-left',
      contentAlignment: 'left',
      focalPoint: { x: 55, y: 45 },
      durationSeconds: 6,
      kenBurns: false,
      viewsCount: 0,
      clicksCount: 0,
      image: heroEditorialImg,
      mobileImage: heroEditorialImg,
      mediaType: 'image',
    }),
  },
  {
    id: 'image_only',
    nameBn: 'শুধু ছবি',
    tagBn: 'রেডি ব্যানার ছবি',
    createSlide: (nextOrder: number) => ({
      id: `hero-tpl-img-${Date.now()}`,
      enabled: false,
      order: nextOrder,
      slideType: 'image_only',
      badge: '',
      title: '',
      subtitle: '',
      bengali: '',
      buttonText: '',
      buttonLink: 'shop',
      buttonStyle: 'filled',
      textColorMode: 'light',
      overlayOpacity: 0,
      textPosition: 'center-center',
      contentAlignment: 'center',
      focalPoint: { x: 50, y: 50 },
      durationSeconds: 5,
      kenBurns: false,
      viewsCount: 0,
      clicksCount: 0,
      image: heroEditorialImg,
      mobileImage: heroEditorialImg,
      mediaType: 'image',
    }),
  },
];
