import type { ChatBotConversation } from '../types/index.ts';

export type InboxChannelKey =
  | 'all'
  | 'website'
  | 'messenger'
  | 'whatsapp'
  | 'instagram'
  | 'tiktok'
  | 'comments'
  | 'other';

export type SpecificChannelKey = Exclude<InboxChannelKey, 'all'>;

export const MESSAGE_CHANNEL_ORDER: InboxChannelKey[] = [
  'all',
  'website',
  'messenger',
  'whatsapp',
  'instagram',
  'tiktok',
  'other',
];

export const CHANNEL_ORDER: InboxChannelKey[] = [
  'all',
  'website',
  'messenger',
  'whatsapp',
  'instagram',
  'tiktok',
  'comments',
  'other',
];

export const CHANNEL_META: Record<
  InboxChannelKey,
  { labelBn: string; labelEn: string }
> = {
  all: { labelBn: 'সব', labelEn: 'All' },
  website: { labelBn: 'ওয়েবসাইট', labelEn: 'Website' },
  messenger: { labelBn: 'Messenger', labelEn: 'Messenger' },
  whatsapp: { labelBn: 'WhatsApp', labelEn: 'WhatsApp' },
  instagram: { labelBn: 'Instagram', labelEn: 'Instagram' },
  tiktok: { labelBn: 'TikTok', labelEn: 'TikTok' },
  comments: { labelBn: 'কমেন্ট', labelEn: 'Comments' },
  other: { labelBn: 'অন্যান্য', labelEn: 'Other' },
};

const GENERIC_CUSTOMER_NAMES = new Set([
  '',
  'ভিজিটর',
  'অজ্ঞাত ভিজিটর',
  'স্টোরফ্রন্ট ক্রেতা',
  'ক্রেতা',
  'কাস্টমার',
  'messenger ক্রেতা',
  'messenger customer',
  'facebook user',
  'whatsapp ক্রেতা',
  'whatsapp customer',
  'instagram ক্রেতা',
  'instagram customer',
  'tiktok ক্রেতা',
  'tiktok customer',
  'কমেন্টার',
  'guest',
  'visitor',
  'unknown',
  'customer',
]);

export function isGenericCustomerName(name?: string | null): boolean {
  const clean = String(name || '').trim().toLowerCase();
  if (!clean) return true;
  if (GENERIC_CUSTOMER_NAMES.has(clean)) return true;
  if (/^(messenger|whatsapp|instagram|tiktok)\s*(ক্রেতা|customer|user)$/i.test(clean)) return true;
  return false;
}

/**
 * Resolves the canonical inbox channel for any conversation record.
 */
export function resolveConversationChannel(
  conv?: Partial<ChatBotConversation> | null
): SpecificChannelKey {
  if (!conv) return 'website';
  const rawCh = String(conv.channel || conv.channelLabel || '').trim().toLowerCase();
  const id = String(conv.id || '').trim().toLowerCase();

  if (
    conv.isComment ||
    Boolean(conv.commentId) ||
    rawCh === 'comment' ||
    rawCh === 'comments' ||
    rawCh === 'fb_comment' ||
    rawCh === 'ig_comment' ||
    rawCh.includes('কমেন্ট') ||
    id.startsWith('comment-') ||
    id.startsWith('fb-comment-') ||
    id.startsWith('ig-comment-')
  ) {
    return 'comments';
  }

  if (
    rawCh.includes('messenger') ||
    rawCh === 'fb_dm' ||
    rawCh === 'facebook' ||
    Boolean(conv.messengerPsid) ||
    id.startsWith('messenger-')
  ) {
    return 'messenger';
  }

  if (
    rawCh.includes('whatsapp') ||
    rawCh === 'wa' ||
    id.startsWith('whatsapp-') ||
    id.startsWith('wa-')
  ) {
    return 'whatsapp';
  }

  if (
    rawCh.includes('instagram') ||
    rawCh === 'ig' ||
    rawCh === 'ig_dm' ||
    id.startsWith('instagram-') ||
    id.startsWith('ig-')
  ) {
    return 'instagram';
  }

  if (
    rawCh.includes('tiktok') ||
    rawCh === 'tt' ||
    id.startsWith('tiktok-') ||
    id.startsWith('tt-')
  ) {
    return 'tiktok';
  }

  if (
    !rawCh ||
    rawCh === 'web' ||
    rawCh === 'website' ||
    rawCh === 'storefront' ||
    rawCh === 'widget' ||
    rawCh === 'chat' ||
    rawCh.includes('ওয়েব')
  ) {
    return 'website';
  }

  return 'other';
}

export function getConversationShortId(conv?: Partial<ChatBotConversation> | null): string {
  if (!conv) return '0000';
  const raw = String(
    conv.messengerPsid ||
      conv.commentId ||
      conv.id ||
      ''
  )
    .replace(/^(messenger|whatsapp|wa|instagram|ig|tiktok|tt|comment|fb-comment|ig-comment|cust)-/i, '')
    .trim();
  const clean = raw.replace(/[^a-zA-Z0-9]/g, '');
  if (!clean) return '0000';
  return clean.slice(-4).toUpperCase();
}

/**
 * Displays the customer's real channel profile name when available;
 * falls back to a generic channel label WITH a short #XXXX suffix so two
 * customers are always distinguishable.
 */
export function resolveCustomerDisplayName(
  conv?: Partial<ChatBotConversation> | null
): string {
  if (!conv) return 'ভিজিটর #0000';
  const candidates = [
    conv.customerName,
    conv.profileName,
    conv.username,
    conv.sessionMemory?.collectedName,
  ];
  for (const cand of candidates) {
    const trimmed = String(cand || '').trim();
    if (!isGenericCustomerName(trimmed)) {
      return trimmed;
    }
  }

  const channel = resolveConversationChannel(conv);
  const shortId = getConversationShortId(conv);
  const phone = String(conv.customerPhone || '').trim();
  const hasRealPhone = Boolean(phone && phone !== 'ভিজিটর' && phone.toLowerCase() !== 'unknown');

  switch (channel) {
    case 'messenger':
      return `Messenger ক্রেতা #${shortId}`;
    case 'whatsapp':
      return hasRealPhone ? phone : `WhatsApp ক্রেতা #${shortId}`;
    case 'instagram':
      return `Instagram #${shortId}`;
    case 'tiktok':
      return `TikTok #${shortId}`;
    case 'comments':
      return `কমেন্টার #${shortId}`;
    case 'other':
      return hasRealPhone ? phone : `ক্রেতা #${shortId}`;
    case 'website':
    default:
      return hasRealPhone ? phone : `ভিজিটর #${shortId}`;
  }
}

export function getCommentContextLabel(
  conv?: Partial<ChatBotConversation> | null
): string | null {
  if (!conv || resolveConversationChannel(conv) !== 'comments') return null;
  const postTitle = String(conv.postTitle || '').trim();
  if (postTitle) return `পোস্ট: ${postTitle}`;
  const videoTitle = String(conv.videoTitle || '').trim();
  if (videoTitle) return `ভিডিও: ${videoTitle}`;
  if (conv.postId) return `পোস্ট #${String(conv.postId).slice(-4).toUpperCase()}`;
  return null;
}

export interface InboxChannelCounts {
  total: Record<InboxChannelKey, number>;
  unread: Record<InboxChannelKey, number>;
}

export function computeChannelCounts(
  convs: ChatBotConversation[] = []
): InboxChannelCounts {
  const total: Record<InboxChannelKey, number> = {
    all: 0,
    website: 0,
    messenger: 0,
    whatsapp: 0,
    instagram: 0,
    tiktok: 0,
    comments: 0,
    other: 0,
  };
  const unread: Record<InboxChannelKey, number> = {
    all: 0,
    website: 0,
    messenger: 0,
    whatsapp: 0,
    instagram: 0,
    tiktok: 0,
    comments: 0,
    other: 0,
  };

  for (const c of convs) {
    const ch = resolveConversationChannel(c);
    const hasUnread = (c.unreadCount || 0) > 0;
    total[ch] += 1;
    if (hasUnread) {
      unread[ch] += 1;
    }
    if (ch !== 'comments') {
      total.all += 1;
      if (hasUnread) {
        unread.all += 1;
      }
    }
  }
  return { total, unread };
}

/**
 * Returns visible icon-only message channel filter chips (7 icons).
 * Facebook comments are rendered separately as a prominent standalone "কমেন্ট" button below this row.
 */
export function getVisibleChannelChips(
  _total?: Record<InboxChannelKey, number>,
  _connectedChannels?: Set<SpecificChannelKey>
): InboxChannelKey[] {
  return [...MESSAGE_CHANNEL_ORDER];
}
