const NEUTRAL_PRODUCT_PLACEHOLDER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='600' height='600' viewBox='0 0 600 600'%3E%3Crect width='600' height='600' fill='%23f1f5f9'/%3E%3C/svg%3E";

const memoryCache = new Map<string, string>();

/**
 * Synchronous media lookup from memory/localStorage without importing Firebase SDK.
 */
export function getSynchronouslyResolvedMedia(mediaUrl: string): string | null {
  if (!mediaUrl || typeof mediaUrl !== 'string' || !mediaUrl.startsWith('media://')) {
    return mediaUrl || null;
  }
  const mediaId = mediaUrl.replace('media://productImageMedia/', '').replace('media://', '');
  if (memoryCache.has(mediaId)) {
    return memoryCache.get(mediaId)!;
  }
  try {
    const cached = localStorage.getItem(`kenax_img_media_${mediaId}`);
    if (cached) {
      memoryCache.set(mediaId, cached);
      return cached;
    }
  } catch {}
  return null;
}

/**
 * Resolves a media:// URL lazily loading the Firebase media resolver only when uncached.
 */
export async function resolveOriginalImageMedia(
  mediaUrl: string,
  productId?: string
): Promise<string> {
  if (!mediaUrl || typeof mediaUrl !== 'string' || !mediaUrl.startsWith('media://')) {
    return mediaUrl || NEUTRAL_PRODUCT_PLACEHOLDER;
  }
  const syncHit = getSynchronouslyResolvedMedia(mediaUrl);
  if (syncHit && syncHit.startsWith('data:image')) {
    return syncHit;
  }
  const { resolveOriginalImageMedia: resolveRemote } = await import('./firebase');
  const resolved = await resolveRemote(mediaUrl, productId);
  if (resolved && resolved.startsWith('data:image')) {
    const mediaId = mediaUrl.replace('media://productImageMedia/', '').replace('media://', '');
    memoryCache.set(mediaId, resolved);
  }
  return resolved;
}
