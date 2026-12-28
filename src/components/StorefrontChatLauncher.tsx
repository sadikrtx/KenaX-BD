import React, { useState, useCallback, useEffect } from 'react';
import { MessageCircle, MessageSquare, Bot, Sparkles, Headphones } from 'lucide-react';
import type { CustomerRecord, Order, Product, SiteSettings } from '../types';
import {
  INTEGRATIONS_UPDATED_EVENT,
  fetchStorefrontXadikWidgetConfig,
} from '../lib/integrationsApiClient.ts';

const LazyCustomerFloatingChat = React.lazy(() =>
  import('./CustomerFloatingChat').then((m) => ({ default: m.CustomerFloatingChat }))
);

interface StorefrontChatLauncherProps {
  currentCustomer: CustomerRecord | null;
  siteSettings: SiteSettings;
  onAddOrder?: (newOrder: Order) => Promise<Order | void> | void;
  products?: Product[];
  onOpenProductDetail?: (product: Product) => void;
  orders?: Order[];
  wishlist?: Product[];
  cart?: any[];
}

function getLauncherIcon(icon?: string) {
  switch (icon) {
    case 'message-square':
      return MessageSquare;
    case 'bot':
      return Bot;
    case 'sparkles':
      return Sparkles;
    case 'headphones':
      return Headphones;
    default:
      return MessageCircle;
  }
}

/**
 * Ultra-lightweight lazy storefront launcher (~2 KB).
 * Defers downloading & parsing the full CustomerFloatingChat bundle until the visitor's
 * FIRST interaction (click/pointer/keyboard) or configured auto-open delay.
 */
export const StorefrontChatLauncher: React.FC<StorefrontChatLauncherProps> = (props) => {
  const [activated, setActivated] = useState(false);
  const [autoOpened, setAutoOpened] = useState(false);
  const [xadikActive, setXadikActive] = useState(false);
  const appearance = props.siteSettings?.chatWidgetAppearance;

  useEffect(() => {
    let mounted = true;
    const syncXadik = async () => {
      try {
        const res = await fetchStorefrontXadikWidgetConfig();
        if (!mounted) return;
        setXadikActive(Boolean(res?.enabled && res?.widgetId));
      } catch {}
    };
    syncXadik();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, syncXadik);
    return () => {
      mounted = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, syncXadik);
    };
  }, []);

  const handleActivate = useCallback(() => {
    setActivated(true);
  }, []);

  useEffect(() => {
    if (props.siteSettings?.aiBotEnabled === false) return;
    if (!appearance?.autoOpenEnabled || activated) return;
    const delaySec = Math.max(1, Math.min(120, Number(appearance.autoOpenDelaySec) || 8));
    const timer = window.setTimeout(() => {
      setAutoOpened(true);
      setActivated(true);
    }, delaySec * 1000);
    return () => window.clearTimeout(timer);
  }, [appearance?.autoOpenEnabled, appearance?.autoOpenDelaySec, activated, props.siteSettings?.aiBotEnabled]);

  if (props.siteSettings?.aiBotEnabled === false) {
    return null;
  }

  if (activated) {
    return (
      <React.Suspense fallback={null}>
        <LazyCustomerFloatingChat {...props} defaultOpen={autoOpened} />
      </React.Suspense>
    );
  }

  const isLeft = appearance?.position === 'bottom-left';
  const bubbleColor = /^#[0-9a-fA-F]{3,8}$/.test(appearance?.bubbleColor || '')
    ? String(appearance?.bubbleColor)
    : '#B23A55';
  const showOnMobile = appearance?.showOnMobile !== false;
  const showUnreadDot = appearance?.unreadBadge !== false;
  const Icon = getLauncherIcon(appearance?.bubbleIcon);
  const configuredLabel =
    props.siteSettings?.aiAssistantSettings?.assistantName?.trim() ||
    props.siteSettings?.aiBotName?.trim() ||
    'KenaX AI Bot';
  const label = xadikActive ? 'XADIK AI' : configuredLabel;

  return (
    <div
      className={`fixed bottom-20 sm:bottom-6 z-40 ${isLeft ? 'left-4 sm:left-6' : 'right-4 sm:right-6'} ${
        showOnMobile ? 'block' : 'hidden sm:block'
      }`}
    >
      <button
        type="button"
        onClick={handleActivate}
        onPointerEnter={handleActivate}
        aria-label={label}
        title={label}
        style={{ backgroundColor: xadikActive ? '#0F766E' : bubbleColor }}
        className="relative w-13 h-13 sm:w-14 sm:h-14 rounded-full text-white shadow-lg flex items-center justify-center cursor-pointer transition-transform hover:scale-105 active:scale-95"
      >
        {xadikActive ? (
          <span className="text-lg font-black tracking-tight select-none">X</span>
        ) : (
          <Icon className="w-6 h-6" />
        )}
        {showUnreadDot && (
          <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 border-2 border-white" />
        )}
      </button>
    </div>
  );
};
