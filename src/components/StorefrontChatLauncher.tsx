import React, { useState, useCallback, useEffect } from 'react';
import { MessageCircle, MessageSquare, Bot, Sparkles, Headphones } from 'lucide-react';
import type { CustomerRecord, Order, Product, SiteSettings } from '../types';
import {
  INTEGRATIONS_UPDATED_EVENT,
  fetchStorefrontXadikWidgetConfig,
} from '../lib/integrationsApiClient.ts';
import { getEngineMeta, normalizeEngineKey } from '../lib/aiEngineRegistry';
import { IntegrationLogo } from './admin/integrations/IntegrationLogo';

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
  onAddToCart?: (
    product: Product,
    quantity?: number,
    variant?: string,
    customImage?: string,
    variantMeta?: {
      variantId?: string;
      variantAttributes?: Record<string, string>;
      selectedColor?: string;
      selectedSize?: string;
      price?: number;
    },
    options?: { openDrawer?: boolean }
  ) => boolean | void;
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
  const [botOff, setBotOff] = useState(false);
  const [activeProvider, setActiveProvider] = useState<string>('');
  const appearance = props.siteSettings?.chatWidgetAppearance;

  useEffect(() => {
    let mounted = true;
    const syncXadik = async () => {
      try {
        const res = await fetchStorefrontXadikWidgetConfig();
        if (!mounted) return;
        const providerStr = String(res?.activeProvider || '');
        setBotOff(Boolean(res?.botOff || normalizeEngineKey(providerStr) === 'off'));
        setXadikActive(Boolean(res?.enabled && res?.widgetId && res?.isActiveBrain !== false && !res?.botOff));
        if (providerStr) setActiveProvider(providerStr);
      } catch {}
    };
    syncXadik();
    window.addEventListener(INTEGRATIONS_UPDATED_EVENT, syncXadik);
    return () => {
      mounted = false;
      window.removeEventListener(INTEGRATIONS_UPDATED_EVENT, syncXadik);
    };
  }, []);

  const configuredProviderKey = normalizeEngineKey(
    activeProvider ||
      props.siteSettings?.aiBotActiveBrainId ||
      props.siteSettings?.aiAssistantSettings?.provider ||
      'kenax'
  );
  const isDisabledByOff =
    botOff || props.siteSettings?.aiBotEnabled === false || configuredProviderKey === 'off';

  const handleActivate = useCallback(() => {
    if (isDisabledByOff) return;
    setActivated(true);
  }, [isDisabledByOff]);

  useEffect(() => {
    if (isDisabledByOff) return;
    if (!appearance?.autoOpenEnabled || activated) return;
    const delaySec = Math.max(1, Math.min(120, Number(appearance.autoOpenDelaySec) || 8));
    const timer = window.setTimeout(() => {
      setAutoOpened(true);
      setActivated(true);
    }, delaySec * 1000);
    return () => window.clearTimeout(timer);
  }, [appearance?.autoOpenEnabled, appearance?.autoOpenDelaySec, activated, isDisabledByOff]);

  if (isDisabledByOff) {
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
    : '#0F766E';
  const showOnMobile = appearance?.showOnMobile !== false;
  const showUnreadDot = appearance?.unreadBadge !== false;
  const Icon = getLauncherIcon(appearance?.bubbleIcon);
  const activeEngineMeta = getEngineMeta(
    xadikActive ? 'xadik_ai' : configuredProviderKey
  );
  const configuredLabel =
    props.siteSettings?.aiAssistantSettings?.assistantName?.trim() ||
    props.siteSettings?.aiBotName?.trim() ||
    activeEngineMeta.labelBn;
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
        {xadikActive || activeEngineMeta.key !== 'kenax' ? (
          <IntegrationLogo id={activeEngineMeta.logoId} name={label} size={28} />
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
