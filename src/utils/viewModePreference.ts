export type AdminListViewMode = 'card' | 'table';
export type AdminViewModeTabKey = 'variants' | 'brands' | 'landing-pages';
export type LandingPagePreviewDevice = 'desktop' | 'mobile';

const STORAGE_PREFIX = 'kenax_admin_view_mode_v1';
const LP_PREVIEW_PREFIX = 'kenax_lp_preview_device_v1';

function normalizeUserScope(userScope?: string | null): string {
  const cleanScope = String(userScope || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9@._-]+/g, '_');
  return cleanScope || 'default';
}

export function buildUserViewModeKey(tabKey: AdminViewModeTabKey, userScope?: string | null): string {
  return `${STORAGE_PREFIX}:${tabKey}:${normalizeUserScope(userScope)}`;
}

export function loadUserViewMode(
  tabKey: AdminViewModeTabKey,
  userScope?: string | null,
  storage?: Pick<Storage, 'getItem'> | null
): AdminListViewMode {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return 'card';
    const raw = store.getItem(buildUserViewModeKey(tabKey, userScope));
    return raw === 'table' ? 'table' : 'card';
  } catch {
    return 'card';
  }
}

export function saveUserViewMode(
  tabKey: AdminViewModeTabKey,
  mode: AdminListViewMode,
  userScope?: string | null,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(buildUserViewModeKey(tabKey, userScope), mode);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function buildLandingPagePreviewDeviceKey(userScope?: string | null): string {
  return `${LP_PREVIEW_PREFIX}:${normalizeUserScope(userScope)}`;
}

export function loadLandingPagePreviewDevice(
  userScope?: string | null,
  storage?: Pick<Storage, 'getItem'> | null
): LandingPagePreviewDevice {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return 'mobile';
    const raw = store.getItem(buildLandingPagePreviewDeviceKey(userScope));
    return raw === 'desktop' ? 'desktop' : 'mobile';
  } catch {
    return 'mobile';
  }
}

export function saveLandingPagePreviewDevice(
  device: LandingPagePreviewDevice,
  userScope?: string | null,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return;
    store.setItem(buildLandingPagePreviewDeviceKey(userScope), device);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

