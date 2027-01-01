import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  Loader2,
  Mail,
  ShoppingBag,
  Sparkles,
  Star,
} from 'lucide-react';
import type {
  Category,
  Product,
  Review,
  SiteSettings,
  StorefrontTemplateConfig,
} from '../../../types';
import { DEFAULT_TEMPLATE_HOME_SECTIONS } from '../../../utils/storefrontTemplates';
import { loadSoftvallyDisplayFonts } from '../../../utils/lazyGoogleFonts';
import { saveNewsletterSubscriber } from '../../../lib/firebase';
import {
  SoftvallyProductCard,
  SoftvallyProductCardSkeleton,
} from './SoftvallyProductCard';
import {
  computeSoftvallyDiscountPercent,
  filterSoftvallyProducts,
  getSoftvallyApprovedReviews,
  getSoftvallyCategoryCarousels,
  getSoftvallyLiveHeroSlides,
  getSoftvallyMidBanner,
  getSoftvallyPromoPair,
  getSoftvallyRailProducts,
  getSoftvallyTrendingProducts,
  getSoftvallyVisibleCategories,
  resolveSoftvallyLinkAction,
  type SoftvallyCategoryCarouselSection,
  type SoftvallyPromoCardItem,
} from './softvallyHelpers';

interface SoftvallyHomeProps {
  siteSettings?: SiteSettings;
  templateConfig?: StorefrontTemplateConfig;
  products: Product[];
  categories: Category[];
  reviews: Review[];
  wishlist: Product[];
  isLoading: boolean;
  onNavigate: (view: string) => void;
  onSelectCategory: (cat: string) => void;
  onOpenProductDetail: (product: Product) => void;
  onAddToCart: (product: Product, quantity: number) => void;
  onBuyNow: (product: Product, quantity: number) => void;
  onToggleWishlist: (product: Product) => void;
}

const HERO_THEME_CLASSES: Record<'blush' | 'peach' | 'mint', string> = {
  blush: 'bg-gradient-to-br from-[#FDEBF1] via-[#FAF0F6] to-[#E6DFF3]',
  peach: 'bg-gradient-to-br from-[#FFF0E8] via-[#FCEEF2] to-[#F4E3ED]',
  mint: 'bg-gradient-to-br from-[#FCEEF3] via-[#F4F5F2] to-[#E0EFE8]',
};

const PromoCard: React.FC<{
  card: SoftvallyPromoCardItem;
  onClick: () => void;
}> = ({ card, onClick }) => {
  const [imgSrc, setImgSrc] = useState<string | null>(card.image || card.fallbackImage);

  useEffect(() => {
    setImgSrc(card.image || card.fallbackImage);
  }, [card.image, card.fallbackImage]);

  const toneBg =
    card.tone === 'peach'
      ? 'bg-gradient-to-r from-[#FDF1EC] via-[#F9E8E1] to-[#F3DFD7]'
      : 'bg-gradient-to-r from-[#F7EEF7] via-[#F1E6F3] to-[#E8DEEE]';

  const handleImgError = () => {
    if (card.fallbackImage && imgSrc !== card.fallbackImage) {
      setImgSrc(card.fallbackImage);
    } else {
      setImgSrc(null);
    }
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group relative overflow-hidden rounded-[20px] sm:rounded-[22px] ${toneBg} border border-[#F0E1E7] shadow-[0_8px_24px_-14px_rgba(122,40,72,0.16)] text-left cursor-pointer min-h-[190px] sm:min-h-[218px] flex items-center justify-between w-full`}
    >
      {/* Left text content */}
      <div className="relative z-10 p-5 sm:p-7 max-w-[62%] sm:max-w-[58%] space-y-2">
        {card.badge && (
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-white/90 text-[#4A2E39] text-[10px] font-bold tracking-wider uppercase shadow-sm">
            {card.badge}
          </span>
        )}
        <h3 className="text-lg sm:text-2xl font-bold text-[#2E1E26] leading-tight line-clamp-2">
          {card.title}
        </h3>
        {card.subtitle && (
          <p className="text-xs sm:text-[13px] text-[#5E4550] leading-snug line-clamp-2">
            {card.subtitle}
          </p>
        )}
        {card.buttonText && (
          <span className="inline-flex items-center gap-1.5 mt-1.5 px-4 py-2 rounded-full bg-white hover:bg-[#FFF5F8] text-[#2E1E26] text-xs font-bold shadow-sm transition-colors">
            {card.buttonText}
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        )}
      </div>

      {/* Right product photo */}
      <div className="relative w-[42%] sm:w-[44%] h-full min-h-[190px] sm:min-h-[218px] self-stretch flex items-center justify-end overflow-hidden">
        {imgSrc ? (
          <>
            <img
              src={imgSrc}
              alt={card.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={handleImgError}
              className="w-full h-full object-cover object-center group-hover:scale-[1.04] transition-transform duration-300"
            />
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r ${
                card.tone === 'peach' ? 'from-[#F9E8E1]' : 'from-[#F1E6F3]'
              } to-transparent`}
            />
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#C89BAB]">
            <ShoppingBag className="w-10 h-10 stroke-[1.4]" />
          </div>
        )}
      </div>
    </button>
  );
};

const CategoryCarouselRow: React.FC<{
  section: SoftvallyCategoryCarouselSection;
  wishlistIds: Set<string>;
  cardOptions?: StorefrontTemplateConfig['productCard'];
  onViewAll: () => void;
  onOpenProduct: (product: Product) => void;
  onAddToCart: (product: Product, quantity: number) => void;
  onBuyNow: (product: Product, quantity: number) => void;
  onToggleWishlist: (product: Product) => void;
}> = ({
  section,
  wishlistIds,
  cardOptions,
  onViewAll,
  onOpenProduct,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pageIdx, setPageIdx] = useState(0);
  const totalPages = Math.max(1, Math.ceil(section.products.length / 5));

  const scrollToPage = (idx: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(totalPages - 1, idx));
    setPageIdx(clamped);
    el.scrollTo({ left: clamped * el.clientWidth, behavior: 'smooth' });
  };

  return (
    <section
      data-testid={`softvally-cat-carousel-${section.category.id}`}
      className="space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg sm:text-xl font-bold text-[#2E1E26]">
          {section.category.displayName}
        </h2>
        <button
          type="button"
          onClick={onViewAll}
          className="text-xs sm:text-sm font-semibold text-[var(--sv-accent,#BE3E6D)] hover:text-[var(--sv-accent-hover,#A3315B)] inline-flex items-center gap-0.5 cursor-pointer shrink-0"
        >
          সব দেখুন
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth > 0) {
            const next = Math.round(el.scrollLeft / el.clientWidth);
            if (next !== pageIdx) setPageIdx(Math.max(0, Math.min(totalPages - 1, next)));
          }
        }}
        className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 snap-x snap-mandatory scrollbar-none"
      >
        {section.products.map((product) => (
          <div
            key={product.id}
            className="shrink-0 snap-start w-[46%] sm:w-[31%] lg:w-[calc((100%-64px)/5)]"
          >
            <SoftvallyProductCard
              product={product}
              isWishlisted={wishlistIds.has(product.id)}
              cardOptions={cardOptions}
              onOpenProduct={onOpenProduct}
              onAddToCart={onAddToCart}
              onBuyNow={onBuyNow}
              onToggleWishlist={onToggleWishlist}
            />
          </div>
        ))}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5">
          {Array.from({ length: totalPages }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`পেজ ${idx + 1}`}
              onClick={() => scrollToPage(idx)}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                idx === pageIdx
                  ? 'w-5 bg-[var(--sv-accent,#BE3E6D)]'
                  : 'w-1.5 bg-[#E0CCD3] hover:bg-[#CCAAB6]'
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
};

export const SoftvallyHome: React.FC<SoftvallyHomeProps> = ({
  siteSettings,
  templateConfig,
  products,
  categories,
  reviews,
  wishlist,
  isLoading,
  onNavigate,
  onSelectCategory,
  onOpenProductDetail,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
}) => {
  useEffect(() => {
    loadSoftvallyDisplayFonts();
  }, []);

  const heroAutoplay = templateConfig?.heroOptions?.autoplay ?? siteSettings?.heroAutoplay ?? true;
  const heroShowDots = templateConfig?.heroOptions?.showDots ?? siteSettings?.heroShowDots ?? true;

  // Filter out any TEST-PROOF / internal smoke-test products globally for Softvally
  const cleanProducts = useMemo(() => filterSoftvallyProducts(products), [products]);

  const orderedHomeSections = useMemo(() => {
    const raw = templateConfig?.homeSections;
    if (Array.isArray(raw) && raw.length > 0) return raw;
    return DEFAULT_TEMPLATE_HOME_SECTIONS.map((s) => ({ id: s.id, enabled: true }));
  }, [templateConfig?.homeSections]);

  const heroSlides = useMemo(
    () => getSoftvallyLiveHeroSlides(siteSettings, cleanProducts, categories),
    [siteSettings, cleanProducts, categories]
  );
  const visibleCategories = useMemo(
    () => getSoftvallyVisibleCategories(categories, cleanProducts),
    [categories, cleanProducts]
  );
  const promoPair = useMemo(
    () => getSoftvallyPromoPair(siteSettings, cleanProducts, categories),
    [siteSettings, cleanProducts, categories]
  );
  const categoryCarousels = useMemo(
    () => getSoftvallyCategoryCarousels(categories, cleanProducts, 3, 10),
    [categories, cleanProducts]
  );
  const midBanner = useMemo(
    () => getSoftvallyMidBanner(siteSettings, cleanProducts, categories),
    [siteSettings, cleanProducts, categories]
  );
  const approvedReviews = useMemo(() => getSoftvallyApprovedReviews(reviews, 9), [reviews]);

  const hasSaleProducts = useMemo(
    () =>
      cleanProducts.some((p) => computeSoftvallyDiscountPercent(p.price, p.originalPrice) !== null),
    [cleanProducts]
  );

  const [activeSlide, setActiveSlide] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [selectedTrendingCat, setSelectedTrendingCat] = useState('all');
  const [railMode, setRailMode] = useState<'new' | 'bestsellers'>('new');
  const [reviewPage, setReviewPage] = useState(0);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterState, setNewsletterState] = useState<'idle' | 'submitting' | 'success' | 'error'>('idle');
  const [newsletterMessage, setNewsletterMessage] = useState('');
  const [showScrollTop, setShowScrollTop] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const categoryScrollRef = useRef<HTMLDivElement>(null);

  const wishlistIds = useMemo(() => new Set(wishlist.map((p) => p.id)), [wishlist]);

  useEffect(() => {
    if (heroSlides.length > 0 && activeSlide >= heroSlides.length) {
      setActiveSlide(0);
    }
  }, [heroSlides.length, activeSlide]);

  useEffect(() => {
    if (!heroAutoplay || heroSlides.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % heroSlides.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [heroAutoplay, heroSlides.length, isPaused]);

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 360);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const trendingProducts = useMemo(
    () => getSoftvallyTrendingProducts(cleanProducts, selectedTrendingCat, 10),
    [cleanProducts, selectedTrendingCat]
  );

  const railProducts = useMemo(
    () => getSoftvallyRailProducts(cleanProducts, railMode, 10),
    [cleanProducts, railMode]
  );

  const reviewPages = Math.max(1, Math.ceil(approvedReviews.length / 3));
  const visibleReviews = approvedReviews.slice(reviewPage * 3, reviewPage * 3 + 3);

  const linkHandlers = {
    onNavigate,
    onSelectCategory,
    onOpenProductDetail,
  };

  const handleHeroTouchStart = (e: React.TouchEvent) => {
    setIsPaused(true);
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleHeroTouchEnd = (e: React.TouchEvent) => {
    const startX = touchStartXRef.current;
    const endX = e.changedTouches[0]?.clientX ?? null;
    if (startX !== null && endX !== null && heroSlides.length > 1) {
      const delta = endX - startX;
      if (Math.abs(delta) > 45) {
        setActiveSlide((prev) =>
          delta < 0
            ? (prev + 1) % heroSlides.length
            : (prev - 1 + heroSlides.length) % heroSlides.length
        );
      }
    }
    touchStartXRef.current = null;
    window.setTimeout(() => setIsPaused(false), 1800);
  };

  const scrollCategories = (dir: -1 | 1) => {
    const el = categoryScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.65), behavior: 'smooth' });
  };

  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = newsletterEmail.trim().toLowerCase();
    const isValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail);
    if (!isValid) {
      setNewsletterState('error');
      setNewsletterMessage('সঠিক ইমেইল ঠিকানা লিখুন।');
      return;
    }

    setNewsletterState('submitting');
    setNewsletterMessage('');

    try {
      const [apiRes, fbRes] = await Promise.allSettled([
        fetch('/api/newsletter/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, source: 'softvally_home' }),
        }),
        saveNewsletterSubscriber(cleanEmail, 'softvally_home'),
      ]);

      const apiOk = apiRes.status === 'fulfilled' && apiRes.value.ok;
      const fbOk = fbRes.status === 'fulfilled';

      if (apiOk || fbOk) {
        setNewsletterState('success');
        setNewsletterMessage('ধন্যবাদ! আপনার ইমেইল সফলভাবে যুক্ত হয়েছে।');
        setNewsletterEmail('');
      } else {
        setNewsletterState('error');
        setNewsletterMessage('এই মুহূর্তে সাবস্ক্রাইব করা যায়নি। পরে আবার চেষ্টা করুন।');
      }
    } catch {
      setNewsletterState('error');
      setNewsletterMessage('এই মুহূর্তে সাবস্ক্রাইব করা যায়নি। পরে আবার চেষ্টা করুন।');
    }
  };

  const currentHero = heroSlides[activeSlide] || heroSlides[0];

  return (
    <div
      data-testid="softvally-home"
      className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-8 sm:space-y-11 pb-14"
    >
      {/* 1. Live HTML Text Hero Carousel */}
      {currentHero && (
        <section
          aria-label="প্রমো ব্যানার"
          data-testid="softvally-hero"
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          onTouchStart={handleHeroTouchStart}
          onTouchEnd={handleHeroTouchEnd}
          className="relative"
        >
          <div
            className={`relative overflow-hidden rounded-[22px] sm:rounded-[28px] border border-[#F0DCE3] shadow-[0_16px_40px_-20px_rgba(122,40,72,0.25)] ${HERO_THEME_CLASSES[currentHero.theme]} min-h-[290px] sm:min-h-[380px] lg:min-h-[430px] flex items-center`}
          >
            {/* Subtle decorative pastel circle & dashed arc */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-16 -left-16 w-64 h-64 rounded-full bg-white/35"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 left-12 w-72 h-72 rounded-full bg-[#F7CEDD]/45"
            />

            <div className="relative z-10 w-full grid grid-cols-1 md:grid-cols-12 items-center gap-6 px-5 sm:px-12 lg:px-16 py-9 sm:py-12">
              {/* Left HTML copy */}
              <div className="md:col-span-7 space-y-3 sm:space-y-4">
                {currentHero.eyebrow && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/85 border border-[#F0D6E0] text-[var(--sv-accent,#BE3E6D)] text-[11px] font-bold tracking-wide shadow-sm">
                    <Sparkles className="w-3 h-3" />
                    {currentHero.eyebrow}
                  </span>
                )}

                <h1 className="text-[28px] sm:text-4xl lg:text-[52px] font-extrabold text-[#2E1823] leading-[1.12] tracking-tight">
                  <span className="block">{currentHero.titleMain}</span>
                  <span className="block sv-script-accent font-semibold text-[var(--sv-accent,#BE3E6D)] mt-0.5">
                    {currentHero.titleAccent}
                  </span>
                </h1>

                <p className="text-xs sm:text-sm lg:text-[15px] text-[#5C414E] max-w-md leading-relaxed">
                  {currentHero.subtitle}
                </p>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => resolveSoftvallyLinkAction(currentHero.buttonLink, cleanProducts, linkHandlers)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 sm:py-3 rounded-full bg-white hover:bg-[#FFF5F8] text-[#2E1823] border border-[#F0D6E0] text-xs sm:text-sm font-bold shadow-[0_6px_18px_-8px_rgba(122,40,72,0.28)] transition-all cursor-pointer"
                  >
                    <span>{currentHero.buttonText}</span>
                    <ArrowRight className="w-4 h-4 text-[var(--sv-accent,#BE3E6D)]" />
                  </button>
                </div>
              </div>

              {/* Right product/hero photo cleanly framed */}
              <div className="hidden md:flex md:col-span-5 relative justify-end items-center">
                {currentHero.image && (
                  <div className="relative w-full max-w-[380px] aspect-[4/3] lg:aspect-square rounded-[28px] overflow-hidden shadow-[0_20px_44px_-18px_rgba(92,30,54,0.28)] border-4 border-white/80 bg-white/60">
                    <img
                      src={currentHero.image}
                      alt={currentHero.altText}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-center transition-opacity duration-300"
                    />
                  </div>
                )}

                {/* Bottom-right floating chip */}
                <span className="absolute -bottom-3 right-2 lg:right-4 px-3.5 py-1.5 rounded-full bg-[#F5A888] text-white text-[11px] font-bold shadow-md inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  {currentHero.chipBottomText}
                </span>
              </div>
            </div>

            {/* Top-center floating info chip (real discount % only when positive) */}
            {currentHero.chipTopTitle && (
              <div className="hidden lg:flex items-center gap-2.5 px-3.5 py-2 rounded-2xl bg-white/95 border border-[#F1DCE4] shadow-[0_10px_24px_-12px_rgba(122,40,72,0.22)] absolute top-7 left-[47%] z-20">
                <span className="w-7 h-7 rounded-full bg-[#FDECEF] text-[var(--sv-accent,#BE3E6D)] flex items-center justify-center shrink-0">
                  <Heart className="w-3.5 h-3.5 fill-current" />
                </span>
                <div className="leading-tight">
                  <p className="text-[11px] font-bold text-[#2E1E26]">{currentHero.chipTopTitle}</p>
                  {currentHero.chipTopSubtitle && (
                    <p className="text-[10px] text-[#7D5B69] font-medium">{currentHero.chipTopSubtitle}</p>
                  )}
                </div>
              </div>
            )}

            {/* Inner edge arrows */}
            {heroSlides.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setActiveSlide((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)
                  }
                  aria-label="আগের ব্যানার"
                  className="hidden sm:flex absolute left-3 sm:left-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/95 hover:bg-white text-[#4A2B38] items-center justify-center shadow-md border border-[#F1E2E7] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSlide((prev) => (prev + 1) % heroSlides.length)}
                  aria-label="পরের ব্যানার"
                  className="hidden sm:flex absolute right-3 sm:right-4 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-white/95 hover:bg-white text-[#4A2B38] items-center justify-center shadow-md border border-[#F1E2E7] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}

            {/* Dots bottom-left (active elongated rose pill) */}
            {heroSlides.length > 1 && heroShowDots && (
              <div
                data-testid="softvally-hero-dots"
                className="absolute bottom-4 left-5 sm:left-12 lg:left-16 z-20 flex items-center gap-1.5"
              >
                {heroSlides.map((slide, idx) => (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => setActiveSlide(idx)}
                    aria-label={`স্লাইড ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === activeSlide
                        ? 'w-6 bg-[var(--sv-accent,#BE3E6D)]'
                        : 'w-1.5 bg-[#C8AEB8] hover:bg-[#AE8A99]'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Dynamic Home Sections — strictly follow saved template order & visibility */}
      {orderedHomeSections.map((sec) => {
        if (sec.enabled === false) return null;

        /* CATEGORIES: NO heading, horizontal scroller with edge arrows, label under image */
        if (sec.id === 'categories') {
          if (visibleCategories.length === 0) return null;
          return (
            <section
              key="categories"
              data-testid="softvally-categories"
              aria-label="ক্যাটাগরি"
              className="relative"
            >
              <button
                type="button"
                onClick={() => scrollCategories(-1)}
                aria-label="আগের ক্যাটাগরি"
                className="hidden sm:flex absolute -left-3 top-[42%] -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white border border-[#EEE0E5] shadow-md text-[#4A2B38] hover:text-[var(--sv-accent,#BE3E6D)] items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div
                ref={categoryScrollRef}
                className="flex items-start gap-3 sm:gap-4 overflow-x-auto scroll-smooth pb-1 px-0.5 scrollbar-none"
              >
                {visibleCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`softvally-category-tile-${cat.id}`}
                    onClick={() => {
                      onSelectCategory(cat.name);
                      onNavigate('shop');
                    }}
                    className="group shrink-0 w-[96px] sm:w-[120px] lg:w-[136px] flex flex-col items-center gap-2 cursor-pointer"
                  >
                    <div className="w-full aspect-[4/5] rounded-[16px] sm:rounded-[18px] bg-[#F5F2F3] border border-[#F0E3E8] overflow-hidden shadow-[0_4px_14px_-10px_rgba(122,40,72,0.18)] group-hover:border-[var(--sv-accent,#BE3E6D)]/50 transition-colors">
                      {cat.image ? (
                        <img
                          src={cat.image}
                          alt={cat.displayName}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#C89BAB]">
                          <ShoppingBag className="w-7 h-7 stroke-[1.5]" />
                        </div>
                      )}
                    </div>
                    <span className="text-xs font-semibold text-[#2E1E26] group-hover:text-[var(--sv-accent,#BE3E6D)] text-center line-clamp-1 leading-tight transition-colors">
                      {cat.displayName}
                    </span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => scrollCategories(1)}
                aria-label="পরের ক্যাটাগরি"
                className="hidden sm:flex absolute -right-3 top-[42%] -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white border border-[#EEE0E5] shadow-md text-[#4A2B38] hover:text-[var(--sv-accent,#BE3E6D)] items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </section>
          );
        }

        /* PROMO: 2 equal pastel side-by-side cards directly under categories */
        if (sec.id === 'promo_strip') {
          if (promoPair.length === 0) return null;
          return (
            <section
              key="promo_strip"
              data-testid="softvally-promo-strip"
              className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5"
            >
              {promoPair.map((card) => (
                <PromoCard
                  key={card.id}
                  card={card}
                  onClick={() => resolveSoftvallyLinkAction(card.destination, cleanProducts, linkHandlers)}
                />
              ))}
            </section>
          );
        }

        /* TRENDING: heading left, pill filter tabs + View All right, 5-column desktop grid */
        if (sec.id === 'trending') {
          return (
            <section key="trending" data-testid="softvally-trending" className="space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <h2 className="text-lg sm:text-2xl font-bold text-[#2E1E26] inline-flex items-center gap-2 shrink-0">
                  <span>ট্রেন্ডিং কালেকশন</span>
                  <Sparkles className="w-4 h-4 text-[var(--sv-accent,#BE3E6D)]" />
                </h2>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0 scrollbar-none">
                  <button
                    type="button"
                    onClick={() => setSelectedTrendingCat('all')}
                    className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      selectedTrendingCat === 'all'
                        ? 'bg-[var(--sv-accent,#BE3E6D)] text-white border-[var(--sv-accent,#BE3E6D)]'
                        : 'bg-white text-[#4E3540] border-[#EADCE1] hover:border-[var(--sv-accent,#BE3E6D)]/50'
                    }`}
                  >
                    সব
                  </button>
                  {visibleCategories.slice(0, 5).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedTrendingCat(cat.name)}
                      className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                        selectedTrendingCat === cat.name
                          ? 'bg-[var(--sv-accent,#BE3E6D)] text-white border-[var(--sv-accent,#BE3E6D)]'
                          : 'bg-white text-[#4E3540] border-[#EADCE1] hover:border-[var(--sv-accent,#BE3E6D)]/50'
                      }`}
                    >
                      {cat.displayName}
                    </button>
                  ))}
                  {hasSaleProducts && (
                    <button
                      type="button"
                      onClick={() => setSelectedTrendingCat('sale')}
                      className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                        selectedTrendingCat === 'sale'
                          ? 'bg-[var(--sv-accent,#BE3E6D)] text-white border-[var(--sv-accent,#BE3E6D)]'
                          : 'bg-white text-[var(--sv-accent,#BE3E6D)] border-[#F0D3DF] hover:border-[var(--sv-accent,#BE3E6D)]'
                      }`}
                    >
                      অফার
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onSelectCategory('All');
                      onNavigate('shop');
                    }}
                    className="shrink-0 ml-1 text-xs font-bold text-[var(--sv-accent,#BE3E6D)] hover:text-[var(--sv-accent-hover,#A3315B)] inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    সব দেখুন
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {isLoading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                  {Array.from({ length: 10 }).map((_, idx) => (
                    <SoftvallyProductCardSkeleton key={idx} />
                  ))}
                </div>
              ) : trendingProducts.length > 0 ? (
                <div
                  data-testid="softvally-trending-grid"
                  className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4"
                >
                  {trendingProducts.map((product) => (
                    <SoftvallyProductCard
                      key={product.id}
                      product={product}
                      isWishlisted={wishlistIds.has(product.id)}
                      cardOptions={templateConfig?.productCard}
                      onOpenProduct={onOpenProductDetail}
                      onAddToCart={onAddToCart}
                      onBuyNow={onBuyNow}
                      onToggleWishlist={onToggleWishlist}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-[18px] bg-white border border-[#F1E2E7] p-8 text-center">
                  <p className="text-sm text-[#7F6470]">এই ক্যাটাগরিতে এখনো কোনো পণ্য নেই।</p>
                </div>
              )}
            </section>
          );
        }

        /* ARRIVALS + PER-CATEGORY CAROUSELS + MID-PAGE PASTEL BANNER */
        if (sec.id === 'arrivals') {
          return (
            <React.Fragment key="arrivals-group">
              {(isLoading || railProducts.length > 0) && (
                <section data-testid="softvally-arrivals-rail" className="space-y-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="inline-flex items-center bg-white border border-[#F1E2E7] rounded-full p-1">
                      <button
                        type="button"
                        onClick={() => setRailMode('new')}
                        className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                          railMode === 'new'
                            ? 'bg-[var(--sv-accent,#BE3E6D)] text-white'
                            : 'text-[#5E414E] hover:text-[var(--sv-accent,#BE3E6D)]'
                        }`}
                      >
                        নতুন কালেকশন
                      </button>
                      <button
                        type="button"
                        onClick={() => setRailMode('bestsellers')}
                        className={`px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                          railMode === 'bestsellers'
                            ? 'bg-[var(--sv-accent,#BE3E6D)] text-white'
                            : 'text-[#5E414E] hover:text-[var(--sv-accent,#BE3E6D)]'
                        }`}
                      >
                        বেস্ট সেলার
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigate('shop')}
                      className="text-xs sm:text-sm font-semibold text-[var(--sv-accent,#BE3E6D)] hover:text-[var(--sv-accent-hover,#A3315B)] inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      সব দেখুন
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>

                  {isLoading ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                      {Array.from({ length: 5 }).map((_, idx) => (
                        <SoftvallyProductCardSkeleton key={idx} />
                      ))}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
                      {railProducts.slice(0, 5).map((product) => (
                        <SoftvallyProductCard
                          key={product.id}
                          product={product}
                          isWishlisted={wishlistIds.has(product.id)}
                          cardOptions={templateConfig?.productCard}
                          onOpenProduct={onOpenProductDetail}
                          onAddToCart={onAddToCart}
                          onBuyNow={onBuyNow}
                          onToggleWishlist={onToggleWishlist}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Per-category horizontal carousel sections */}
              {categoryCarousels.map((catSection) => (
                <CategoryCarouselRow
                  key={catSection.category.id}
                  section={catSection}
                  wishlistIds={wishlistIds}
                  cardOptions={templateConfig?.productCard}
                  onViewAll={() => {
                    onSelectCategory(catSection.category.name);
                    onNavigate('shop');
                  }}
                  onOpenProduct={onOpenProductDetail}
                  onAddToCart={onAddToCart}
                  onBuyNow={onBuyNow}
                  onToggleWishlist={onToggleWishlist}
                />
              ))}

              {/* Full-width mid-page pastel promo banner */}
              {midBanner && (
                <section
                  data-testid="softvally-mid-banner"
                  className="relative overflow-hidden rounded-[22px] sm:rounded-[26px] bg-gradient-to-r from-[#FDF1F5] via-[#F7EFF1] to-[#E2EFE8] border border-[#F0DFE5] shadow-[0_12px_32px_-18px_rgba(122,40,72,0.18)]"
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 items-center min-h-[210px] sm:min-h-[250px]">
                    <div className="md:col-span-7 p-6 sm:p-10 lg:p-12 space-y-3 relative z-10">
                      <span className="inline-block px-3 py-1 rounded-full bg-white text-[#4A2E39] text-[10px] sm:text-[11px] font-bold tracking-wider uppercase shadow-sm">
                        {midBanner.eyebrow}
                      </span>
                      <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-[#2E1E26] leading-tight max-w-lg">
                        {midBanner.title}
                      </h2>
                      <p className="text-xs sm:text-sm text-[#5C4450] max-w-md leading-relaxed">
                        {midBanner.subtitle}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          resolveSoftvallyLinkAction(midBanner.destination, cleanProducts, linkHandlers)
                        }
                        className="inline-flex items-center gap-2 mt-1 px-5 py-2.5 rounded-full bg-white hover:bg-[#FFF5F8] text-[#2E1E26] text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer"
                      >
                        <span>{midBanner.buttonText}</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>

                    {midBanner.image && (
                      <div className="md:col-span-5 relative h-48 sm:h-60 md:h-full md:min-h-[250px] overflow-hidden">
                        <img
                          src={midBanner.image}
                          alt={midBanner.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-center"
                        />
                        <span
                          aria-hidden="true"
                          className="hidden md:block pointer-events-none absolute inset-y-0 left-0 w-20 bg-gradient-to-r from-[#F7EFF1] to-transparent"
                        />
                      </div>
                    )}
                  </div>
                </section>
              )}
            </React.Fragment>
          );
        }

        /* REVIEWS: carousel with 5-star cards, arrows, dots (real approved reviews only) */
        if (sec.id === 'reviews') {
          if (approvedReviews.length === 0) return null;
          return (
            <section key="reviews" data-testid="softvally-reviews" className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg sm:text-2xl font-bold text-[#2E1E26]">ক্রেতাদের রিভিউ</h2>
                {reviewPages > 1 && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReviewPage((p) => (p - 1 + reviewPages) % reviewPages)}
                      aria-label="আগের রিভিউ"
                      className="w-8 h-8 rounded-full bg-white border border-[#EEDCE2] text-[#4A2B38] hover:text-[var(--sv-accent,#BE3E6D)] flex items-center justify-center shadow-sm cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewPage((p) => (p + 1) % reviewPages)}
                      aria-label="পরের রিভিউ"
                      className="w-8 h-8 rounded-full bg-white border border-[#EEDCE2] text-[#4A2B38] hover:text-[var(--sv-accent,#BE3E6D)] flex items-center justify-center shadow-sm cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {visibleReviews.map((review) => {
                  const reviewCity = (review as any).city || (review as any).district || '';
                  return (
                    <article
                      key={review.id}
                      className="bg-white rounded-[18px] border border-[#F1E2E7] p-5 shadow-[0_6px_22px_-14px_rgba(122,40,72,0.16)] flex flex-col gap-3"
                    >
                      <div className="flex items-center gap-0.5 text-[#D97706]" aria-label={`${review.rating} স্টার`}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-4 h-4 ${
                              i < Math.round(review.rating) ? 'fill-current' : 'text-[#EBDCE1]'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-sm text-[#3C2831] leading-relaxed line-clamp-4 flex-1">
                        &ldquo;{review.comment}&rdquo;
                      </p>
                      <div className="pt-2.5 border-t border-[#F6EBF0] flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-bold text-[#2E1E26] truncate">
                            {review.customerName || review.userName || 'ক্রেতা'}
                          </p>
                          {reviewCity && (
                            <p className="text-[11px] text-[#8B6F7B] truncate">{reviewCity}</p>
                          )}
                        </div>
                        {review.verifiedPurchase && (
                          <span className="text-[#15803D] font-semibold shrink-0">ভেরিফায়েড</span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              {reviewPages > 1 && (
                <div className="flex items-center justify-center gap-1.5">
                  {Array.from({ length: reviewPages }).map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      aria-label={`রিভিউ পেজ ${idx + 1}`}
                      onClick={() => setReviewPage(idx)}
                      className={`h-1.5 rounded-full transition-all cursor-pointer ${
                        idx === reviewPage
                          ? 'w-5 bg-[var(--sv-accent,#BE3E6D)]'
                          : 'w-1.5 bg-[#E0CCD3]'
                      }`}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        }

        /* NEWSLETTER: pale pink rounded card, overlapping top envelope badge, pill input with rose Subscribe inside */
        if (sec.id === 'newsletter') {
          return (
            <section
              key="newsletter"
              data-testid="softvally-newsletter"
              className="relative pt-7"
            >
              <div className="relative overflow-visible rounded-[24px] bg-[#FCEBF1] border border-[#F2D9E3] px-5 sm:px-10 pt-11 pb-8 sm:pb-10 text-center space-y-4">
                {/* Decorative soft circles */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-6 right-8 w-24 h-24 rounded-full bg-white/35 overflow-hidden"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-8 left-6 w-28 h-28 rounded-full bg-[#F7D6E3]/45 overflow-hidden"
                />

                {/* Envelope icon badge overlapping top edge */}
                <div
                  aria-hidden="true"
                  className="w-12 h-12 rounded-full bg-[var(--sv-accent,#BE3E6D)] text-white shadow-[0_8px_20px_-6px_rgba(190,62,109,0.55)] border-4 border-[var(--sv-bg,#FFF7F9)] flex items-center justify-center absolute -top-6 left-1/2 -translate-x-1/2"
                >
                  <Mail className="w-5 h-5" />
                </div>

                <div className="relative z-10 max-w-xl mx-auto space-y-1.5">
                  <h2 className="text-lg sm:text-2xl font-bold text-[#2E1E26]">
                    নতুন কালেকশন ও অফার আপডেট
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6D4858]">
                    ইমেইল দিন — নতুন পণ্য ও বিশেষ ছাড়ের খবর সবার আগে পান।
                  </p>
                </div>

                <form
                  onSubmit={handleNewsletterSubmit}
                  className="relative z-10 max-w-md mx-auto flex items-center rounded-full bg-white border border-[#EED2DC] p-1.5 shadow-[0_6px_18px_-12px_rgba(122,40,72,0.2)] focus-within:border-[var(--sv-accent,#BE3E6D)]"
                >
                  <input
                    type="email"
                    value={newsletterEmail}
                    onChange={(e) => setNewsletterEmail(e.target.value)}
                    placeholder="আপনার ইমেইল ঠিকানা"
                    aria-label="ইমেইল ঠিকানা"
                    className="flex-1 min-w-0 h-9 sm:h-10 px-4 bg-transparent text-xs sm:text-sm text-[#2E1E26] placeholder:text-[#9E7E8B] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={newsletterState === 'submitting'}
                    className="h-9 sm:h-10 px-5 sm:px-6 rounded-full bg-[var(--sv-accent,#BE3E6D)] hover:bg-[var(--sv-accent-hover,#A3315B)] disabled:opacity-65 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors"
                  >
                    {newsletterState === 'submitting' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    সাবস্ক্রাইব
                  </button>
                </form>

                {newsletterMessage && (
                  <p
                    role="status"
                    data-testid={`softvally-newsletter-${newsletterState}`}
                    className={`relative z-10 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 ${
                      newsletterState === 'success' ? 'text-[#15803D]' : 'text-[#9F1239]'
                    }`}
                  >
                    {newsletterState === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{newsletterMessage}</span>
                  </p>
                )}

                <p className="relative z-10 text-[11px] text-[#8B6B79]">
                  যেকোনো সময় আনসাবস্ক্রাইব করতে পারবেন। কোনো স্প্যাম নেই।
                </p>
              </div>
            </section>
          );
        }

        return null;
      })}

      {/* Scroll-to-top circular button (sits cleanly above floating chat launcher) */}
      {showScrollTop && (
        <button
          type="button"
          data-testid="softvally-scroll-top"
          aria-label="উপরে যান"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="fixed bottom-36 sm:bottom-22 right-4 sm:right-6 z-40 w-10 h-10 rounded-full bg-white hover:bg-[#FFF5F8] text-[var(--sv-accent,#BE3E6D)] border border-[#EED5DF] shadow-md flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
