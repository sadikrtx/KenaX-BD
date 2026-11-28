import React, { useState, useCallback } from 'react';
import { MessageCircle } from 'lucide-react';
import type { CustomerRecord, Order, Product, SiteSettings } from '../types';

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

/**
 * Ultra-lightweight lazy storefront launcher (~1.5 KB).
 * Defers downloading & parsing the full CustomerFloatingChat bundle until the visitor's
 * FIRST interaction (click/pointer/keyboard) so storefront first paint stays completely unaffected.
 */
export const StorefrontChatLauncher: React.FC<StorefrontChatLauncherProps> = (props) => {
  const [activated, setActivated] = useState(false);

  const handleActivate = useCallback(() => {
    setActivated(true);
  }, []);

  if (props.siteSettings?.aiBotEnabled === false) {
    return null;
  }

  if (activated) {
    return (
      <React.Suspense fallback={null}>
        <LazyCustomerFloatingChat {...props} />
      </React.Suspense>
    );
  }

  return (
    <div className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-40">
      <button
        type="button"
        onClick={handleActivate}
        onPointerEnter={handleActivate}
        aria-label={props.siteSettings?.aiBotName || 'KenaX AI Bot'}
        className="w-13 h-13 sm:w-14 sm:h-14 rounded-full bg-[#0F766E] hover:bg-[#0D625B] text-white shadow-lg flex items-center justify-center cursor-pointer transition-transform active:scale-95"
      >
        <MessageCircle className="w-6 h-6" />
      </button>
    </div>
  );
};
