import type {
  MessengerButtonsConfig,
  MessengerButtonsSyncStatus,
  MessengerIceBreakerItem,
  MessengerIceBreakerReplyMode,
  MessengerPersistentMenuItem,
  MessengerQuickReplyChip,
  SiteSettings,
} from '../types';

export const MAX_ICE_BREAKERS = 4;
export const MAX_ICE_BREAKER_QUESTION_LEN = 80;
export const MAX_ICE_BREAKER_FIXED_REPLY_LEN = 640;
export const MAX_CUSTOM_QUICK_REPLIES = 6;
export const MAX_QUICK_REPLY_LABEL_LEN = 30;
export const MAX_PERSISTENT_MENU_ITEMS = 5;
export const MAX_PERSISTENT_MENU_TITLE_LEN = 30;
export const MAX_PERSISTENT_MENU_URL_LEN = 300;

export const DEFAULT_MESSENGER_ICE_BREAKERS: MessengerIceBreakerItem[] = [
  {
    id: 'ib-delivery',
    question: 'ডেলিভারি চার্জ কত?',
    enabled: true,
    replyMode: 'fixed',
    fixedReply:
      'ঢাকার ভেতরে ডেলিভারি চার্জ ৭০ টাকা এবং ঢাকার বাইরে ১৩০ টাকা। অর্ডার কনফার্ম করলে ২৪-৭২ ঘণ্টার মধ্যে ডেলিভারি হয়।',
    payload: 'IB_DELIVERY_CHARGE',
  },
  {
    id: 'ib-offers',
    question: 'অফার আছে?',
    enabled: true,
    replyMode: 'fixed',
    fixedReply:
      'আমাদের চলমান সব অফার ও ডিসকাউন্ট দেখতে শপ পেজ ভিজিট করুন অথবা আপনার পছন্দের পণ্যের নাম বলুন।',
    payload: 'IB_OFFERS',
  },
  {
    id: 'ib-order',
    question: 'অর্ডার কিভাবে করবো?',
    enabled: true,
    replyMode: 'fixed',
    fixedReply:
      'পছন্দের পণ্যের নাম বা ছবি, আপনার নাম, সম্পূর্ণ ঠিকানা ও মোবাইল নম্বর পাঠিয়ে দিন — আমরাই আপনার অর্ডার কনফার্ম করে দেব।',
    payload: 'IB_HOW_TO_ORDER',
  },
  {
    id: 'ib-payment',
    question: 'পেমেন্ট কিভাবে?',
    enabled: true,
    replyMode: 'fixed',
    fixedReply:
      'আমাদের এখানে ক্যাশ অন ডেলিভারি (পণ্য হাতে পেয়ে টাকা) এবং বিকাশ/নগদে পেমেন্ট করার সুবিধা রয়েছে।',
    payload: 'IB_PAYMENT_METHOD',
  },
];

export const DEFAULT_MESSENGER_QUICK_REPLIES: MessengerQuickReplyChip[] = [
  {
    id: 'qr-popular',
    label: 'জনপ্রিয় পণ্য দেখান',
    enabled: true,
    payload: 'QR_POPULAR_PRODUCTS',
    isDefault: true,
  },
  {
    id: 'qr-offers',
    label: 'অফার দেখান',
    enabled: true,
    payload: 'QR_SHOW_OFFERS',
    isDefault: true,
  },
  {
    id: 'qr-delivery',
    label: 'ডেলিভারি চার্জ',
    enabled: true,
    payload: 'QR_DELIVERY_CHARGE',
    isDefault: true,
  },
  {
    id: 'qr-order',
    label: 'অর্ডার করতে চাই',
    enabled: true,
    payload: 'QR_START_ORDER',
    isDefault: true,
  },
];

export function resolveDefaultStoreBaseUrl(siteSettings?: Partial<SiteSettings>): string {
  const candidates = [
    (siteSettings as any)?.websiteUrl,
    (siteSettings as any)?.storeUrl,
    (siteSettings as any)?.siteUrl,
  ];
  for (const raw of candidates) {
    const cleaned = String(raw || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(cleaned)) return cleaned;
  }
  return 'https://kenaxbd.com';
}

export function getDefaultPersistentMenu(
  siteSettings?: Partial<SiteSettings>
): MessengerPersistentMenuItem[] {
  const base = resolveDefaultStoreBaseUrl(siteSettings);
  return [
    {
      id: 'pm-website',
      title: 'ওয়েবসাইট',
      url: base,
      enabled: true,
    },
    {
      id: 'pm-offers',
      title: 'অফার',
      url: `${base}/shop?offer=1`,
      enabled: true,
    },
    {
      id: 'pm-contact',
      title: 'যোগাযোগ',
      url: `${base}/contact`,
      enabled: true,
    },
  ];
}

export function getDefaultMessengerButtonsConfig(
  siteSettings?: Partial<SiteSettings>
): MessengerButtonsConfig {
  return {
    iceBreakersEnabled: true,
    iceBreakers: DEFAULT_MESSENGER_ICE_BREAKERS.map((item) => ({ ...item })),
    quickRepliesEnabled: true,
    quickReplies: DEFAULT_MESSENGER_QUICK_REPLIES.map((item) => ({ ...item })),
    persistentMenuEnabled: true,
    persistentMenu: getDefaultPersistentMenu(siteSettings),
    messengerSyncStatus: 'not_synced',
    messengerSyncedAt: null,
    messengerSyncError: null,
    messengerSyncedConfigHash: null,
  };
}

export function isValidMessengerMenuUrl(rawUrl: string): boolean {
  const url = String(rawUrl || '').trim();
  if (!url) return false;
  if (url.length > MAX_PERSISTENT_MENU_URL_LEN) return false;
  if (url.startsWith('/')) return !url.startsWith('//');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildSafePayload(prefix: string, id: string, fallbackIndex: number): string {
  const cleanId = String(id || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleanId ? `${prefix}_${cleanId}`.slice(0, 80) : `${prefix}_${fallbackIndex + 1}`;
}

function normalizeIceBreakerItem(
  raw: any,
  index: number
): MessengerIceBreakerItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const id =
    String(raw.id || '').trim().slice(0, 64) || `ib-${index + 1}`;
  const question = String(raw.question || '').trim().slice(0, MAX_ICE_BREAKER_QUESTION_LEN);
  const replyMode: MessengerIceBreakerReplyMode =
    raw.replyMode === 'ai' ? 'ai' : 'fixed';
  const fixedReply = String(raw.fixedReply ?? '').slice(0, MAX_ICE_BREAKER_FIXED_REPLY_LEN);
  const payload =
    String(raw.payload || '').trim().slice(0, 80) ||
    buildSafePayload('IB', id, index);
  return {
    id,
    question,
    enabled: raw.enabled !== false,
    replyMode,
    fixedReply,
    payload,
  };
}

function normalizeQuickReplyChip(
  raw: any,
  index: number,
  defaultIds: Set<string>
): MessengerQuickReplyChip | null {
  if (!raw || typeof raw !== 'object') return null;
  const id =
    String(raw.id || '').trim().slice(0, 64) || `qr-custom-${index + 1}`;
  const label = String(raw.label || '').trim().slice(0, MAX_QUICK_REPLY_LABEL_LEN);
  if (!label) return null;
  const isDefault = Boolean(raw.isDefault || defaultIds.has(id));
  const payload =
    String(raw.payload || '').trim().slice(0, 80) ||
    buildSafePayload('QR', id, index);
  return {
    id,
    label,
    enabled: raw.enabled !== false,
    payload,
    ...(isDefault ? { isDefault: true } : {}),
  };
}

function normalizePersistentMenuItem(
  raw: any,
  index: number
): MessengerPersistentMenuItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim().slice(0, 64) || `pm-${index + 1}`;
  const title = String(raw.title || '').trim().slice(0, MAX_PERSISTENT_MENU_TITLE_LEN);
  const url = String(raw.url || '').trim().slice(0, MAX_PERSISTENT_MENU_URL_LEN);
  return {
    id,
    title,
    url,
    enabled: raw.enabled !== false,
  };
}

export function normalizeMessengerButtonsConfig(
  raw?: Partial<MessengerButtonsConfig> | null,
  siteSettings?: Partial<SiteSettings>
): MessengerButtonsConfig {
  const defaults = getDefaultMessengerButtonsConfig(siteSettings);
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const defaultQrIds = new Set(DEFAULT_MESSENGER_QUICK_REPLIES.map((d) => d.id));

  const iceBreakers = Array.isArray(raw.iceBreakers)
    ? raw.iceBreakers
        .slice(0, MAX_ICE_BREAKERS)
        .map((item, idx) => normalizeIceBreakerItem(item, idx))
        .filter((x): x is MessengerIceBreakerItem => Boolean(x))
    : defaults.iceBreakers;

  const rawQrList = Array.isArray(raw.quickReplies)
    ? raw.quickReplies
        .map((item, idx) => normalizeQuickReplyChip(item, idx, defaultQrIds))
        .filter((x): x is MessengerQuickReplyChip => Boolean(x))
    : null;

  let quickReplies: MessengerQuickReplyChip[];
  if (rawQrList) {
    // Ensure default chips are always represented (preserving saved toggle state),
    // and cap custom additions at MAX_CUSTOM_QUICK_REPLIES.
    const byId = new Map<string, MessengerQuickReplyChip>();
    const customs: MessengerQuickReplyChip[] = [];
    for (const chip of rawQrList) {
      if (defaultQrIds.has(chip.id)) {
        byId.set(chip.id, { ...chip, isDefault: true });
      } else if (!chip.isDefault && customs.length < MAX_CUSTOM_QUICK_REPLIES) {
        customs.push({ ...chip, isDefault: false });
      } else if (chip.isDefault && !byId.has(chip.id)) {
        byId.set(chip.id, { ...chip, isDefault: true });
      }
    }
    const mergedDefaults = DEFAULT_MESSENGER_QUICK_REPLIES.map((def) =>
      byId.has(def.id) ? byId.get(def.id)! : { ...def }
    );
    quickReplies = [...mergedDefaults, ...customs];
  } else {
    quickReplies = defaults.quickReplies;
  }

  const persistentMenu = Array.isArray(raw.persistentMenu)
    ? raw.persistentMenu
        .slice(0, MAX_PERSISTENT_MENU_ITEMS)
        .map((item, idx) => normalizePersistentMenuItem(item, idx))
        .filter((x): x is MessengerPersistentMenuItem => Boolean(x))
    : defaults.persistentMenu;

  const rawSyncStatus = raw.messengerSyncStatus;
  const messengerSyncStatus: MessengerButtonsSyncStatus =
    rawSyncStatus === 'synced' ||
    rawSyncStatus === 'out_of_sync' ||
    rawSyncStatus === 'error'
      ? rawSyncStatus
      : 'not_synced';

  return {
    iceBreakersEnabled: raw.iceBreakersEnabled !== false,
    iceBreakers,
    quickRepliesEnabled: raw.quickRepliesEnabled !== false,
    quickReplies,
    persistentMenuEnabled: raw.persistentMenuEnabled !== false,
    persistentMenu,
    ...(typeof raw.updatedAt === 'string' && raw.updatedAt.trim()
      ? { updatedAt: raw.updatedAt.trim() }
      : {}),
    ...(typeof raw.updatedBy === 'string' && raw.updatedBy.trim()
      ? { updatedBy: raw.updatedBy.trim() }
      : {}),
    messengerSyncStatus,
    messengerSyncedAt:
      typeof raw.messengerSyncedAt === 'string' && raw.messengerSyncedAt.trim()
        ? raw.messengerSyncedAt.trim()
        : null,
    messengerSyncError:
      typeof raw.messengerSyncError === 'string' && raw.messengerSyncError.trim()
        ? raw.messengerSyncError.trim()
        : null,
    messengerSyncedConfigHash:
      typeof raw.messengerSyncedConfigHash === 'string' &&
      raw.messengerSyncedConfigHash.trim()
        ? raw.messengerSyncedConfigHash.trim()
        : null,
  };
}

/**
 * Deterministic lightweight hash of button content only (excludes metadata/timestamps)
 * so the UI can truthfully report whether saved settings match the last Worker Graph API sync.
 */
export function computeMessengerButtonsConfigHash(
  config: MessengerButtonsConfig
): string {
  const payload = JSON.stringify({
    iceBreakersEnabled: config.iceBreakersEnabled !== false,
    iceBreakers: (config.iceBreakers || []).map((ib) => ({
      id: ib.id,
      question: ib.question.trim(),
      enabled: ib.enabled !== false,
      replyMode: ib.replyMode === 'ai' ? 'ai' : 'fixed',
      fixedReply: (ib.fixedReply || '').trim(),
      payload: ib.payload,
    })),
    quickRepliesEnabled: config.quickRepliesEnabled !== false,
    quickReplies: (config.quickReplies || []).map((qr) => ({
      id: qr.id,
      label: qr.label.trim(),
      enabled: qr.enabled !== false,
      payload: qr.payload,
    })),
    persistentMenuEnabled: config.persistentMenuEnabled !== false,
    persistentMenu: (config.persistentMenu || []).map((pm) => ({
      id: pm.id,
      title: pm.title.trim(),
      url: pm.url.trim(),
      enabled: pm.enabled !== false,
    })),
  });
  let h1 = 5381;
  let h2 = 52711;
  for (let i = 0; i < payload.length; i += 1) {
    const ch = payload.charCodeAt(i);
    h1 = (h1 * 33) ^ ch;
    h2 = (h2 * 33) ^ ch;
  }
  return `${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`;
}

export function sanitizeMessengerButtonsForSave(
  draft: MessengerButtonsConfig,
  previousSaved?: Partial<MessengerButtonsConfig> | null,
  meta?: { updatedBy?: string; nowIso?: string }
): MessengerButtonsConfig {
  const normalized = normalizeMessengerButtonsConfig(draft);
  const cleaned: MessengerButtonsConfig = {
    ...normalized,
    iceBreakers: normalized.iceBreakers
      .map((ib, idx) => ({
        ...ib,
        question: ib.question.trim(),
        fixedReply: ib.fixedReply.trim(),
        payload: ib.payload || buildSafePayload('IB', ib.id, idx),
      }))
      .slice(0, MAX_ICE_BREAKERS),
    quickReplies: normalized.quickReplies.map((qr, idx) => ({
      ...qr,
      label: qr.label.trim(),
      payload: qr.payload || buildSafePayload('QR', qr.id, idx),
    })),
    persistentMenu: normalized.persistentMenu
      .map((pm) => ({
        ...pm,
        title: pm.title.trim(),
        url: pm.url.trim(),
      }))
      .slice(0, MAX_PERSISTENT_MENU_ITEMS),
    updatedAt: meta?.nowIso || new Date().toISOString(),
    ...(meta?.updatedBy ? { updatedBy: meta.updatedBy } : {}),
  };

  // Preserve honest Messenger sync metadata from previous saved record;
  // never falsely claim 'synced' on dashboard-only save.
  const prevHash = previousSaved?.messengerSyncedConfigHash || null;
  const prevSyncedAt = previousSaved?.messengerSyncedAt || null;
  const prevStatus = previousSaved?.messengerSyncStatus || 'not_synced';
  const nextHash = computeMessengerButtonsConfigHash(cleaned);

  if (prevStatus === 'synced' && prevSyncedAt && prevHash) {
    cleaned.messengerSyncedAt = prevSyncedAt;
    cleaned.messengerSyncedConfigHash = prevHash;
    cleaned.messengerSyncStatus = nextHash === prevHash ? 'synced' : 'out_of_sync';
    cleaned.messengerSyncError = null;
  } else {
    cleaned.messengerSyncedAt = prevSyncedAt;
    cleaned.messengerSyncedConfigHash = prevHash;
    cleaned.messengerSyncStatus =
      prevStatus === 'error' ? 'error' : 'not_synced';
    cleaned.messengerSyncError = previousSaved?.messengerSyncError || null;
  }

  return cleaned;
}

export interface MessengerSyncDisplay {
  status: MessengerButtonsSyncStatus;
  labelBn: string;
  detailBn: string;
  tone: 'neutral' | 'warning' | 'success' | 'danger';
}

export function resolveMessengerSyncDisplay(
  saved?: Partial<MessengerButtonsConfig> | null
): MessengerSyncDisplay {
  if (!saved || !saved.updatedAt) {
    return {
      status: 'not_synced',
      labelBn: 'Messenger-এ এখনো সেট হয়নি',
      detailBn:
        'ড্যাশবোর্ডে সংরক্ষণের পর Worker Graph API সিঙ্ক হলে Messenger-এ লাইভ হবে।',
      tone: 'neutral',
    };
  }

  const normalized = normalizeMessengerButtonsConfig(saved);
  const currentHash = computeMessengerButtonsConfigHash(normalized);

  if (normalized.messengerSyncStatus === 'error') {
    return {
      status: 'error',
      labelBn: 'Messenger-এ সেট ব্যর্থ',
      detailBn:
        normalized.messengerSyncError ||
        'সর্বশেষ সিঙ্ক ব্যর্থ হয়েছে — আবার Worker সিঙ্ক প্রয়োজন।',
      tone: 'danger',
    };
  }

  if (
    normalized.messengerSyncStatus === 'synced' &&
    normalized.messengerSyncedAt &&
    normalized.messengerSyncedConfigHash &&
    normalized.messengerSyncedConfigHash === currentHash
  ) {
    return {
      status: 'synced',
      labelBn: 'Messenger-এ সেট হয়েছে',
      detailBn: 'সংরক্ষিত সেটিংস বর্তমানে Messenger পেজে সক্রিয় রয়েছে।',
      tone: 'success',
    };
  }

  if (
    normalized.messengerSyncedAt ||
    normalized.messengerSyncStatus === 'out_of_sync'
  ) {
    return {
      status: 'out_of_sync',
      labelBn: 'পরিবর্তন হয়েছে — পুনরায় সেট বাকি',
      detailBn:
        'ড্যাশবোর্ডে নতুন সেটিংস সংরক্ষিত হয়েছে, তবে Messenger-এ এখনো আপডেট হয়নি।',
      tone: 'warning',
    };
  }

  return {
    status: 'not_synced',
    labelBn: 'Messenger-এ এখনো সেট হয়নি',
    detailBn:
      'ড্যাশবোর্ডে সংরক্ষিত আছে — Worker Graph API সিঙ্ক না হওয়া পর্যন্ত Messenger-এ দেখাবে না।',
    tone: 'warning',
  };
}
