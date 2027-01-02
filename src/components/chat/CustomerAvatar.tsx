import React, { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import type { ChatBotConversation, ChatBotMessage } from '../../types';
import {
  CHANNEL_META,
  isGenericCustomerName,
  resolveConversationChannel,
  resolveCustomerDisplayName,
  type InboxChannelKey,
} from '../../lib/chatBotChannelHelpers';
import {
  extractValidHttpUrl,
  resolveConversationProfilePicture,
  resolveMessageProfilePicture,
} from '../../lib/chatProfilePicture';
import { ChannelBadgeIcon } from './ChannelBadgeIcon';

export type CustomerAvatarSize = 'sm' | 'md' | 'lg';

export interface CustomerAvatarProps {
  conversation?: Partial<ChatBotConversation> | null;
  message?: Partial<ChatBotMessage> | null;
  pictureUrl?: string | null;
  displayName?: string | null;
  channel?: InboxChannelKey;
  size?: CustomerAvatarSize;
  showChannelBadge?: boolean;
  unread?: boolean;
  active?: boolean;
  activeTooltip?: string;
  loading?: 'lazy' | 'eager';
  badgeTestId?: string;
  className?: string;
}

const SIZE_CLASSES: Record<
  CustomerAvatarSize,
  { box: string; text: string; icon: string; badge: string; badgeIcon: string }
> = {
  sm: {
    box: 'w-7 h-7',
    text: 'text-[11px]',
    icon: 'w-3.5 h-3.5',
    badge: 'w-3.5 h-3.5',
    badgeIcon: 'w-2.5 h-2.5',
  },
  md: {
    box: 'w-10 h-10',
    text: 'text-[14px]',
    icon: 'w-4 h-4',
    badge: 'w-[20px] h-[20px]',
    badgeIcon: 'w-3 h-3',
  },
  lg: {
    box: 'w-11 h-11',
    text: 'text-[15px]',
    icon: 'w-5 h-5',
    badge: 'w-[21px] h-[21px]',
    badgeIcon: 'w-3.5 h-3.5',
  },
};

const AVATAR_TONE_PALETTES = [
  'bg-[#FDECEF] text-[#B23A55] dark:bg-[#B23A55]/20 dark:text-[#F48AA4]',
  'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300',
  'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
];

function getAvatarToneClass(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) % AVATAR_TONE_PALETTES.length;
  }
  return AVATAR_TONE_PALETTES[Math.abs(hash) % AVATAR_TONE_PALETTES.length];
}

function hasDistinctCustomerLabel(
  conv?: Partial<ChatBotConversation> | null,
  explicitName?: string | null
): boolean {
  const candidates = [
    conv?.customerName,
    conv?.profileName,
    conv?.username,
    conv?.sessionMemory?.collectedName,
  ];
  for (const c of candidates) {
    if (!isGenericCustomerName(c)) return true;
  }
  const phone = String(conv?.customerPhone || '').trim();
  if (phone && phone !== 'ভিজিটর' && phone.toLowerCase() !== 'unknown') {
    return true;
  }
  if (explicitName) {
    const clean = explicitName.trim();
    if (
      clean &&
      !isGenericCustomerName(clean) &&
      !/^(ভিজিটর|অজ্ঞাত ভিজিটর|কমেন্টার|ক্রেতা|Messenger ক্রেতা|WhatsApp ক্রেতা|Instagram|TikTok)\s*#[A-Z0-9]+$/i.test(
        clean
      )
    ) {
      return true;
    }
  }
  return false;
}

export const CustomerAvatar: React.FC<CustomerAvatarProps> = ({
  conversation,
  message,
  pictureUrl,
  displayName,
  channel,
  size = 'md',
  showChannelBadge = false,
  unread = false,
  active = false,
  activeTooltip,
  loading = 'lazy',
  badgeTestId,
  className = '',
}) => {
  const resolvedUrl =
    extractValidHttpUrl(pictureUrl) ||
    (message
      ? resolveMessageProfilePicture(message, conversation)
      : resolveConversationProfilePicture(conversation));

  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (failedUrl && failedUrl !== resolvedUrl) {
      setFailedUrl(null);
    }
  }, [resolvedUrl, failedUrl]);

  const effectiveName = (displayName || resolveCustomerDisplayName(conversation)).trim();
  const effectiveChannel = channel || resolveConversationChannel(conversation);
  const sizeSpec = SIZE_CLASSES[size];
  const toneKey = `${effectiveName}${conversation?.id || ''}`;
  const toneClass = getAvatarToneClass(toneKey);
  const showRealPhoto = Boolean(resolvedUrl && failedUrl !== resolvedUrl);

  const showNamedInitial = hasDistinctCustomerLabel(conversation, displayName);
  const fallbackChar = (
    effectiveName ||
    String(conversation?.customerPhone || '') ||
    'V'
  )
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <div
      data-testid="customer-avatar"
      className={`relative inline-flex shrink-0 ${className}`}
    >
      <div
        className={`${sizeSpec.box} rounded-full overflow-hidden flex items-center justify-center font-semibold select-none ring-1 ring-black/5 dark:ring-white/10 ${
          showRealPhoto
            ? 'bg-slate-100 dark:bg-slate-800'
            : `${sizeSpec.text} ${toneClass}`
        }`}
      >
        {showRealPhoto ? (
          <img
            src={resolvedUrl}
            alt={effectiveName || 'Customer'}
            loading={loading}
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => {
              if (resolvedUrl) setFailedUrl(resolvedUrl);
            }}
            className="w-full h-full object-cover object-center block"
          />
        ) : showNamedInitial && fallbackChar ? (
          <span>{fallbackChar}</span>
        ) : (
          <User className={sizeSpec.icon} aria-hidden="true" />
        )}
      </div>

      {showChannelBadge && (
        <span
          data-testid={badgeTestId}
          role="img"
          aria-label={CHANNEL_META[effectiveChannel].labelBn}
          title={CHANNEL_META[effectiveChannel].labelBn}
          className={`absolute -bottom-0.5 -right-0.5 ${sizeSpec.badge} rounded-full bg-white dark:bg-slate-900 ring-2 ring-white dark:ring-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.18)] border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-center`}
        >
          <ChannelBadgeIcon channel={effectiveChannel} className={sizeSpec.badgeIcon} />
        </span>
      )}

      {active && (
        <span
          data-testid="avatar-active-dot"
          role="img"
          aria-label={activeTooltip || 'সক্রিয়'}
          title={activeTooltip || 'সক্রিয়'}
          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}

      {!active && unread && (
        <span
          aria-label="অপঠিত"
          className="pointer-events-none absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  );
};
