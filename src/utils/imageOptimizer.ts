// Utility for optimizing image delivery, preloading and instant cache retrieval
const loadedImageUrls = new Set<string>();
const pendingPreloads = new Map<string, Promise<void>>();

export const NEUTRAL_PRODUCT_PLACEHOLDER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='400' height='400' viewBox='0 0 400 400'%3E%3Cdefs%3E%3ClinearGradient id='bg' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%230f172a'/%3E%3Cstop offset='100%25' stop-color='%231e293b'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='400' height='400' fill='url(%23bg)'/%3E%3Ccircle cx='330' cy='70' r='90' fill='%2338bdf8' fill-opacity='0.08'/%3E%3Ccircle cx='70' cy='340' r='100' fill='%230284c7' fill-opacity='0.08'/%3E%3Cg transform='translate(166,136)'%3E%3Crect width='68' height='68' rx='18' fill='%230284c7' fill-opacity='0.18' stroke='%2338bdf8' stroke-opacity='0.45' stroke-width='2'/%3E%3Cpath d='M22 28h24l-2 22H24l-2-22z' fill='none' stroke='%2338bdf8' stroke-width='2.5' stroke-linejoin='round'/%3E%3Cpath d='M28 28v-4a6 6 0 0 1 12 0v4' fill='none' stroke='%23e0f2fe' stroke-width='2.5' stroke-linecap='round'/%3E%3C/g%3E%3Ctext x='200' y='242' text-anchor='middle' font-family='system-ui,-apple-system,Segoe UI,sans-serif' font-size='26' font-weight='900' letter-spacing='0.5' fill='%23ffffff'%3EKena%3Ctspan fill='%2338bdf8'%3EX%3C/tspan%3E BD%3C/text%3E%3C/svg%3E";

export function extractGoogleDriveFileId(url?: string): string | null {
  if (!url || typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  const match =
    trimmed.match(/\/file(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/\/open\?id=([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/\/uc\?.*id=([a-zA-Z0-9_-]+)/) ||
    trimmed.match(/\/thumbnail\?.*id=([a-zA-Z0-9_-]+)/);
  return match && match[1] ? match[1] : null;
}

export function formatGoogleDriveImageUrl(url?: string): string {
  if (!url || typeof url !== 'string' || !url.trim()) return '';
  const fileId = extractGoogleDriveFileId(url);
  if (fileId) {
    return `https://lh3.googleusercontent.com/d/${fileId}`;
  }
  return url.trim();
}

/**
 * Extracts preview thumbnail URL from video (e.g. YouTube HQ thumbnail)
 */
export function getVideoThumbnail(videoUrl?: string, fallbackImage?: string): string | null {
  if (!videoUrl || typeof videoUrl !== 'string' || !videoUrl.trim()) {
    return fallbackImage || null;
  }
  const trimmed = videoUrl.trim();
  const ytMatch = trimmed.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/i);
  if (ytMatch && ytMatch[1]) {
    return `https://img.youtube.com/vi/${ytMatch[1]}/hqdefault.jpg`;
  }
  return fallbackImage || null;
}

/**
 * Fallback error handler for img tags to gracefully retry alternative Google Drive CDN endpoints or neutral placeholder
 */
export function handleImageError(
  e: React.SyntheticEvent<HTMLImageElement, Event>,
  originalUrl?: string
) {
  const target = e.currentTarget;
  if (!target) return;
  const currentSrc = target.src || '';

  const fileId = extractGoogleDriveFileId(originalUrl || currentSrc);
  if (fileId) {
    if (!currentSrc.includes(`lh3.googleusercontent.com/d/${fileId}`)) {
      target.src = `https://lh3.googleusercontent.com/d/${fileId}`;
      return;
    }
    if (!currentSrc.includes(`drive.google.com/thumbnail?id=${fileId}`)) {
      target.src = `https://drive.google.com/thumbnail?id=${fileId}&sz=w2560`;
      return;
    }
    if (!currentSrc.includes(`drive.google.com/uc?export=view`)) {
      target.src = `https://drive.google.com/uc?export=view&id=${fileId}`;
      return;
    }
  }

  if (target.src !== NEUTRAL_PRODUCT_PLACEHOLDER) {
    target.src = NEUTRAL_PRODUCT_PLACEHOLDER;
  }
}

/**
 * Optimizes an image URL for lightning-fast delivery while preserving 100% crystal-clear sharpness and original high resolution
 */
export function getOptimizedImageUrl(url?: string, width = 800): string {
  if (!url || typeof url !== 'string' || !url.trim()) {
    return NEUTRAL_PRODUCT_PLACEHOLDER;
  }

  const trimmed = url.trim();

  // Preserve Base64, Blob, and internal media:// references intact without quality loss
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('media://')) {
    return trimmed;
  }

  // Convert Google Drive sharing links to fast direct-CDN streaming URLs (lh3.googleusercontent.com is Google's direct public CDN)
  if (
    trimmed.includes('drive.google.com') ||
    trimmed.includes('docs.google.com') ||
    trimmed.includes('googleusercontent.com')
  ) {
    const fileId = extractGoogleDriveFileId(trimmed);
    if (fileId) {
      return `https://lh3.googleusercontent.com/d/${fileId}`;
    }
  }

  // Convert Dropbox share links to raw direct file streams
  if (url.includes('dropbox.com')) {
    return url.replace('dl=0', 'raw=1').replace('?dl=1', '?raw=1');
  }

  // Unsplash images: deliver crystal-clear sharpness and preserve original high resolution (q=95, max clarity)
  if (url.includes('images.unsplash.com')) {
    try {
      const parsed = new URL(url);
      parsed.searchParams.set('auto', 'format');
      parsed.searchParams.set('fit', 'crop');
      // Preserve maximum high-definition visual fidelity
      const existingQ = parsed.searchParams.get('q');
      if (!existingQ || Number(existingQ) < 90) {
        parsed.searchParams.set('q', '95');
      }
      const existingW = parsed.searchParams.get('w');
      if (!existingW || Number(existingW) < 1200) {
        parsed.searchParams.set('w', String(Math.max(width * 2, 1600)));
      }
      return parsed.toString();
    } catch {
      return url;
    }
  }

  return url;
}

/**
 * Preload a single image into the browser's HTTP / memory cache
 */
export function preloadImage(url?: string, width = 400): Promise<void> {
  if (!url || typeof url !== 'string' || !url.trim() || url.startsWith('media://')) {
    return Promise.resolve();
  }

  const cleanUrl = getOptimizedImageUrl(url, width);
  if (loadedImageUrls.has(cleanUrl)) {
    return Promise.resolve();
  }

  if (pendingPreloads.has(cleanUrl)) {
    return pendingPreloads.get(cleanUrl)!;
  }

  const promise = new Promise<void>((resolve) => {
    if (typeof window === 'undefined') {
      resolve();
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.src = cleanUrl;
    img.onload = () => {
      loadedImageUrls.add(cleanUrl);
      pendingPreloads.delete(cleanUrl);
      resolve();
    };
    img.onerror = () => {
      pendingPreloads.delete(cleanUrl);
      resolve();
    };
  });

  pendingPreloads.set(cleanUrl, promise);
  return promise;
}

let activeThumbnailPreloadCancel: (() => void) | null = null;

/**
 * Preload ONLY the top above-the-fold product thumbnails (max 4) gently during idle time.
 * Below-the-fold product images rely on native `<img loading="lazy">` so `/` boot never floods the network.
 */
export function preloadProductThumbnailBatch(
  products: Array<{ images?: string[]; colors?: Array<{ imageUrl?: string }> }>
): void {
  if (activeThumbnailPreloadCancel) {
    activeThumbnailPreloadCancel();
    activeThumbnailPreloadCancel = null;
  }
  if (!Array.isArray(products) || products.length === 0 || typeof window === 'undefined') return;

  const topVisible = products.slice(0, 4);
  const run = () => {
    activeThumbnailPreloadCancel = null;
    topVisible.forEach((p) => {
      const firstImg = p.images?.[0];
      if (firstImg && !firstImg.startsWith('data:') && !firstImg.startsWith('media://')) {
        preloadImage(firstImg, 360);
      }
    });
  };

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (handle: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(run, { timeout: 1200 });
    activeThumbnailPreloadCancel = () => {
      win.cancelIdleCallback?.(id);
    };
  } else {
    const id = win.setTimeout(run, 300);
    activeThumbnailPreloadCancel = () => win.clearTimeout(id);
  }
}

export function isImagePreloaded(url?: string, width = 400): boolean {
  if (!url) return false;
  const cleanUrl = getOptimizedImageUrl(url, width);
  return loadedImageUrls.has(cleanUrl);
}

export function markImageLoaded(url?: string, width = 400): void {
  if (url) {
    const cleanUrl = getOptimizedImageUrl(url, width);
    loadedImageUrls.add(cleanUrl);
  }
}
