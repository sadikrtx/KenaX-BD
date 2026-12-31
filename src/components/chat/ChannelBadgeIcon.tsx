import React from 'react';
import {
  Globe,
  LayoutGrid,
  MessageCircle,
  MessageSquareText,
} from 'lucide-react';
import {
  SiInstagram,
  SiMessenger,
  SiTiktok,
  SiWhatsapp,
} from 'react-icons/si';
import type { InboxChannelKey } from '../../lib/chatBotChannelHelpers';

export interface ChannelBadgeIconProps {
  channel: InboxChannelKey;
  className?: string;
  monochrome?: boolean;
}

export const ChannelBadgeIcon: React.FC<ChannelBadgeIconProps> = ({
  channel,
  className = 'w-3.5 h-3.5',
  monochrome = false,
}) => {
  const color = (hex: string) => (monochrome ? 'currentColor' : hex);
  switch (channel) {
    case 'messenger':
      return <SiMessenger className={className} color={color('#0084FF')} aria-hidden="true" />;
    case 'whatsapp':
      return <SiWhatsapp className={className} color={color('#25D366')} aria-hidden="true" />;
    case 'instagram':
      return <SiInstagram className={className} color={color('#E4405F')} aria-hidden="true" />;
    case 'tiktok':
      return (
        <SiTiktok
          className={`${className} ${monochrome ? 'text-current' : 'text-slate-900 dark:text-white'}`}
          aria-hidden="true"
        />
      );
    case 'comments':
      return (
        <MessageSquareText
          className={`${className} ${monochrome ? 'text-current' : 'text-amber-600'}`}
          aria-hidden="true"
        />
      );
    case 'website':
      return (
        <Globe
          className={`${className} ${monochrome ? 'text-current' : 'text-[#0F766E]'}`}
          aria-hidden="true"
        />
      );
    case 'other':
      return (
        <MessageCircle
          className={`${className} ${monochrome ? 'text-current' : 'text-slate-500'}`}
          aria-hidden="true"
        />
      );
    case 'all':
    default:
      return <LayoutGrid className={`${className} text-current`} aria-hidden="true" />;
  }
};
