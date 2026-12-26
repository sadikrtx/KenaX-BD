import React, { useMemo } from 'react';
import {
  ShieldCheck,
  Banknote,
  Truck,
  RotateCcw,
  MapPin,
  Phone,
  Mail,
  Clock,
  MessageCircle,
  ShoppingBag,
  ArrowRight,
} from 'lucide-react';
import { Category, Product, SiteSettings } from '../types';
import { KenaXLogo } from './KenaXLogo';
import { OfficialSocialIcons } from './OfficialSocialIcons';
import { DEFAULT_STORE_POLICIES } from '../data/defaultPolicies';
import { countProductsForCategory, isProductPublished } from '../utils/storefrontHelpers';
import {
  extractStoreProfileFacts,
  resolveOurStoryContent,
  resolveStoreTrustPoints,
  type TrustPointKey,
} from '../lib/storeProfileAboutHelpers';
import { getOptimizedImageUrl } from '../utils/imageOptimizer';
import { useLanguage } from '../context/LanguageContext';
import { resolvePageBlocks } from '../utils/storePageBuilder';
import { StorefrontContentBlock } from './StorefrontContentBlock';

interface AboutViewProps {
  onNavigate: (view: string, subtab?: string) => void;
  onSelectCategory?: (categoryName: string) => void;
  onOpenPolicy?: (policyKey: string) => void;
  products?: Product[];
  categories?: Category[];
  wishlist?: Product[];
  onOpenProductDetail?: (product: Product) => void;
  onAddToCart?: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onBuyNow?: (product: Product, quantity?: number, variant?: string, customImage?: string) => void;
  onToggleWishlist?: (product: Product) => void;
  siteSettings?: SiteSettings | null;
}

const TRUST_ICON_MAP: Record<TrustPointKey, React.FC<{ className?: string }>> = {
  authentic: ShieldCheck,
  cod: Banknote,
  nationwide: Truck,
  return_exchange: RotateCcw,
};

export const AboutView: React.FC<AboutViewProps> = ({
  onNavigate,
  onSelectCategory,
  onOpenPolicy,
  products = [],
  categories = [],
  wishlist = [],
  onOpenProductDetail,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
  siteSettings,
}) => {
  const { language, t } = useLanguage();
  const aboutBlocks = useMemo(
    () => resolvePageBlocks('about', siteSettings).filter((b) => b.enabled !== false),
    [siteSettings]
  );
  const facts = extractStoreProfileFacts(siteSettings);
  const story = resolveOurStoryContent(siteSettings);
  const trustPoints = resolveStoreTrustPoints(siteSettings, DEFAULT_STORE_POLICIES);

  // Store's live top categories with their real images/links only
  const liveCategories = useMemo(() => {
    const visible = (categories || []).filter((c) => c && !c.hidden);
    const hideEmpty = Boolean(siteSettings?.hideEmptyCategoriesInStorefront);
    const filtered =
      hideEmpty && products.length > 0
        ? visible.filter((c) => countProductsForCategory(products, c.name) > 0)
        : visible;

    return filtered.slice(0, 8).map((cat) => {
      let realImage = cat.featuredImage && !cat.featuredImage.startsWith('media://')
        ? cat.featuredImage
        : '';

      if (!realImage && products.length > 0) {
        const target = cat.name.trim().toLowerCase();
        const matchingProd = products.find(
          (p) =>
            isProductPublished(p) &&
            (p.category || '').trim().toLowerCase() === target &&
            (p.featuredImage || (Array.isArray(p.images) && p.images[0]))
        );
        const prodImg = matchingProd?.featuredImage || matchingProd?.images?.[0] || '';
        if (prodImg && !prodImg.startsWith('media://')) {
          realImage = prodImg;
        }
      }

      return {
        ...cat,
        displayName: language === 'bn' ? (cat.banglaName?.trim() || cat.name) : cat.name,
        resolvedImage: realImage ? getOptimizedImageUrl(realImage, 600) : '',
      };
    });
  }, [categories, products, language]);

  const handleOpenCategory = (categoryName: string) => {
    if (onSelectCategory) {
      onSelectCategory(categoryName);
    } else {
      onNavigate('shop');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="bg-white text-slate-900 overflow-x-clip">
      {aboutBlocks.map((block) => {
        if (block.type === 'about_hero') {
          const heroTitle = (block.heading || '').trim() || facts.siteName;
          const heroTagline = (block.tagline ?? facts.tagline ?? '').trim();
          return (
            <section
              key={block.id}
              className="bg-[#FFF9EC] border-b border-[#EAE0C8] py-10 sm:py-14 px-4 sm:px-6 lg:px-8"
            >
              <div className="max-w-4xl mx-auto text-center space-y-4">
                <div className="flex justify-center">
                  <KenaXLogo
                    size="lg"
                    theme="auto"
                    customLogoUrl={siteSettings?.customLogo || undefined}
                    customDarkLogoUrl={siteSettings?.customDarkLogo || undefined}
                  />
                </div>
                <h1 className="sf-serif text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
                  {heroTitle}
                </h1>
                {heroTagline && (
                  <p className="text-base sm:text-lg font-semibold text-[#0F766E] max-w-xl mx-auto">
                    {heroTagline}
                  </p>
                )}
              </div>
            </section>
          );
        }

        if (block.type === 'about_story') {
          const customPlain =
            !block.useStoreNative &&
            typeof block.body === 'string' &&
            block.body.trim().length > 0 &&
            block.body.trim() !== (siteSettings?.ourStory || '').trim();
          return (
            <div key={block.id} className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
              <section
                data-testid="about-our-story"
                className="max-w-3xl mx-auto bg-white rounded-2xl border border-[#EAE0C8] p-5 sm:p-8 shadow-xs space-y-4"
              >
                <div className="flex items-center gap-2.5 pb-3 border-b border-[#EAE0C8]">
                  <span className="w-1.5 h-6 rounded-full bg-[#F2A007] shrink-0" aria-hidden="true" />
                  <h2 className="sf-serif text-xl sm:text-2xl font-extrabold text-slate-900">
                    {(block.heading || '').trim() || t('আমাদের গল্প', 'Our Story')}
                  </h2>
                </div>

                {customPlain ? (
                  <p className="text-sm sm:text-base text-slate-700 leading-8 whitespace-pre-line">
                    {block.body}
                  </p>
                ) : (
                  <div
                    className="text-sm sm:text-base text-slate-700 leading-8 [&_h2]:text-lg [&_h2]:sm:text-xl [&_h2]:font-extrabold [&_h2]:text-slate-900 [&_h2]:mt-5 [&_h2]:mb-2 [&_h3]:text-base [&_h3]:sm:text-lg [&_h3]:font-bold [&_h3]:text-slate-900 [&_h3]:mt-4 [&_h3]:mb-1.5 [&_p]:mb-3.5 last:[&_p]:mb-0 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ul]:mb-3.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1.5 [&_ol]:mb-3.5 [&_strong]:font-bold [&_strong]:text-slate-900 [&_blockquote]:bg-[#FFF9EC] [&_blockquote]:border [&_blockquote]:border-[#EAE0C8] [&_blockquote]:rounded-xl [&_blockquote]:px-4 [&_blockquote]:py-3 [&_blockquote]:my-4"
                    dangerouslySetInnerHTML={{ __html: story.html }}
                  />
                )}
              </section>
            </div>
          );
        }

        if (block.type === 'about_trust') {
          if (trustPoints.length === 0) return null;
          return (
            <div key={block.id} className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
              <section data-testid="about-trust-cards" className="space-y-5">
                <h2 className="sf-serif text-xl sm:text-2xl font-extrabold text-slate-900 text-center">
                  {(block.heading || '').trim() ||
                    t(`কেন ${facts.siteName} থেকে কিনবেন`, `Why Shop With ${facts.siteName}`)}
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {trustPoints.map((tp) => {
                    const Icon = TRUST_ICON_MAP[tp.key];
                    const enTrustMap: Record<string, { title: string; desc: string }> = {
                      authentic: {
                        title: '100% Authentic & Quality Checked',
                        desc: 'Every item is carefully inspected before dispatch.',
                      },
                      cod: {
                        title: 'Cash on Delivery & Online Payment',
                        desc: 'Pay after receiving your parcel or securely via bKash/Nagad.',
                      },
                      nationwide: {
                        title: 'Fast Nationwide Delivery',
                        desc: 'Reliable courier delivery to all 64 districts in Bangladesh.',
                      },
                      return_exchange: {
                        title: 'Easy Return & Exchange',
                        desc: 'Hassle-free return or size exchange according to store policy.',
                      },
                    };
                    const enTrust = enTrustMap[tp.key];
                    return (
                      <div
                        key={tp.key}
                        className="rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] p-5 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-3">
                          <span className="w-10 h-10 rounded-xl bg-white border border-[#EAE0C8] text-[#0F766E] inline-flex items-center justify-center">
                            <Icon className="w-5 h-5" />
                          </span>
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                            {language === 'bn' ? tp.titleBn : (enTrust?.title || tp.titleBn)}
                          </h3>
                          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                            {language === 'bn' ? tp.descriptionBn : (enTrust?.desc || tp.descriptionBn)}
                          </p>
                        </div>
                        {tp.policySlug && onOpenPolicy && (
                          <button
                            type="button"
                            onClick={() => {
                              onOpenPolicy(tp.policySlug!);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-bold text-[#0F766E] hover:text-[#0B554F] cursor-pointer w-fit"
                          >
                            <span>{t('বিস্তারিত পলিসি', 'View Policy')}</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          );
        }

        if (block.type === 'about_categories') {
          if (liveCategories.length === 0) return null;
          return (
            <div key={block.id} className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
              <section data-testid="about-categories" className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="sf-serif text-xl sm:text-2xl font-extrabold text-slate-900">
                    {(block.heading || '').trim() || t('আমরা যা বিক্রি করি', 'What We Sell')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('shop');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="text-xs sm:text-sm font-bold text-[#0F766E] hover:text-[#0B554F] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span>{t('সব পণ্য দেখুন', 'View All Products')}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 sm:gap-4">
                  {liveCategories.map((cat) => (
                    <button
                      key={cat.id || cat.name}
                      type="button"
                      onClick={() => handleOpenCategory(cat.name)}
                      className="group text-left rounded-2xl bg-white border border-[#EAE0C8] hover:border-[#0F766E] overflow-hidden shadow-2xs transition-all cursor-pointer flex flex-col"
                    >
                      <div className="aspect-[4/3] w-full bg-[#FFF9EC] overflow-hidden flex items-center justify-center">
                        {cat.resolvedImage ? (
                          <img
                            src={cat.resolvedImage}
                            alt={cat.displayName}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-2xl bg-white border border-[#EAE0C8] text-[#0F766E] flex items-center justify-center">
                            <ShoppingBag className="w-6 h-6" />
                          </div>
                        )}
                      </div>
                      <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2">
                        <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          {cat.displayName}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#0F766E] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            </div>
          );
        }

        if (block.type === 'about_contact') {
          return (
            <div key={block.id} className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
              <section
                data-testid="about-contact-band"
                className="rounded-2xl bg-[#FFF9EC] border border-[#EAE0C8] p-5 sm:p-8 space-y-5"
              >
                <h2 className="sf-serif text-xl sm:text-2xl font-extrabold text-slate-900">
                  {(block.heading || '').trim() || t('আমাদের সাথে যোগাযোগ', 'Contact Us')}
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-slate-700">
                  {facts.address && (
                    <div className="flex items-start gap-3 bg-white rounded-xl border border-[#EAE0C8] p-3.5">
                      <MapPin className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-500 mb-0.5">{t('ঠিকানা', 'Address')}</div>
                        <div className="font-semibold text-slate-900 break-words">{facts.address}</div>
                      </div>
                    </div>
                  )}

                  {facts.phones.length > 0 && (
                    <div className="flex items-start gap-3 bg-white rounded-xl border border-[#EAE0C8] p-3.5">
                      <Phone className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-bold text-slate-500">{t('ফোন', 'Phone')}</div>
                        {facts.phones.map((num) => (
                          <a
                            key={num}
                            href={`tel:${num.replace(/\s+/g, '')}`}
                            className="block font-bold text-slate-900 hover:text-[#0F766E] transition-colors"
                          >
                            {num}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {facts.whatsappHref && (
                    <div className="flex items-start gap-3 bg-white rounded-xl border border-[#EAE0C8] p-3.5">
                      <MessageCircle className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-500 mb-0.5">WhatsApp</div>
                        <a
                          href={facts.whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-[#0F766E] hover:underline"
                        >
                          {facts.whatsappNumber}
                        </a>
                      </div>
                    </div>
                  )}

                  {facts.emails.length > 0 && (
                    <div className="flex items-start gap-3 bg-white rounded-xl border border-[#EAE0C8] p-3.5">
                      <Mail className="w-4 h-4 text-[#0F766E] shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-bold text-slate-500">{t('ইমেইল', 'Email')}</div>
                        {facts.emails.map((em) => (
                          <a
                            key={em}
                            href={`mailto:${em}`}
                            className="block font-semibold text-slate-900 hover:text-[#0F766E] break-all transition-colors"
                          >
                            {em}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="pt-2 border-t border-[#EAE0C8] flex flex-wrap items-center justify-between gap-4">
                  <OfficialSocialIcons siteSettings={siteSettings} />
                  <button
                    type="button"
                    onClick={() => {
                      onNavigate('shop');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="min-h-[44px] px-5 rounded-xl bg-[#0F766E] hover:bg-[#0D655E] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{t('শপিং শুরু করুন', 'Start Shopping')}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </section>
            </div>
          );
        }

        if (siteSettings) {
          return (
            <div key={block.id} className="py-5">
              <StorefrontContentBlock
                block={block}
                siteSettings={siteSettings}
                products={products}
                categories={categories}
                wishlist={wishlist}
                onSelectCategory={(cat) => handleOpenCategory(cat)}
                onNavigate={onNavigate}
                onOpenProductDetail={onOpenProductDetail}
                onAddToCart={(p, q, v, img) => onAddToCart?.(p, q, v, img)}
                onBuyNow={(p, q, v, img) => onBuyNow?.(p, q, v, img)}
                onToggleWishlist={(p) => onToggleWishlist?.(p)}
              />
            </div>
          );
        }
        return null;
      })}
    </div>
  );
};
