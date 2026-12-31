import type {
  ChatBotCommentReplyType,
  ChatBotCommentRule,
  ChatBotToneConfig,
} from '../types';
import type {
  ChatBotKnowledgeItem,
  ChatBotKnowledgeSavePayload,
} from './chatBotApiClient';

export type KnowledgeOrigin = 'self_learned' | 'taught';
export type KnowledgeFilterKey =
  | 'all'
  | 'self_learned'
  | 'taught'
  | 'unverified'
  | 'disabled';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_FULL_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

export function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function resolveKnowledgeOrigin(item: Pick<ChatBotKnowledgeItem, 'origin'>): KnowledgeOrigin {
  return item.origin === 'self_learned' ? 'self_learned' : 'taught';
}

export function isKnowledgePendingVerify(
  item: Pick<ChatBotKnowledgeItem, 'origin' | 'verified'>
): boolean {
  return resolveKnowledgeOrigin(item) === 'self_learned' && item.verified !== true;
}

export function isKnowledgeVerified(
  item: Pick<ChatBotKnowledgeItem, 'origin' | 'verified'>
): boolean {
  if (resolveKnowledgeOrigin(item) === 'taught') return true;
  return item.verified === true;
}

export function parseItemSortTime(
  item: Pick<ChatBotKnowledgeItem, 'learnedAt' | 'createdAt' | 'updatedAt'>
): number {
  const candidates = [item.learnedAt, item.createdAt, item.updatedAt];
  for (const iso of candidates) {
    if (!iso) continue;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) return ms;
  }
  return 0;
}

export function sortSelfLearnedItems(items: ChatBotKnowledgeItem[]): ChatBotKnowledgeItem[] {
  return [...items].sort((a, b) => parseItemSortTime(b) - parseItemSortTime(a));
}

export function filterKnowledgeItems(
  items: ChatBotKnowledgeItem[],
  opts: {
    filter: KnowledgeFilterKey;
    category: string;
    query: string;
  }
): ChatBotKnowledgeItem[] {
  const q = String(opts.query || '').trim().toLowerCase();
  const cat = opts.category || 'all';

  return items.filter((item) => {
    const origin = resolveKnowledgeOrigin(item);
    if (opts.filter === 'self_learned' && origin !== 'self_learned') return false;
    if (opts.filter === 'taught' && origin !== 'taught') return false;
    if (opts.filter === 'unverified' && !isKnowledgePendingVerify(item)) return false;
    if (opts.filter === 'disabled' && item.enabled !== false) return false;

    if (cat !== 'all' && (item.category || 'general') !== cat) {
      return false;
    }

    if (!q) return true;
    const hay = [
      item.title,
      item.content,
      item.learnedFrom,
      item.verifiedBy,
      ...(Array.isArray(item.tags) ? item.tags : []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

export function buildKnowledgeFullSavePayload(
  existing: ChatBotKnowledgeItem | null | undefined,
  patch: Omit<Partial<ChatBotKnowledgeItem>, 'tags'> & {
    title: string;
    content: string;
    tags?: string[] | string;
  }
): ChatBotKnowledgeSavePayload {
  const merged: Record<string, any> = {
    ...(existing || {}),
    ...patch,
  };
  Object.keys(merged).forEach((k) => {
    if (merged[k] === undefined) delete merged[k];
  });
  return merged as ChatBotKnowledgeSavePayload;
}

export function buildVerifyKnowledgePayload(
  item: ChatBotKnowledgeItem,
  staffName: string,
  nowIso = new Date().toISOString()
): ChatBotKnowledgeSavePayload {
  const safeStaff = String(staffName || '').trim();
  return buildKnowledgeFullSavePayload(item, {
    id: item.id,
    title: item.title,
    content: item.content,
    verified: true,
    verifiedBy: safeStaff || item.verifiedBy || 'স্টাফ',
    verifiedAt: nowIso,
  });
}

export function buildEditedKnowledgePayload(
  existing: ChatBotKnowledgeItem | null | undefined,
  edits: {
    title: string;
    content: string;
    category: string;
    tags: string[] | string;
    enabled: boolean;
  },
  staffName: string,
  nowIso = new Date().toISOString()
): ChatBotKnowledgeSavePayload {
  if (!existing) {
    return {
      title: edits.title,
      content: edits.content,
      category: edits.category,
      tags: edits.tags,
      enabled: edits.enabled,
      origin: 'taught',
      verified: true,
    };
  }
  const isSelfLearned = resolveKnowledgeOrigin(existing) === 'self_learned';
  const safeStaff = String(staffName || '').trim();
  return buildKnowledgeFullSavePayload(existing, {
    id: existing.id,
    title: edits.title,
    content: edits.content,
    category: edits.category,
    tags: edits.tags,
    enabled: edits.enabled,
    ...(isSelfLearned
      ? {
          origin: 'self_learned',
          verified: true,
          verifiedBy: safeStaff || existing.verifiedBy || 'স্টাফ',
          verifiedAt: nowIso,
        }
      : {
          origin: existing.origin || 'taught',
        }),
  });
}

export type KnowledgeChannelKey =
  | 'website'
  | 'messenger'
  | 'comment'
  | 'whatsapp'
  | 'instagram'
  | 'tiktok';

const CHANNEL_LABEL_MAP: Record<KnowledgeChannelKey, string> = {
  website: 'ওয়েবসাইট',
  messenger: 'Messenger',
  comment: 'কমেন্ট',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  tiktok: 'TikTok',
};

export function normalizeKnowledgeChannel(raw?: string): KnowledgeChannelKey | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'website' || s === 'web' || s === 'storefront' || s === 'widget') return 'website';
  if (s === 'messenger' || s === 'facebook_messenger' || s === 'fb_messenger') return 'messenger';
  if (s === 'comment' || s === 'comments' || s === 'fb_comment' || s === 'facebook_comment') {
    return 'comment';
  }
  if (s === 'whatsapp' || s === 'wa') return 'whatsapp';
  if (s === 'instagram' || s === 'ig') return 'instagram';
  if (s === 'tiktok' || s === 'tt') return 'tiktok';
  return null;
}

export function getKnowledgeChannelLabel(raw?: string): string | null {
  const key = normalizeKnowledgeChannel(raw);
  return key ? CHANNEL_LABEL_MAP[key] : null;
}

export function formatKnowledgeDateBn(iso?: string): string | null {
  if (!iso || typeof iso !== 'string') return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = toBnDigits(d.getDate());
  const month = BN_FULL_MONTHS[d.getMonth()] || '';
  if (!month) return null;
  const nowYear = new Date().getFullYear();
  if (d.getFullYear() === nowYear) {
    return `${day} ${month}`;
  }
  return `${day} ${month} ${toBnDigits(d.getFullYear())}`;
}

export function formatKnowledgeSourceTextParts(item: ChatBotKnowledgeItem): string[] {
  const parts: string[] = [];
  const channelLabel = getKnowledgeChannelLabel(item.channel);
  if (channelLabel) parts.push(channelLabel);

  const dateStr = formatKnowledgeDateBn(item.learnedAt || item.createdAt || item.updatedAt);
  if (dateStr) parts.push(dateStr);

  if (
    item.learnSource === 'staff_reply' &&
    typeof item.learnedFrom === 'string' &&
    item.learnedFrom.trim()
  ) {
    parts.push(`${item.learnedFrom.trim()}-এর রিপ্লাই থেকে`);
  }

  return parts;
}

export function formatKnowledgeUsageParts(item: ChatBotKnowledgeItem): string[] {
  const parts: string[] = [];
  if (typeof item.seenCount === 'number' && Number.isFinite(item.seenCount) && item.seenCount >= 0) {
    parts.push(`কাস্টমার জিজ্ঞেস করেছে ${toBnDigits(item.seenCount)} বার`);
  }
  if (typeof item.useCount === 'number' && Number.isFinite(item.useCount) && item.useCount >= 0) {
    parts.push(`AI ব্যবহার করেছে ${toBnDigits(item.useCount)} বার`);
  }
  return parts;
}

export function computeKnowledgeSummaryStats(items: ChatBotKnowledgeItem[]): {
  total: number;
  selfLearned: number;
  taught: number;
  pendingVerify: number;
  disabled: number;
} {
  let selfLearned = 0;
  let taught = 0;
  let pendingVerify = 0;
  let disabled = 0;

  for (const item of items) {
    if (resolveKnowledgeOrigin(item) === 'self_learned') {
      selfLearned += 1;
      if (isKnowledgePendingVerify(item)) pendingVerify += 1;
    } else {
      taught += 1;
    }
    if (item.enabled === false) disabled += 1;
  }

  return {
    total: items.length,
    selfLearned,
    taught,
    pendingVerify,
    disabled,
  };
}

export const DEFAULT_CHATBOT_TONE: ChatBotToneConfig = {
  addressing: 'apni',
  style: 'polite_humble',
  length: 'short_clean',
};

export function normalizeChatBotTone(raw?: Partial<ChatBotToneConfig> | null): ChatBotToneConfig {
  return {
    addressing: raw?.addressing === 'tumi' ? 'tumi' : 'apni',
    style: raw?.style === 'friendly' ? 'friendly' : 'polite_humble',
    length: raw?.length === 'detailed' ? 'detailed' : 'short_clean',
  };
}

export const COMMENT_REPLY_TYPE_OPTIONS: Array<{
  value: ChatBotCommentReplyType;
  label: string;
}> = [
  { value: 'price', label: 'দাম জিজ্ঞেস' },
  { value: 'order', label: 'অর্ডার করতে চায়' },
  { value: 'delivery', label: 'ডেলিভারি জিজ্ঞেস' },
  { value: 'complaint', label: 'অভিযোগ' },
  { value: 'praise', label: 'প্রশংসা' },
  { value: 'spam', label: 'স্প্যাম বা বাজে কথা' },
  { value: 'other', label: 'অন্যান্য' },
];

export function getCommentReplyTypeLabel(type: ChatBotCommentReplyType | string): string {
  const found = COMMENT_REPLY_TYPE_OPTIONS.find((opt) => opt.value === type);
  return found ? found.label : 'অন্যান্য';
}

export function normalizeCommentRules(raw?: unknown): ChatBotCommentRule[] {
  if (!Array.isArray(raw)) return [];
  const validTypes = new Set<string>(COMMENT_REPLY_TYPE_OPTIONS.map((o) => o.value));
  return raw
    .filter((item): item is Record<string, any> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || `cr-${Math.random().toString(36).slice(2, 8)}`),
      commentType: (validTypes.has(String(item.commentType))
        ? String(item.commentType)
        : 'other') as ChatBotCommentReplyType,
      guidance: String(item.guidance || '').trim(),
      enabled: item.enabled !== false,
      ...(typeof item.createdAt === 'string' ? { createdAt: item.createdAt } : {}),
      ...(typeof item.updatedAt === 'string' ? { updatedAt: item.updatedAt } : {}),
    }))
    .filter((r) => Boolean(r.guidance));
}
