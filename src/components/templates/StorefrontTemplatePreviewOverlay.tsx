import React, { useMemo, useState } from 'react';
import { Monitor, Smartphone, X } from 'lucide-react';
import type {
  Category,
  Product,
  Review,
  SiteSettings,
  StorefrontTemplateConfig,
  StorefrontTemplateId,
} from '../../types';
import {
  applyTemplateConfigToSettings,
  buildTemplateScopedCss,
  getStorefrontTemplateDefinition,
} from '../../utils/storefrontTemplates';
import { SoftvallyHeader } from './softvally/SoftvallyHeader';
import { SoftvallyHome } from './softvally/SoftvallyHome';
import { SoftvallyFooter } from './softvally/SoftvallyFooter';
import { SoftvallyBottomNav } from './softvally/SoftvallyBottomNav';
import { filterSoftvallyProducts } from './softvally/softvallyHelpers';

interface StorefrontTemplatePreviewOverlayProps {
  templateId: StorefrontTemplateId;
  draftConfig: StorefrontTemplateConfig;
  siteSettings: SiteSettings;
  products: Product[];
  categories: Category[];
  reviews: Review[];
  onClose: () => void;
}

export const StorefrontTemplatePreviewOverlay: React.FC<StorefrontTemplatePreviewOverlayProps> = ({
  templateId,
  draftConfig,
  siteSettings,
  products,
  categories,
  reviews,
  onClose,
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [searchQuery, setSearchQuery] = useState('');

  const def = getStorefrontTemplateDefinition(templateId);
  const cleanProducts = useMemo(() => filterSoftvallyProducts(products), [products]);
  const previewSettings = useMemo(
    () => applyTemplateConfigToSettings(siteSettings, templateId, draftConfig),
    [siteSettings, templateId, draftConfig]
  );
  const previewCss = useMemo(
    () => buildTemplateScopedCss(templateId, draftConfig),
    [templateId, draftConfig]
  );

  const noop = () => {};

  return (
    <div
      data-testid="template-preview-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="টেমপ্লেট প্রিভিউ"
      className="fixed inset-0 z-[200] bg-slate-900/75 flex flex-col"
    >
      {/* Clear Unsaved Preview Bar */}
      <div
        data-testid="template-preview-banner"
        className="shrink-0 bg-amber-500 text-slate-950 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-md"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="px-2 py-0.5 rounded-md bg-slate-950 text-amber-300 text-[11px] font-bold shrink-0">
            প্রিভিউ মোড
          </span>
          <span className="text-xs sm:text-sm font-bold truncate">
            {def?.nameBn || templateId} — অসংরক্ষিত পরিবর্তন
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:inline-flex items-center rounded-lg bg-slate-950/15 p-0.5">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              aria-label="ডেস্কটপ প্রিভিউ"
              className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                viewport === 'desktop' ? 'bg-slate-950 text-white' : 'text-slate-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              ডেস্কটপ
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              aria-label="মোবাইল প্রিভিউ"
              className={`px-2.5 py-1 rounded-md text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                viewport === 'mobile' ? 'bg-slate-950 text-white' : 'text-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              মোবাইল
            </button>
          </div>

          <button
            type="button"
            data-testid="template-preview-close-btn"
            onClick={onClose}
            className="min-h-[34px] px-3 rounded-lg bg-slate-950 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            এডিটে ফিরুন
          </button>
        </div>
      </div>

      {/* Preview Frame Container */}
      <div className="flex-1 overflow-y-auto p-0 sm:p-4 flex justify-center">
        <div
          data-storefront-template={templateId}
          className={`w-full bg-white shadow-2xl overflow-x-clip flex flex-col min-h-full relative ${
            viewport === 'mobile' ? 'max-w-[390px] sm:rounded-2xl sm:border sm:border-slate-700' : 'max-w-full sm:rounded-xl'
          }`}
        >
          {previewCss && <style data-testid="template-preview-theme-vars">{previewCss}</style>}

          <SoftvallyHeader
            cartCount={0}
            wishlistCount={0}
            currentView="home"
            customLogoUrl={previewSettings.customLogo}
            siteName={previewSettings.siteName}
            siteSettings={previewSettings}
            templateConfig={draftConfig}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            products={cleanProducts}
            categories={categories}
            onNavigate={noop}
            onOpenCart={noop}
            onOpenWishlist={noop}
            onOpenCustomerAuth={noop}
            onOpenProductDetail={noop}
            onSelectCategory={noop}
          />

          <main className="flex-1">
            <SoftvallyHome
              siteSettings={previewSettings}
              templateConfig={draftConfig}
              products={cleanProducts}
              categories={categories}
              reviews={reviews}
              wishlist={[]}
              isLoading={false}
              onNavigate={noop}
              onSelectCategory={noop}
              onOpenProductDetail={noop}
              onAddToCart={noop}
              onBuyNow={noop}
              onToggleWishlist={noop}
            />
          </main>

          <SoftvallyFooter
            onNavigate={noop}
            onSelectCategory={noop}
            customLogoUrl={previewSettings.customLogo}
            siteSettings={previewSettings}
            products={cleanProducts}
            categories={categories}
          />

          {(draftConfig.widgets?.showMobileBottomNav ?? true) && viewport === 'mobile' && (
            <div className="sticky bottom-0 left-0 right-0">
              <SoftvallyBottomNav
                currentView="home"
                cartCount={0}
                isCartOpen={false}
                categories={categories}
                products={cleanProducts}
                onNavigate={noop}
                onOpenCart={noop}
                onOpenCustomerAuth={noop}
                onSelectCategory={noop}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
