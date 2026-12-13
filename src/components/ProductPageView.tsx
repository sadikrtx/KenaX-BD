import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import {
  Star,
  ShoppingCart,
  ShieldCheck,
  Truck,
  RotateCcw,
  CheckCircle,
  Play,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  Heart,
  Check,
  Share2,
  ArrowLeft,
  ArrowUp,
  Clock,
  Package,
  Award,
  MessageSquare,
  Send,
  AlertCircle,
  AlertTriangle,
  FolderUp,
  Film,
  Loader2,
  Plus,
  Phone,
} from 'lucide-react';
import { Product, UserRole, Order, CustomerRecord, ProductHistoryEntry, SiteSettings, VariantLibraryType, CategoryItem, Coupon } from '../types';
import { FormattedText } from './FormattedText';
import { ProductCard } from './ProductCard';
import { resolvePageBlocks, type StorePageBlock } from '../utils/storePageBuilder';
import { StorefrontContentBlock } from './StorefrontContentBlock';
import { applyProductOpenGraphMeta, restoreStoreOpenGraphMeta } from '../utils/seo';
import { getOptimizedImageUrl, NEUTRAL_PRODUCT_PLACEHOLDER, markImageLoaded, getVideoThumbnail } from '../utils/imageOptimizer';
import {
  resolveProductVideoMedia,
  getSynchronouslyResolvedVideoMedia,
  resolveProductOriginalImages,
  saveReviewToDB,
  getReviewsFromDB,
  subscribeToReviews,
} from '../lib/firebase';
import { Review } from '../types';
import { uploadCustomerReviewPhoto, resolveGoogleDriveUrl, getDriveDirectImageUrl, handleImageErrorFallback } from '../lib/googleDriveService';
import { ProductVideoPlayer } from './ProductVideoPlayer';
import {
  formatInsufficientStockMessage,
  getProductStockStatus,
  getProductTotalStock,
  getStockStatusInfo,
  isPlaceholderStock999,
} from '../utils/stockUtils';
import { emitStorefrontToast } from './ProductCard';
import { isGibberishOrEmptyText } from '../utils/catalogueSanitizer';
import { formatTaka, toBanglaDigits } from '../utils/formatters';
import { HighlightIcon } from './HighlightIcon';
import { DEFAULT_PRODUCT_HIGHLIGHTS } from '../utils/highlightConstants';
import { useLanguage } from '../context/LanguageContext';
import { trackPixelViewContent } from '../utils/pixelTracker';
import {
  getStoreContactInfo,
  isProductPublished,
  computeProductDiscountPercent,
} from '../utils/storefrontHelpers';
import { getUnifiedDeliverySettings } from '../utils/deliveryZoneHelper';
import { getRecentlyViewedProductIds, recordRecentlyViewedProduct } from '../utils/recentlyViewed';
import {
  DEFAULT_VARIANT_TYPES,
  findMatchingProductVariant,
  formatVariantValueDisplay,
  isColorAxis,
  isSizeAxis,
  isVariantChoiceOutOfStock,
  resolveVariantColorHex,
} from '../utils/variantSystem';
import {
  buildGalleryAndColorMap,
  resolveColorSwatchGalleryTarget,
  resolveInitialProductGalleryState,
  resolveSlideChangeGalleryState,
} from '../utils/productGallerySync';
import { getLocalizedColorLabel } from '../utils/colorBilingual';
import {
  computeMobileAccordionScrollAdjustment,
  measureStickyHeaderOffset,
} from '../utils/mobileAccordionScroll';

type MobileProductSectionId = 'details' | 'specs' | 'reviews' | 'shipping';

const MobileAccordionPanel: React.FC<{
  animateOnMount: boolean;
  children: React.ReactNode;
}> = ({ animateOnMount, children }) => {
  const [expanded, setExpanded] = useState(!animateOnMount);

  useEffect(() => {
    if (!animateOnMount) {
      setExpanded(true);
      return;
    }
    let innerRaf = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        setExpanded(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(outerRaf);
      window.cancelAnimationFrame(innerRaf);
    };
  }, [animateOnMount]);

  return (
    <div
      className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none ${
        expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
      }`}
    >
      <div className="overflow-hidden min-w-0">
        <div className="px-4 py-4 bg-white border-t border-[#EDE7DD]/70">
          {children}
        </div>
      </div>
    </div>
  );
};

export interface CustomerReview {
  id: string;
  userName: string;
  rating: number;
  date: string;
  comment: string;
  photos?: string[];
  verifiedPurchase: boolean;
  likes?: number;
  isPendingApproval?: boolean;
  sellerReply?: string;
  sellerReplyAt?: string;
}

export interface ProductVariantSelectionMeta {
  variantId?: string;
  variantAttributes?: Record<string, string>;
  selectedColor?: string;
  selectedSize?: string;
  price?: number;
}

interface ProductPageViewProps {
  product: Product;
  allProducts: Product[];
  onSelectProduct: (product: Product) => void;
  onAddToCart: (
    product: Product,
    quantity: number,
    variant?: string,
    customImage?: string,
    variantMeta?: ProductVariantSelectionMeta
  ) => void;
  onBuyNow: (
    product: Product,
    quantity: number,
    variant?: string,
    customImage?: string,
    variantMeta?: ProductVariantSelectionMeta
  ) => void;
  onToggleWishlist: (product: Product) => void;
  isWishlisted: boolean;
  wishlist: Product[];
  currentRole: UserRole;
  isLoggedIn?: boolean;
  onOpenCustomerAuth?: () => void;
  onNavigate: (view: string) => void;
  onSelectCategory?: (category: string, subcategory?: string, subSubcategory?: string) => void;
  insideDhakaFee?: number;
  outsideDhakaFee?: number;
  orders?: Order[];
  currentCustomer?: CustomerRecord | null;
  onBack?: () => void;
  previousItem?: ProductHistoryEntry | null;
  siteSettings?: SiteSettings;
  helplinePhone?: string;
  whatsappNumber?: string;
  variantTypes?: VariantLibraryType[];
  categories?: CategoryItem[];
  coupons?: Coupon[];
  onCopyCoupon?: (code: string) => void;
}

export const ProductPageView: React.FC<ProductPageViewProps> = ({
  product,
  allProducts,
  onSelectProduct,
  onAddToCart,
  onBuyNow,
  onToggleWishlist,
  isWishlisted,
  wishlist,
  currentRole,
  isLoggedIn = false,
  onOpenCustomerAuth,
  onNavigate,
  onSelectCategory,
  insideDhakaFee = 60,
  outsideDhakaFee = 120,
  orders = [],
  currentCustomer = null,
  onBack,
  previousItem = null,
  siteSettings,
  helplinePhone,
  whatsappNumber,
  variantTypes = DEFAULT_VARIANT_TYPES,
  categories = [],
  coupons = [],
  onCopyCoupon,
}) => {
  const { t, language } = useLanguage();
  const storeContact = useMemo(() => getStoreContactInfo(siteSettings), [siteSettings]);
  const unifiedDelivery = useMemo(() => getUnifiedDeliverySettings(siteSettings), [siteSettings]);
  const safeInsideDhaka = Number.isFinite(unifiedDelivery.insideDhakaFee)
    ? unifiedDelivery.insideDhakaFee
    : typeof insideDhakaFee === 'number' && !isNaN(insideDhakaFee)
      ? insideDhakaFee
      : storeContact.insideDhakaCharge;
  const safeOutsideDhaka = Number.isFinite(unifiedDelivery.outsideDhakaFee)
    ? unifiedDelivery.outsideDhakaFee
    : typeof outsideDhakaFee === 'number' && !isNaN(outsideDhakaFee)
      ? outsideDhakaFee
      : storeContact.outsideDhakaCharge;
  const safeSubDhaka = unifiedDelivery.subDhakaFee;

  // Contact Phone and WhatsApp computations
  const effectiveCallPhone = (helplinePhone || storeContact.phone).trim();
  const cleanCallPhone = effectiveCallPhone.replace(/[^0-9+]/g, '');

  const effectiveWhatsApp = (whatsappNumber || siteSettings?.whatsappNumber || storeContact.phone).trim();
  const cleanWhatsApp = effectiveWhatsApp.replace(/[^0-9]/g, '');
  const intlWhatsApp = cleanWhatsApp.startsWith('88') ? cleanWhatsApp : `88${cleanWhatsApp.startsWith('0') ? cleanWhatsApp : '0' + cleanWhatsApp}`;
  const whatsappUrl = `https://wa.me/${intlWhatsApp}?text=${encodeURIComponent(
    `আসসালামু আলাইকুম! আমি "${product.name}" প্রোডাক্টটি সম্পর্কে জানতে চাচ্ছি।\nমূল্য: ৳${product.price}\nলিঙ্ক: ${typeof window !== 'undefined' ? `${window.location.origin}/?product=${product.id}` : ''}`
  )}`;

  const initialGalleryState = useMemo(
    () => resolveInitialProductGalleryState(product, variantTypes),
    [product, variantTypes]
  );

  const [selectedImageIndex, setSelectedImageIndex] = useState(
    () => initialGalleryState.selectedImageIndex
  );
  const [isInlineVideoPlaying, setIsInlineVideoPlaying] = useState(false);
  const [resolvedInlineVideoThumbSrc, setResolvedInlineVideoThumbSrc] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<MobileProductSectionId>('details');
  const [mobileOpenSection, setMobileOpenSection] = useState<MobileProductSectionId | null>('details');
  const mobileSectionRefs = useRef<Partial<Record<MobileProductSectionId, HTMLDivElement | null>>>({});
  const pendingMobileAnchorRef = useRef<{
    sectionId: MobileProductSectionId;
    prevHeaderTop: number;
  } | null>(null);
  const hasInteractedMobileAccordionRef = useRef(false);
  const [isPaused, setIsPaused] = useState(false);
  const [holdUntil, setHoldUntil] = useState<number>(() => Date.now() + 4000);
  const [manualInteractionTick, setManualInteractionTick] = useState(0);
  const [recentProductIds, setRecentProductIds] = useState<string[]>([]);
  const [isBuyAreaPassed, setIsBuyAreaPassed] = useState(false);
  const [isFooterInView, setIsFooterInView] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const buyAreaRef = useRef<HTMLDivElement>(null);
  const detailsSectionRef = useRef<HTMLDivElement>(null);
  const leftThumbStripRef = useRef<HTMLDivElement>(null);
  const bottomThumbStripRef = useRef<HTMLDivElement>(null);
  const [leftThumbOverflow, setLeftThumbOverflow] = useState({ canUp: false, canDown: false });
  const [bottomThumbOverflow, setBottomThumbOverflow] = useState({ canPrev: false, canNext: false });

  const thumbnailPosition: 'bottom' | 'left' =
    siteSettings?.productThumbnailPosition === 'left' ? 'left' : 'bottom';

  // Variations state (initialised cleanly in sync with initial displayed gallery image)
  const [selectedAxes, setSelectedAxes] = useState<Record<string, string>>(
    () => initialGalleryState.selections
  );
  const [activeColorImage, setActiveColorImage] = useState<string | null>(
    () => initialGalleryState.activeColorImage
  );
  const [variationError, setVariationError] = useState<string | null>(null);
  const selectedAxesRef = useRef(selectedAxes);
  selectedAxesRef.current = selectedAxes;

  const variantEval = useMemo(
    () => findMatchingProductVariant(product, selectedAxes, variantTypes),
    [product, selectedAxes, variantTypes]
  );
  const {
    axes,
    variants: normalizedVariants,
    matchedVariant,
    allRequiredAxesSelected,
    effectivePrice: activeUnitPrice,
    effectiveOriginalPrice: activeOriginalPrice,
    effectiveStock: activeStock,
    effectiveSku: resolvedVariantSku,
  } = variantEval;

  const selectedColorAxis = axes.find((ax) => isColorAxis(ax));
  const selectedSizeAxis = axes.find((ax) => isSizeAxis(ax));
  const selectedColor = selectedColorAxis ? selectedAxes[selectedColorAxis.typeName] || '' : '';
  const selectedSize = selectedSizeAxis ? selectedAxes[selectedSizeAxis.typeName] || '' : '';

  const isUnverifiedStock999 = useMemo(() => isPlaceholderStock999(product), [product]);

  // Single source of truth for real available stock cap (Admin === Storefront):
  // - Placeholder 999 stock stays buyable on the storefront (flagged in Admin only)
  // - Products with explicit variant rows use the matched variant's stock
  // - Products without explicit variant rows use product total stock
  const effectiveMaxStock = useMemo(() => {
    if (axes.length > 0 && normalizedVariants.length > 0 && allRequiredAxesSelected) {
      return Math.max(0, Number(matchedVariant ? matchedVariant.stock ?? activeStock : 0));
    }
    const raw = axes.length > 0 ? activeStock : getProductTotalStock(product);
    return Math.max(0, Number(raw ?? getProductTotalStock(product) ?? 0));
  }, [
    axes.length,
    normalizedVariants.length,
    allRequiredAxesSelected,
    matchedVariant,
    activeStock,
    product,
  ]);

  // Keep quantity clamped whenever the active variant or stock changes
  useEffect(() => {
    if (!product?.isPreOrder && effectiveMaxStock > 0 && quantity > effectiveMaxStock) {
      setQuantity(effectiveMaxStock);
    }
  }, [product?.isPreOrder, effectiveMaxStock, quantity]);

  const computedDiscountPct = useMemo(
    () => computeProductDiscountPercent(activeUnitPrice, activeOriginalPrice),
    [activeUnitPrice, activeOriginalPrice]
  );

  const [resolvedFullProduct, setResolvedFullProduct] = useState<Product>(product);

  useEffect(() => {
    setResolvedFullProduct(product);
    const hasUnresolvedMedia =
      (Array.isArray(product?.images) &&
        product.images.some((img) => typeof img === 'string' && img.startsWith('media://'))) ||
      (Array.isArray(product?.colors) &&
        product.colors.some((c) => typeof c?.imageUrl === 'string' && c.imageUrl.startsWith('media://')));
    if (!hasUnresolvedMedia) return;

    let cancelled = false;
    resolveProductOriginalImages(product)
      .then((hydrated) => {
        if (!cancelled && hydrated) {
          setResolvedFullProduct(hydrated);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [product]);

  const galleryMapping = useMemo(
    () => buildGalleryAndColorMap(resolvedFullProduct, variantTypes),
    [resolvedFullProduct, variantTypes]
  );

  // List of valid product images (deduplicated & includes every colour-variant image)
  const validProductImages = galleryMapping.galleryImages;

  const hasVideo = Boolean(product?.videoUrl && product.videoUrl.trim() !== '');
  const totalSlides = validProductImages.length;

  const videoThumbnailUrl = useMemo(() => {
    return hasVideo ? getVideoThumbnail(product?.videoUrl, validProductImages[0]) : null;
  }, [hasVideo, product?.videoUrl, validProductImages]);

  useEffect(() => {
    let cancelled = false;
    const raw = product?.videoUrl?.trim() || '';
    if (!raw) {
      setResolvedInlineVideoThumbSrc('');
      return;
    }
    if (raw.startsWith('media://productVideoMedia/')) {
      const sync = getSynchronouslyResolvedVideoMedia(raw);
      if (sync) {
        setResolvedInlineVideoThumbSrc(sync);
        return;
      }
      resolveProductVideoMedia(raw).then((val) => {
        if (!cancelled) setResolvedInlineVideoThumbSrc(val || '');
      });
    } else {
      setResolvedInlineVideoThumbSrc(raw);
    }
    return () => {
      cancelled = true;
    };
  }, [product?.videoUrl]);

  // Added to cart feedback state
  const [addedFeedback, setAddedFeedback] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // Reviews state with real-time Cloud Firestore persistence (no shared localStorage cache)
  const [dbReviewsList, setDbReviewsList] = useState<Review[]>([]);

  // Track locally submitted review IDs by this visitor across page reloads
  const [mySubmittedReviewIds, setMySubmittedReviewIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('kenax_my_submitted_reviews');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    let isMounted = true;
    let snapshotReceived = false;

    const unsub = subscribeToReviews((liveReviews) => {
      snapshotReceived = true;
      if (isMounted && liveReviews) {
        setDbReviewsList(liveReviews);
      }
    });

    const fallbackTimer = window.setTimeout(() => {
      if (isMounted && !snapshotReceived) {
        getReviewsFromDB()
          .then((items) => {
            if (isMounted && items && items.length > 0) {
              setDbReviewsList(items);
            }
          })
          .catch(() => {});
      }
    }, 1500);

    return () => {
      isMounted = false;
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, []);

  // Compute active reviews for this product (Preserves all existing reviews and merges newly submitted ones)
  const reviews = useMemo<CustomerReview[]>(() => {
    if (!product?.id) return [];
    
    // 1. Get all reviews matching this product ID from DB
    const matching = dbReviewsList.filter(
      (r) => r.productId === product.id || r.productName?.toLowerCase() === product.name?.toLowerCase()
    );

    // 2. All visitors (guests, accounts, all devices) see all active reviews
    const visibleReviews = matching.filter(
      (r) => r.status !== 'hidden' && (r as any).status !== 'rejected'
    );

    const mappedRealReviews: CustomerReview[] = visibleReviews.map((r) => {
      let formattedDate = 'Recently';
      if (r.createdAt) {
        try {
          const dateObj = new Date(r.createdAt);
          formattedDate = dateObj.toLocaleDateString(language === 'bn' ? 'bn-BD' : 'en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
          });
        } catch {}
      }
      return {
        id: r.id,
        userName: r.customerName || r.userName || 'ক্রেতা',
        rating: r.rating || 5,
        date: formattedDate,
        comment: r.comment || '',
        photos: (r.photos || []).map((pUrl) => (typeof pUrl === 'string' ? resolveGoogleDriveUrl(pUrl) : pUrl)),
        verifiedPurchase: Boolean(
          !r.isAdminAdded &&
            r.source !== 'admin_manual' &&
            (r.verifiedPurchase || mySubmittedReviewIds.includes(r.id))
        ),
        likes: 2,
        isPendingApproval: r.status === 'pending' && mySubmittedReviewIds.includes(r.id),
        sellerReply: typeof r.sellerReply === 'string' && r.sellerReply.trim() ? r.sellerReply.trim() : undefined,
        sellerReplyAt: r.sellerReplyAt,
      };
    });

    return mappedRealReviews;
  }, [product?.id, product?.name, dbReviewsList, mySubmittedReviewIds, language]);

  const reviewStats = useMemo(() => {
    const count = reviews.length;
    if (count === 0) {
      return {
        count: 0,
        avgRating: 0,
        breakdown: [5, 4, 3, 2, 1].map((star) => ({ star, count: 0, pct: 0 })),
      };
    }
    const sum = reviews.reduce((acc, r) => acc + Math.max(1, Math.min(5, Number(r.rating) || 0)), 0);
    const avgRating = Number((sum / count).toFixed(1));
    const breakdown = [5, 4, 3, 2, 1].map((star) => {
      const starCount = reviews.filter((r) => Math.round(Number(r.rating) || 0) === star).length;
      const pct = Math.round((starCount / count) * 100);
      return { star, count: starCount, pct };
    });
    return { count, avgRating, breakdown };
  }, [reviews]);

  // New review form
  const [newReviewRating, setNewReviewRating] = useState(5);
  const [newReviewName, setNewReviewName] = useState('');
  const [newReviewComment, setNewReviewComment] = useState('');
  const [newReviewPhotos, setNewReviewPhotos] = useState<string[]>([]);
  const [photoInputUrl, setPhotoInputUrl] = useState('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [isUploadingReviewMedia, setIsUploadingReviewMedia] = useState(false);
  const [reviewMediaUploadProgress, setReviewMediaUploadProgress] = useState(0);
  const [reviewMediaUploadMsg, setReviewMediaUploadMsg] = useState<string | null>(null);
  const customerFileInputRef = useRef<HTMLInputElement>(null);
  const [isZooming, setIsZooming] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [touchZoomScale, setTouchZoomScale] = useState(1);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const lastTapTimeRef = useRef<number>(0);

  const handleMouseMoveZoom = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    setZoomOrigin({ x, y });
    if (!isZooming) setIsZooming(true);
  };

  const handleMouseLeaveZoom = () => {
    setIsZooming(false);
  };

  const handleGalleryTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    setIsPaused(true);
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartScaleRef.current = touchZoomScale;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapTimeRef.current < 300) {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = Math.max(0, Math.min(100, ((e.touches[0].clientX - rect.left) / rect.width) * 100));
        const y = Math.max(0, Math.min(100, ((e.touches[0].clientY - rect.top) / rect.height) * 100));
        setZoomOrigin({ x, y });
        setTouchZoomScale((prev) => (prev > 1.1 ? 1 : 2.1));
      }
      lastTapTimeRef.current = now;
    }
  };

  const handleGalleryTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const nextScale = Math.max(1, Math.min(2.6, pinchStartScaleRef.current * (dist / pinchStartDistRef.current)));
      setTouchZoomScale(nextScale);
    }
  };

  const handleGalleryTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      pinchStartDistRef.current = null;
    }
    if (touchZoomScale <= 1.05) {
      setTouchZoomScale(1);
      setIsPaused(false);
    }
  };

  // Initialize variation + gallery sync states when product changes
  useEffect(() => {
    const init = resolveInitialProductGalleryState(product, variantTypes);
    setSelectedAxes(init.selections);
    setActiveColorImage(init.activeColorImage);
    setSelectedImageIndex(init.selectedImageIndex);
    setVariationError(null);
    setIsInlineVideoPlaying(false);
    setQuantity(1);
    setAddedFeedback(false);
    setTouchZoomScale(1);
    setActiveTab('details');
    hasInteractedMobileAccordionRef.current = false;
    pendingMobileAnchorRef.current = null;
    setMobileOpenSection('details');
    setIsBuyAreaPassed(false);
    const hasReviewedThisSession = typeof window !== 'undefined' && product?.id && sessionStorage.getItem('kenax_reviewed_' + product.id) === 'true';
    setReviewSubmitted(Boolean(hasReviewedThisSession));
    setIsPaused(false);

    // 4-second hold on initial load
    setHoldUntil(Date.now() + 4000);
    setManualInteractionTick((t) => t + 1);

    // Immediately ensure viewport is at top smoothly without bottom-to-top scroll animation lag
    window.scrollTo({ top: 0, behavior: 'instant' });

    // Track Meta / TikTok / Google ViewContent
    if (product && product.id) {
      try {
        trackPixelViewContent(product, siteSettings);
      } catch {}
    }
  }, [product?.id]);

  // PART D: Deferred per-visitor browser-only Recently Viewed read & record (after main content renders, zero DB writes)
  useEffect(() => {
    if (!product?.id) return;
    const currentId = product.id;
    const timer = window.setTimeout(() => {
      const existing = getRecentlyViewedProductIds(currentId, 10);
      setRecentProductIds(existing);
      recordRecentlyViewedProduct(currentId);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [product?.id]);

  // PART E & F: Track main buy area scroll-out, footer visibility, and back-to-top threshold
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const hasIO = 'IntersectionObserver' in window;
    let rafId: number | null = null;

    const evaluateScroll = () => {
      rafId = null;
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const shouldShow = y > Math.max(400, window.innerHeight * 0.9);
      setShowBackToTop((prev) => (prev === shouldShow ? prev : shouldShow));

      if (!hasIO) {
        const buyEl = buyAreaRef.current;
        if (buyEl) {
          const rect = buyEl.getBoundingClientRect();
          const passed = rect.bottom < 0;
          setIsBuyAreaPassed((prev) => (prev === passed ? prev : passed));
        }
      }
    };

    const scheduleEvaluate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluateScroll);
    };

    evaluateScroll();
    window.addEventListener('scroll', scheduleEvaluate, { passive: true });
    window.addEventListener('resize', scheduleEvaluate, { passive: true });

    let buyObserver: IntersectionObserver | null = null;
    if (buyAreaRef.current && hasIO) {
      buyObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          const passed = !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
          setIsBuyAreaPassed((prev) => (prev === passed ? prev : passed));
        },
        { threshold: 0 }
      );
      buyObserver.observe(buyAreaRef.current);
    }

    let footerObserver: IntersectionObserver | null = null;
    const footerEl = document.querySelector('footer');
    if (footerEl && hasIO) {
      footerObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          setIsFooterInView((prev) => (prev === entry.isIntersecting ? prev : entry.isIntersecting));
        },
        { threshold: 0.12 }
      );
      footerObserver.observe(footerEl);
    }

    return () => {
      window.removeEventListener('scroll', scheduleEvaluate);
      window.removeEventListener('resize', scheduleEvaluate);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      buyObserver?.disconnect();
      footerObserver?.disconnect();
    };
  }, [product?.id]);

  const showStickyOrderBar = isBuyAreaPassed && !isFooterInView;

  // Lift floating chat button smoothly while sticky order bar is visible so both remain unobstructed and tappable
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.setProperty(
      '--kenax-sticky-bar-offset',
      showStickyOrderBar ? '68px' : '0px'
    );
    return () => {
      document.documentElement.style.setProperty('--kenax-sticky-bar-offset', '0px');
    };
  }, [showStickyOrderBar]);

  // Dynamically apply individual product OpenGraph Social Preview & SEO meta tags (§4)
  useEffect(() => {
    if (!product) return;
    const variantStr = matchedVariant?.name || Object.values(selectedAxes).filter(Boolean).join(' · ') || undefined;
    applyProductOpenGraphMeta(
      product,
      variantStr,
      activeColorImage || undefined,
      siteSettings?.seoSettings
    );

    return () => {
      // Clean up when leaving product page
      restoreStoreOpenGraphMeta(siteSettings?.seoSettings);
    };
  }, [product, selectedAxes, matchedVariant, activeColorImage, siteSettings?.seoSettings]);

  const updateThumbOverflowIndicators = useCallback(() => {
    const leftEl = leftThumbStripRef.current;
    if (leftEl) {
      setLeftThumbOverflow({
        canUp: leftEl.scrollTop > 4,
        canDown: leftEl.scrollTop + leftEl.clientHeight < leftEl.scrollHeight - 4,
      });
    } else {
      setLeftThumbOverflow({ canUp: false, canDown: false });
    }

    const bottomEl = bottomThumbStripRef.current;
    if (bottomEl) {
      setBottomThumbOverflow({
        canPrev: bottomEl.scrollLeft > 4,
        canNext: bottomEl.scrollLeft + bottomEl.clientWidth < bottomEl.scrollWidth - 4,
      });
    } else {
      setBottomThumbOverflow({ canPrev: false, canNext: false });
    }
  }, []);

  useEffect(() => {
    const rafId = window.requestAnimationFrame(updateThumbOverflowIndicators);
    window.addEventListener('resize', updateThumbOverflowIndicators, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', updateThumbOverflowIndicators);
    };
  }, [totalSlides, thumbnailPosition, product?.id, updateThumbOverflowIndicators]);

  // Keep active thumbnail visible inside its own strip container without ever scrolling the page
  useEffect(() => {
    const keepActiveThumbVisible = (container: HTMLDivElement | null, axis: 'x' | 'y') => {
      if (!container) return;
      const activeBtn = container.children[selectedImageIndex] as HTMLElement | undefined;
      if (!activeBtn) return;

      if (axis === 'y') {
        const top = activeBtn.offsetTop;
        const bottom = top + activeBtn.offsetHeight;
        if (top < container.scrollTop) {
          container.scrollTo({ top: Math.max(0, top - 8), behavior: 'smooth' });
        } else if (bottom > container.scrollTop + container.clientHeight) {
          container.scrollTo({
            top: bottom - container.clientHeight + 8,
            behavior: 'smooth',
          });
        }
      } else {
        const left = activeBtn.offsetLeft;
        const right = left + activeBtn.offsetWidth;
        if (left < container.scrollLeft) {
          container.scrollTo({ left: Math.max(0, left - 8), behavior: 'smooth' });
        } else if (right > container.scrollLeft + container.clientWidth) {
          container.scrollTo({
            left: right - container.clientWidth + 8,
            behavior: 'smooth',
          });
        }
      }
    };

    keepActiveThumbVisible(leftThumbStripRef.current, 'y');
    keepActiveThumbVisible(bottomThumbStripRef.current, 'x');
    const tId = window.setTimeout(updateThumbOverflowIndicators, 220);
    return () => window.clearTimeout(tId);
  }, [selectedImageIndex, totalSlides, thumbnailPosition, updateThumbOverflowIndicators]);

  const scrollLeftThumbs = (direction: 'up' | 'down') => {
    const el = leftThumbStripRef.current;
    if (!el) return;
    el.scrollBy({ top: direction === 'up' ? -150 : 150, behavior: 'smooth' });
  };

  const scrollBottomThumbs = (direction: 'prev' | 'next') => {
    const el = bottomThumbStripRef.current;
    if (!el) return;
    el.scrollBy({ left: direction === 'prev' ? -180 : 180, behavior: 'smooth' });
  };

  // Auto-Slide gallery images only; NEVER mutates selected variant/colour axes (image follows selection, not reverse).
  useEffect(() => {
    if (isPaused || totalSlides <= 1) return;

    const remainingHold = Math.max(0, holdUntil - Date.now());
    const delay = remainingHold > 0 ? remainingHold : 3000;

    const timer = window.setTimeout(() => {
      if (isPaused) return;
      const slideRes = resolveSlideChangeGalleryState({
        targetIndex: selectedImageIndex + 1,
        galleryImages: validProductImages,
        imageToColorMap: galleryMapping.imageToColorMap,
        colorAxis: selectedColorAxis,
        currentSelections: selectedAxesRef.current,
      });
      setSelectedImageIndex(slideRes.nextIndex);
      setActiveColorImage(slideRes.nextActiveColorImage);
    }, delay);

    return () => window.clearTimeout(timer);
  }, [
    selectedImageIndex,
    holdUntil,
    manualInteractionTick,
    isPaused,
    totalSlides,
    validProductImages,
    galleryMapping.imageToColorMap,
    selectedColorAxis,
  ]);

  const hasSpecifications = Boolean(
    product.specifications && Object.keys(product.specifications).length > 0
  );

  const activeSku = resolvedVariantSku || product.sku;

  // Handle axis selection cleanly (keeps selected colour & displayed image in sync and resets hold timer)
  const handleSelectAxisOption = (
    axisTypeName: string,
    displayValue: string,
    isColor: boolean,
    colorImageUrl?: string
  ) => {
    setVariationError(null);
    const alreadySelected = selectedAxes[axisTypeName] === displayValue;

    if (isColor) {
      const nextAxes = alreadySelected
        ? selectedAxes
        : { ...selectedAxes, [axisTypeName]: displayValue };

      if (!alreadySelected) {
        setSelectedAxes(nextAxes);
      }

      const nextVariantEval = findMatchingProductVariant(product, nextAxes, variantTypes);
      const target = resolveColorSwatchGalleryTarget({
        colorDisplayValue: displayValue,
        explicitColorImageUrl: colorImageUrl || nextVariantEval.matchedVariant?.image,
        colorToImageMap: galleryMapping.colorToImageMap,
        galleryImages: validProductImages,
        currentImageIndex: selectedImageIndex,
      });

      setSelectedImageIndex(target.nextImageIndex);
      setActiveColorImage(target.nextActiveColorImage);
      setHoldUntil(Date.now() + 4000);
      setManualInteractionTick((t) => t + 1);
      return;
    }

    const next = { ...selectedAxes };
    if (alreadySelected) {
      delete next[axisTypeName];
    } else {
      next[axisTypeName] = displayValue;
    }
    setSelectedAxes(next);

    // If the newly selected variant combination has its own dedicated image, sync it
    const nextVariantEval = findMatchingProductVariant(product, next, variantTypes);
    const comboImg = nextVariantEval.matchedVariant?.image?.trim();
    if (comboImg) {
      const foundIdx = validProductImages.findIndex((img) => img === comboImg);
      if (foundIdx >= 0) setSelectedImageIndex(foundIdx);
      setActiveColorImage(comboImg);
    }

    setHoldUntil(Date.now() + 4000);
    setManualInteractionTick((t) => t + 1);
  };

  const applySlideChange = (targetIdx: number) => {
    const slideRes = resolveSlideChangeGalleryState({
      targetIndex: targetIdx,
      galleryImages: validProductImages,
      imageToColorMap: galleryMapping.imageToColorMap,
      colorAxis: selectedColorAxis,
      currentSelections: selectedAxes,
    });
    setSelectedImageIndex(slideRes.nextIndex);
    setActiveColorImage(slideRes.nextActiveColorImage);
    setHoldUntil(Date.now() + 4000);
    setManualInteractionTick((t) => t + 1);
  };

  const handleSelectImageSlide = (idx: number) => {
    applySlideChange(idx);
  };

  const handlePrevSlide = () => {
    if (totalSlides <= 1) return;
    applySlideChange(selectedImageIndex - 1);
  };

  const handleNextSlide = () => {
    if (totalSlides <= 1) return;
    applySlideChange(selectedImageIndex + 1);
  };

  // Compose complete variant string & metadata for Cart & Checkout
  const getSelectedVariantString = () => {
    if (matchedVariant?.name) return matchedVariant.name;
    const parts = axes.map((ax) => selectedAxes[ax.typeName]).filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : undefined;
  };

  const buildVariantMeta = (): ProductVariantSelectionMeta => ({
    variantId: matchedVariant?.id,
    variantAttributes: Object.keys(selectedAxes).length > 0 ? { ...selectedAxes } : undefined,
    selectedColor: selectedColor || undefined,
    selectedSize: selectedSize || undefined,
    price: activeUnitPrice,
  });

  const currentDisplayImage =
    (activeColorImage && activeColorImage.trim() !== '')
      ? activeColorImage
      : validProductImages[selectedImageIndex < validProductImages.length ? selectedImageIndex : 0] ||
        validProductImages[0] ||
        NEUTRAL_PRODUCT_PLACEHOLDER;

  // Validate that required variations are selected & in stock before placing order or adding to cart
  const validateVariationSelection = (): boolean => {
    if (!product) return false;

    for (const ax of axes) {
      if (!selectedAxes[ax.typeName]) {
        setVariationError(
          t(
            `অনুগ্রহ করে ${ax.typeName} সিলেক্ট করুন`,
            `Please select ${ax.typeName}`
          )
        );
        return false;
      }
    }

    if (!product.isPreOrder) {
      if (
        normalizedVariants.length > 0 &&
        allRequiredAxesSelected &&
        (!matchedVariant || effectiveMaxStock <= 0)
      ) {
        const msg = 'স্টকে নেই';
        setVariationError(msg);
        emitStorefrontToast(msg);
        return false;
      }

      if (effectiveMaxStock <= 0) {
        const msg = 'স্টকে নেই';
        setVariationError(msg);
        emitStorefrontToast(msg);
        return false;
      }

      if (quantity > effectiveMaxStock) {
        setQuantity(effectiveMaxStock);
        const msg = formatInsufficientStockMessage(effectiveMaxStock);
        setVariationError(msg);
        emitStorefrontToast(msg);
        return false;
      }
    }

    setVariationError(null);
    return true;
  };

  const handleAddToCartClick = () => {
    if (!validateVariationSelection()) return;
    const customProduct: Product = {
      ...product,
      price: activeUnitPrice,
      sku: activeSku || product.sku,
    };
    const chosenImg =
      currentDisplayImage !== NEUTRAL_PRODUCT_PLACEHOLDER
        ? currentDisplayImage
        : product.images?.[0] || '';
    onAddToCart(
      customProduct,
      quantity,
      getSelectedVariantString(),
      chosenImg,
      buildVariantMeta()
    );
    setAddedFeedback(true);
    setTimeout(() => setAddedFeedback(false), 2500);
  };

  const handleBuyNowClick = () => {
    if (!validateVariationSelection()) return;
    const customProduct: Product = {
      ...product,
      price: activeUnitPrice,
      sku: activeSku || product.sku,
    };
    const chosenImg =
      currentDisplayImage !== NEUTRAL_PRODUCT_PLACEHOLDER
        ? currentDisplayImage
        : product.images?.[0] || '';
    onBuyNow(
      customProduct,
      quantity,
      getSelectedVariantString(),
      chosenImg,
      buildVariantMeta()
    );
  };

  const handleShareClick = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  // Check if current user has an order with status === 'Delivered' containing this product
  const hasPurchasedAndDelivered = Boolean(
    currentCustomer &&
    orders &&
    orders.some((order) => {
      if (order.orderStatus !== 'Delivered') return false;

      const emailMatch =
        currentCustomer.email &&
        order.customerEmail &&
        order.customerEmail.trim().toLowerCase() === currentCustomer.email.trim().toLowerCase();

      const cPhone = (currentCustomer.mobile || '').replace(/\D/g, '');
      const oPhone = (order.customerMobile || (order as any).customerPhone || '').replace(/\D/g, '');
      const dPhone = (order.deliveryMobile || '').replace(/\D/g, '');
      const phoneMatch =
        cPhone &&
        (oPhone === cPhone ||
          dPhone === cPhone ||
          (cPhone.length >= 10 && (oPhone.endsWith(cPhone.slice(-10)) || dPhone.endsWith(cPhone.slice(-10)))));

      const idMatch = order.customerId && currentCustomer.id && order.customerId === currentCustomer.id;

      if (!emailMatch && !phoneMatch && !idMatch) return false;

      return (order.items || []).some(
        (item) => item.productId === product.id || (item.productName && item.productName.toLowerCase() === product.name.toLowerCase())
      );
    })
  );

  const handleCustomerMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploadingReviewMedia(true);
    setReviewMediaUploadProgress(15);
    setReviewMediaUploadMsg(null);

    try {
      const activeCustomerName = (newReviewName.trim() || currentCustomer?.name || 'Customer').trim();
      const res = await uploadCustomerReviewPhoto(file, {
        productTitle: product?.name || 'Product',
        customerName: activeCustomerName,
        onProgress: (p) => setReviewMediaUploadProgress(p),
      });
      if (res && res.url) {
        setNewReviewPhotos((prev) => [...prev, res.url]);
        setPhotoInputUrl(res.url); // Automatically fill the photo URL input box with the Google Drive link!
        setReviewMediaUploadMsg(t('ছবি সফলভাবে গুগল ড্রাইভে আপলোড ও লিংক যুক্ত হয়েছে!', 'Photo successfully uploaded to Google Drive & link attached!'));
      }
    } catch (err: any) {
      console.warn('[Customer Media Upload Error]:', err);
      const reader = new FileReader();
      reader.onload = (event) => {
        const result = event.target?.result as string;
        if (result) {
          setNewReviewPhotos((prev) => [...prev, result]);
          setPhotoInputUrl(result);
          setReviewMediaUploadMsg(t('ফটো সংযুক্ত হয়েছে', 'Photo attached'));
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingReviewMedia(false);
      setReviewMediaUploadProgress(0);
      if (e.target) e.target.value = '';
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const reviewerName = (newReviewName.trim() || currentCustomer?.name || 'Valued Customer').trim();
    if (!reviewerName || !newReviewComment.trim()) return;

    const newReviewId = `rev-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();

    const newReviewRecord: Review = {
      id: newReviewId,
      productId: product.id,
      productName: product.name,
      customerName: reviewerName,
      userName: reviewerName,
      customerEmail: currentCustomer?.email || '',
      rating: newReviewRating,
      comment: newReviewComment.trim(),
      photos: newReviewPhotos.filter((p) => typeof p === 'string' && p.trim() !== ''),
      status: 'approved', // Live & permanently visible across all devices, guest users, and accounts
      verifiedPurchase: true,
      createdAt: nowIso,
    };

    // 1. Immediately store in local submitted list so this customer ALWAYS sees their review permanently
    const updatedMyReviews = [newReviewId, ...mySubmittedReviewIds];
    setMySubmittedReviewIds(updatedMyReviews);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('kenax_my_submitted_reviews', JSON.stringify(updatedMyReviews));
      } catch {}
    }

    // 2. Instantly update local reviews list (Optimistic UI)
    setDbReviewsList((prev) => [newReviewRecord, ...prev.filter((r) => r.id !== newReviewId)]);

    // 3. Instantly clear form inputs and show Thank You card!
    setNewReviewComment('');
    setNewReviewPhotos([]);
    setPhotoInputUrl('');
    setReviewSubmitted(true);
    setReviewMediaUploadMsg(null);
    if (typeof window !== 'undefined' && product?.id) {
      try {
        sessionStorage.setItem('kenax_reviewed_' + product.id, 'true');
      } catch {}
    }

    // 4. Save to Cloud Firestore & Google Drive permanently in background
    try {
      await saveReviewToDB(newReviewRecord);
    } catch (err) {
      console.warn('[Review Save DB Error]:', err);
    }
  };

  // Calculate dynamically ranked Similar Products (published only, matching subcategory, category, brand, and relevance)
  const autoSimilarProducts = useMemo(() => {
    return allProducts
      .filter((p) => p.id !== product.id && isProductPublished(p))
      .map((p) => {
        let score = 0;
        // Exact same subcategory + category gets top priority
        if (product.subcategory && p.subcategory === product.subcategory && p.category === product.category) {
          score += 50;
        } else if (p.category === product.category) {
          // Same category gets strong priority
          score += 25;
        }

        // Same brand gets additional relevance boost
        if (product.brand && p.brand && p.brand.toLowerCase() === product.brand.toLowerCase()) {
          score += 15;
        }

        // Price proximity (products within similar price range)
        if (product.price > 0 && p.price > 0) {
          const priceRatio = Math.min(product.price, p.price) / Math.max(product.price, p.price);
          score += priceRatio * 5;
        }

        // Rating boost
        score += (p.rating || 4.5);

        return { product: p, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((item) => item.product);
  }, [allProducts, product?.id, product?.category, product?.subcategory, product?.brand, product?.price]);

  // PART D: Resolve per-visitor Recently Viewed products in most-recent-first order (max 10, excluding current product)
  const recentlyViewedProducts = useMemo(() => {
    if (!recentProductIds.length || !product?.id) return [];
    const byId = new Map<string, Product>();
    for (const p of allProducts) {
      if (p?.id && isProductPublished(p)) {
        byId.set(p.id, p);
      }
    }
    const ordered: Product[] = [];
    for (const id of recentProductIds) {
      if (id === product.id) continue;
      const found = byId.get(id);
      if (found) ordered.push(found);
      if (ordered.length >= 10) break;
    }
    return ordered;
  }, [recentProductIds, allProducts, product?.id]);

  // Store Design Product Page blocks (visibility, ordering, Similar auto/hand-picked, owner-added content blocks)
  const productBlocks = useMemo(
    () => resolvePageBlocks('product', siteSettings).filter((b) => b.enabled !== false),
    [siteSettings]
  );
  const productGalleryBlock = useMemo(
    () => productBlocks.find((b) => b.type === 'product_gallery'),
    [productBlocks]
  );
  const productInfoConfigBlock = useMemo(
    () => productBlocks.find((b) => b.type === 'product_info'),
    [productBlocks]
  );
  const enableImageZoom = productGalleryBlock?.enableImageZoom !== false;
  const variantSelectorStyle = productInfoConfigBlock?.variantSelectorStyle || 'button';
  const stockDisplayMode = productInfoConfigBlock?.stockDisplayMode || 'exact';
  const lowStockThreshold =
    typeof productInfoConfigBlock?.lowStockThreshold === 'number' &&
    Number.isFinite(productInfoConfigBlock.lowStockThreshold)
      ? Math.max(0, Math.round(productInfoConfigBlock.lowStockThreshold))
      : typeof siteSettings?.lowStockThreshold === 'number'
      ? Math.max(0, Math.round(siteSettings.lowStockThreshold))
      : 5;
  const showLowStockUrgency = productInfoConfigBlock?.showLowStockUrgency !== false;
  const showDeliveryInfo = productInfoConfigBlock?.showDeliveryInfo !== false;
  const showShareButtons = productInfoConfigBlock?.showShareButtons !== false;

  const resolveSimilarItemsForBlock = useCallback(
    (block: StorePageBlock): Product[] => {
      const cfg = block.similarData;
      const maxCount = Math.max(1, Math.min(12, Number(cfg?.limit) || 8));
      if (cfg?.mode === 'hand_picked') {
        const pickedIds = Array.isArray(cfg.pickedProductIds) ? cfg.pickedProductIds : [];
        if (pickedIds.length === 0) return [];
        const byId = new Map<string, Product>();
        for (const p of allProducts) {
          if (p?.id && p.id !== product.id && isProductPublished(p)) {
            byId.set(p.id, p);
          }
        }
        const picked: Product[] = [];
        for (const pid of pickedIds) {
          const found = byId.get(pid);
          if (found) picked.push(found);
          if (picked.length >= maxCount) break;
        }
        return picked;
      }
      return autoSimilarProducts.slice(0, maxCount);
    },
    [allProducts, autoSimilarProducts, product?.id]
  );

  const handleMobileAccordionToggle = useCallback(
    (sectionId: MobileProductSectionId) => {
      hasInteractedMobileAccordionRef.current = true;
      const isClosingCurrent = mobileOpenSection === sectionId;
      if (!isClosingCurrent) {
        const sectionEl = mobileSectionRefs.current[sectionId];
        if (sectionEl) {
          pendingMobileAnchorRef.current = {
            sectionId,
            prevHeaderTop: sectionEl.getBoundingClientRect().top,
          };
        }
      } else {
        pendingMobileAnchorRef.current = null;
      }
      setMobileOpenSection(isClosingCurrent ? null : sectionId);
    },
    [mobileOpenSection]
  );

  useLayoutEffect(() => {
    const pending = pendingMobileAnchorRef.current;
    if (!pending || mobileOpenSection !== pending.sectionId) return;
    pendingMobileAnchorRef.current = null;

    const sectionEl = mobileSectionRefs.current[pending.sectionId];
    if (!sectionEl || typeof window === 'undefined') return;

    const { instantScrollY, smoothTargetScrollY } = computeMobileAccordionScrollAdjustment({
      actualScrollY: window.scrollY,
      prevHeaderTop: pending.prevHeaderTop,
      nextHeaderTop: sectionEl.getBoundingClientRect().top,
      viewportHeight: window.innerHeight,
      stickyTopOffset: measureStickyHeaderOffset(76),
    });

    if (Math.abs(instantScrollY - window.scrollY) >= 1) {
      window.scrollTo({ top: instantScrollY, behavior: 'instant' });
    }

    if (smoothTargetScrollY !== null) {
      let innerRaf = 0;
      const outerRaf = window.requestAnimationFrame(() => {
        innerRaf = window.requestAnimationFrame(() => {
          window.scrollTo({ top: smoothTargetScrollY, behavior: 'smooth' });
        });
      });
      return () => {
        window.cancelAnimationFrame(outerRaf);
        window.cancelAnimationFrame(innerRaf);
      };
    }
  }, [mobileOpenSection]);

  if (!product) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center p-8 text-center bg-[#FAF6F0]">
        <div className="w-8 h-8 border-4 border-[#0E6B5C] border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-[#5C5A57] text-sm font-medium">{t('পণ্য লোড হচ্ছে...', 'Loading product...')}</p>
      </div>
    );
  }

  const isPreOrder = Boolean(product.isPreOrder);
  const productStockStatus = getProductStockStatus(product);
  const isVariantUnavailable =
    !isPreOrder &&
    normalizedVariants.length > 0 &&
    allRequiredAxesSelected &&
    (!matchedVariant || effectiveMaxStock <= 0);
  const effectiveStockStatus = isPreOrder
    ? 'in_stock'
    : productStockStatus === 'upcoming'
    ? 'upcoming'
    : effectiveMaxStock > 0 && !isVariantUnavailable
    ? 'in_stock'
    : 'out_of_stock';
  const stockStatusInfo = getStockStatusInfo(effectiveStockStatus);
  const isOrderUnavailable = !isPreOrder && effectiveStockStatus !== 'in_stock';
  const effectiveZoomScale = enableImageZoom ? Math.max(isZooming ? 2.2 : 1, touchZoomScale) : 1;
  const isBn = language === 'bn';
  const hasValidDescription = !isGibberishOrEmptyText(product.description);
  const hasValidShortDescription = !isGibberishOrEmptyText(product.shortDescription);

  const renderDescriptionContent = () => (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      <div className="min-w-0">
        <h3 className="sf-serif text-base sm:text-lg font-bold text-[#1B1B1B] mb-2.5 sm:mb-3">
          {t('প্রোডাক্ট বিবরণ', 'Product Overview')}
        </h3>
        {hasValidDescription ? (
          <div className="break-words overflow-hidden [&_img]:max-w-full [&_img]:h-auto [&_table]:w-full [&_table]:block [&_table]:overflow-x-auto">
            <FormattedText
              content={product.description}
              className="text-sm text-[#5C5A57] leading-relaxed break-words"
            />
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] text-xs sm:text-sm text-[#5C5A57] flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#B45309] shrink-0" />
            <span className="font-semibold text-[#1B1B1B]">{t('বিবরণ বাকি', 'Description pending')}</span>
            <span>— {t('এই পণ্যের বিস্তারিত বিবরণ এখনো যোগ করা হয়নি।', 'Product details have not been added yet.')}</span>
          </div>
        )}
      </div>

      {/* Key Highlights */}
      {(() => {
        const rawHighlights =
          product.keyHighlights && Array.isArray(product.keyHighlights)
            ? product.keyHighlights.filter((h: any) => (typeof h === 'string' ? true : h.active !== false))
            : DEFAULT_PRODUCT_HIGHLIGHTS;
        const highlightsToRender = rawHighlights.filter((h: any) => {
          const txt = String(typeof h === 'string' ? h : h?.text || '').toLowerCase();
          if (
            safeInsideDhaka > 0 &&
            (txt.includes('free delivery') ||
              txt.includes('free shipping') ||
              txt.includes('ফ্রি ডেলিভারি'))
          ) {
            return false;
          }
          return txt.trim().length > 0;
        });

        if (highlightsToRender.length === 0) return null;

        return (
          <div className="p-4 sm:p-5 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD]">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#0E6B5C] mb-3 flex items-center gap-1.5">
              <CheckCircle className="w-4 h-4 text-[#0E6B5C] shrink-0" />
              <span>{t('মূল বৈশিষ্ট্য', 'Key Highlights')}</span>
            </h4>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs sm:text-sm text-[#5C5A57]">
              {highlightsToRender.map((item: any, idx: number) => {
                const text = typeof item === 'string' ? item : item.text;
                const icon = typeof item === 'object' ? item.icon || 'check-circle' : 'check-circle';
                const key = typeof item === 'object' && item.id ? item.id : `hl-${idx}`;

                return (
                  <li key={key} className="flex items-start gap-2 min-w-0">
                    <HighlightIcon
                      icon={icon}
                      iconColor="emerald"
                      className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-0.5"
                    />
                    <span className="break-words">{text}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })()}
    </div>
  );

  const specRows: Array<{ label: string; value: string }> = [
    ...(product.brand ? [{ label: t('ব্র্যান্ড', 'Brand'), value: String(product.brand) }] : []),
    ...(product.category ? [{ label: t('ক্যাটাগরি', 'Category'), value: String(product.category) }] : []),
    ...(product.subcategory
      ? [{ label: t('সাব-ক্যাটাগরি', 'Sub-category'), value: String(product.subcategory) }]
      : []),
    ...(product.sku ? [{ label: 'SKU', value: String(product.sku) }] : []),
    ...Object.entries(product.specifications || {}).map(([k, v]) => ({
      label: k,
      value: String(v ?? ''),
    })),
  ];

  const renderSpecsContent = (isMobileLayout: boolean) => (
    <div className="min-w-0">
      {!isMobileLayout && (
        <h3 className="sf-serif text-lg font-bold text-[#1B1B1B] mb-4">
          {t('স্পেসিফিকেশন', 'Specifications')}
        </h3>
      )}
      {isMobileLayout ? (
        specRows.length > 0 ? (
          <div className="border border-[#EDE7DD] rounded-xl overflow-hidden divide-y divide-[#EDE7DD]">
            {specRows.map((row, idx) => (
              <div
                key={`${row.label}-${idx}`}
                className={`px-3.5 py-2.5 flex flex-col gap-0.5 ${
                  idx % 2 === 0 ? 'bg-[#FAF6F0]' : 'bg-white'
                }`}
              >
                <span className="text-[11px] font-semibold text-[#5C5A57] break-words">
                  {row.label}
                </span>
                <span className="text-xs font-medium text-[#1B1B1B] break-words leading-relaxed">
                  {row.value}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-5 text-center bg-[#FAF6F0] rounded-xl border border-[#EDE7DD]">
            <p className="text-xs text-[#5C5A57]">
              {t(
                'এই পণ্যের জন্য স্ট্যান্ডার্ড স্পেসিফিকেশন প্রযোজ্য।',
                'Standard specifications apply for this item.'
              )}
            </p>
          </div>
        )
      ) : product.specifications && Object.keys(product.specifications).length > 0 ? (
        <div className="border border-[#EDE7DD] rounded-xl overflow-hidden">
          <table className="w-full text-xs sm:text-sm text-left">
            <tbody className="divide-y divide-[#EDE7DD]">
              <tr className="bg-[#FAF6F0]">
                <td className="py-3 px-4 font-semibold text-[#5C5A57] w-1/3">{t('ব্র্যান্ড', 'Brand')}</td>
                <td className="py-3 px-4 text-[#1B1B1B] font-medium">{product.brand}</td>
              </tr>
              <tr className="bg-white">
                <td className="py-3 px-4 font-semibold text-[#5C5A57]">{t('ক্যাটাগরি', 'Category')}</td>
                <td className="py-3 px-4 text-[#1B1B1B] font-medium">{product.category}</td>
              </tr>
              {product.subcategory && (
                <tr className="bg-[#FAF6F0]">
                  <td className="py-3 px-4 font-semibold text-[#5C5A57]">{t('সাব-ক্যাটাগরি', 'Sub-category')}</td>
                  <td className="py-3 px-4 text-[#1B1B1B] font-medium">{product.subcategory}</td>
                </tr>
              )}
              {Object.entries(product.specifications).map(([key, val], idx) => (
                <tr key={key} className={idx % 2 === 0 ? 'bg-[#FAF6F0]' : 'bg-white'}>
                  <td className="py-3 px-4 font-semibold text-[#5C5A57]">{key}</td>
                  <td className="py-3 px-4 text-[#1B1B1B] font-medium">{val}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-8 text-center bg-[#FAF6F0] rounded-xl border border-[#EDE7DD]">
          <p className="text-xs text-[#5C5A57]">
            {t(
              'এই পণ্যের জন্য স্ট্যান্ডার্ড স্পেসিফিকেশন প্রযোজ্য।',
              'Standard specifications apply for this item.'
            )}
          </p>
        </div>
      )}
    </div>
  );

  const renderReviewsContent = () => (
    <div className="space-y-6 sm:space-y-8 min-w-0">
      {/* Rating Overview Box */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6 p-4 sm:p-6 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] items-center">
        <div className="text-center md:border-r border-[#EDE7DD] md:pr-6">
          <span className="sf-serif text-4xl sm:text-5xl font-bold text-[#1B1B1B]">
            {reviewStats.count > 0 ? reviewStats.avgRating.toFixed(1) : '0.0'}
          </span>
          <div className="flex items-center justify-center text-[#E9A426] my-2">
            {[...Array(5)].map((_, i) => (
              <Star
                key={i}
                className={`w-4 h-4 ${
                  i < Math.round(reviewStats.avgRating) ? 'fill-[#E9A426] text-[#E9A426]' : 'text-[#EDE7DD]'
                }`}
              />
            ))}
          </div>
          <p className="text-xs font-semibold text-[#5C5A57]">
            {reviewStats.count > 0
              ? t(
                  `${reviewStats.count}টি রিভিউর ভিত্তিতে`,
                  `Based on ${reviewStats.count} ${reviewStats.count === 1 ? 'review' : 'reviews'}`
                )
              : t('এখনও কোনো রিভিউ নেই', 'No reviews yet')}
          </p>
        </div>

        <div className="md:col-span-2 space-y-2 text-xs">
          {reviewStats.breakdown.map((row) => (
            <div key={row.star} className="flex items-center gap-2.5 sm:gap-3">
              <span className="w-12 text-[#5C5A57] font-semibold shrink-0">
                {t(`${row.star} স্টার`, `${row.star} Star${row.star > 1 ? 's' : ''}`)}
              </span>
              <div className="flex-1 h-2 rounded-full bg-[#EDE7DD] overflow-hidden">
                <div
                  className="h-full bg-[#E9A426] rounded-full transition-all"
                  style={{ width: `${row.pct}%` }}
                />
              </div>
              <span className="w-9 text-right text-[#9A968F] font-semibold shrink-0">{row.pct}%</span>
            </div>
          ))}
        </div>
      </div>

      {/* Write a Review Section */}
      <div className="p-4 sm:p-6 rounded-xl bg-white border border-[#EDE7DD]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h4 className="sf-serif text-base font-bold text-[#1B1B1B]">{t('রিভিউ লিখুন', 'Write a Review')}</h4>
          {hasPurchasedAndDelivered && (
            <span className="text-xs font-semibold text-[#1E7A46] flex items-center gap-1">
              <CheckCircle className="w-3.5 h-3.5" /> {t('ভেরিফাইড ক্রেতা', 'Verified Buyer')}
            </span>
          )}
        </div>

        {reviewSubmitted ? (
          <div className="p-5 sm:p-6 rounded-xl bg-[#ECF5F3] border border-[#0E6B5C]/25 text-center space-y-3">
            <CheckCircle className="w-10 h-10 text-[#0E6B5C] mx-auto" />
            <h4 className="sf-serif text-base font-bold text-[#1B1B1B]">
              {t('ধন্যবাদ! আপনার রিভিউ জমা হয়েছে।', 'Thank you! Your review has been submitted.')}
            </h4>
            <p className="text-xs text-[#5C5A57] max-w-lg mx-auto leading-relaxed">
              {t(
                'আপনার মতামত সংরক্ষিত হয়েছে এবং যাচাইয়ের পর সবার জন্য প্রকাশিত হবে।',
                'Your review has been recorded and will appear once approved.'
              )}
            </p>
            <button
              type="button"
              onClick={() => {
                setReviewSubmitted(false);
                if (typeof window !== 'undefined' && product?.id) {
                  try {
                    sessionStorage.removeItem('kenax_reviewed_' + product.id);
                  } catch {}
                }
                setNewReviewComment('');
                setNewReviewPhotos([]);
                setPhotoInputUrl('');
                setNewReviewRating(5);
              }}
              className="px-4 py-2 bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('আরেকটি রিভিউ লিখুন', 'Write Another Review')}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleReviewSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#5C5A57] mb-1">
                {t('আপনার রেটিং', 'Your Rating')}
              </label>
              <div className="flex flex-wrap items-center gap-1">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setNewReviewRating(star)}
                    className="p-1 text-[#E9A426] hover:scale-110 transition-transform cursor-pointer"
                  >
                    <Star
                      className={`w-6 h-6 ${
                        star <= newReviewRating ? 'fill-[#E9A426] text-[#E9A426]' : 'text-[#EDE7DD]'
                      }`}
                    />
                  </button>
                ))}
                <span className="text-xs font-semibold text-[#5C5A57] ml-1.5">
                  {newReviewRating === 5
                    ? t('৫ - অসাধারণ', '5 - Excellent')
                    : newReviewRating === 4
                    ? t('৪ - খুব ভালো', '4 - Very Good')
                    : newReviewRating === 3
                    ? t('৩ - মোটামুটি', '3 - Average')
                    : t('২ - সাধারণ', '2 - Fair')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5C5A57] mb-1">
                  {t('আপনার নাম *', 'Your Name *')}
                </label>
                <input
                  type="text"
                  required
                  value={newReviewName || currentCustomer?.name || ''}
                  onChange={(e) => setNewReviewName(e.target.value)}
                  placeholder={currentCustomer?.name || t('আপনার নাম লিখুন', 'Enter your name')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-[#FAF6F0] text-sm text-[#1B1B1B] focus:outline-hidden focus:border-[#0E6B5C]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5C5A57] mb-1">
                {t('আপনার মতামত *', 'Your Review *')}
              </label>
              <textarea
                required
                rows={3}
                value={newReviewComment}
                onChange={(e) => setNewReviewComment(e.target.value)}
                placeholder={t(
                  'পণ্যটি সম্পর্কে আপনার অভিজ্ঞতা লিখুন...',
                  'Share your experience with this product...'
                )}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#EDE7DD] bg-[#FAF6F0] text-sm text-[#1B1B1B] focus:outline-hidden focus:border-[#0E6B5C]"
              />
            </div>

            {/* Photo & Video Upload Section */}
            <div>
              <label className="block text-xs font-semibold text-[#5C5A57] mb-1.5">
                {t('ছবি বা ভিডিও যোগ করুন (ঐচ্ছিক)', 'Add Photos or Videos (Optional)')}
              </label>

              {isUploadingReviewMedia && (
                <div className="p-2.5 mb-2 rounded-xl bg-[#ECF5F3] border border-[#0E6B5C]/25 text-xs font-semibold text-[#0E6B5C] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    {t('ছবি আপলোড হচ্ছে...', 'Uploading photo...')} ({reviewMediaUploadProgress}%)
                  </span>
                </div>
              )}
              {reviewMediaUploadMsg && (
                <div className="p-2 mb-2 rounded-xl bg-[#ECF5F3] border border-[#0E6B5C]/25 text-xs font-semibold text-[#1E7A46] flex items-center gap-1.5">
                  <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="break-words">{reviewMediaUploadMsg}</span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => customerFileInputRef.current?.click()}
                  disabled={isUploadingReviewMedia}
                  className="px-3.5 py-2 bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] font-semibold text-xs rounded-xl transition-colors cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
                >
                  <FolderUp className="w-3.5 h-3.5" />
                  <span>{t('ডিভাইস থেকে আপলোড', 'Upload from Device')}</span>
                </button>
                <input
                  ref={customerFileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleCustomerMediaUpload}
                  className="hidden"
                />

                <div className="flex-1 min-w-0 flex items-center gap-1.5">
                  <input
                    type="url"
                    value={photoInputUrl}
                    onChange={(e) => setPhotoInputUrl(e.target.value)}
                    placeholder={t('ছবির লিংক দিন...', 'Paste image link...')}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#EDE7DD] bg-[#FAF6F0] text-xs text-[#1B1B1B] focus:outline-hidden focus:border-[#0E6B5C] font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (photoInputUrl.trim()) {
                        const resolved = resolveGoogleDriveUrl(photoInputUrl.trim());
                        if (!newReviewPhotos.includes(resolved)) {
                          setNewReviewPhotos([...newReviewPhotos, resolved]);
                        }
                        setPhotoInputUrl('');
                      }
                    }}
                    className="px-3 py-2 bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] font-semibold text-xs rounded-xl transition-colors cursor-pointer shrink-0"
                  >
                    {t('+ যোগ', '+ Add')}
                  </button>
                </div>
              </div>

              {newReviewPhotos.filter((p) => typeof p === 'string' && p.trim() !== '').length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {newReviewPhotos
                    .filter((p) => typeof p === 'string' && p.trim() !== '')
                    .map((pUrl, idx) => {
                      const isVid =
                        pUrl.includes('.mp4') || pUrl.includes('.webm') || pUrl.includes('video');
                      return (
                        <div
                          key={idx}
                          className="relative w-16 h-16 rounded-xl border border-[#EDE7DD] overflow-hidden bg-[#FAF6F0]"
                        >
                          {isVid ? (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-[#1B1B1B] text-white">
                              <Film className="w-5 h-5" />
                              <span className="text-[9px] font-bold">Video</span>
                            </div>
                          ) : (
                            <img
                              src={getDriveDirectImageUrl(pUrl)}
                              alt="Review upload"
                              className="w-full h-full object-cover"
                              onError={(e) => handleImageErrorFallback(e, pUrl)}
                            />
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setNewReviewPhotos(newReviewPhotos.filter((_, i) => i !== idx))
                            }
                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#1B1B1B] text-white text-[10px] font-bold flex items-center justify-center cursor-pointer"
                            title="Remove photo"
                          >
                            ×
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            <button
              type="submit"
              className="w-full sm:w-auto justify-center px-5 py-2.5 bg-[#0E6B5C] hover:bg-[#0B564A] text-white rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t('রিভিউ জমা দিন', 'Submit Review')}</span>
            </button>
          </form>
        )}
      </div>

      {/* Reviews List */}
      <div className="space-y-4">
        <h4 className="sf-serif text-base font-bold text-[#1B1B1B]">
          {t('কাস্টমার রিভিউ', 'Customer Reviews')}
        </h4>
        {reviews.length === 0 ? (
          <p className="text-xs text-[#9A968F]">
            {t('এখনো কোনো রিভিউ নেই। প্রথম রিভিউ দিন!', 'No reviews yet. Be the first to review!')}
          </p>
        ) : (
          <div className="divide-y divide-[#EDE7DD]">
            {reviews.map((rev) => (
              <div key={rev.id} className="py-4 space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-full bg-[#ECF5F3] text-[#0E6B5C] flex items-center justify-center font-bold text-xs shrink-0">
                      {rev.userName.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-[#1B1B1B] break-words">
                        {rev.userName}
                      </span>
                      {rev.verifiedPurchase && (
                        <span className="ml-2 text-[11px] text-[#1E7A46] font-semibold whitespace-nowrap">
                          ✓ {t('ভেরিফাইড ক্রেতা', 'Verified')}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] text-[#9A968F] shrink-0">{rev.date}</span>
                </div>

                <div className="flex items-center text-[#E9A426]">
                  {[...Array(5)].map((_, i) => (
                    <Star
                      key={i}
                      className={`w-3.5 h-3.5 ${
                        i < rev.rating ? 'fill-[#E9A426] text-[#E9A426]' : 'text-[#EDE7DD]'
                      }`}
                    />
                  ))}
                </div>

                <p className="text-sm text-[#5C5A57] leading-relaxed break-words">{rev.comment}</p>

                {rev.photos && rev.photos.filter((p) => typeof p === 'string' && p.trim() !== '').length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    {rev.photos
                      .filter((p) => typeof p === 'string' && p.trim() !== '')
                      .map((pImg, pIdx) => {
                        const isVid =
                          pImg.includes('.mp4') || pImg.includes('.webm') || pImg.includes('video');
                        if (isVid) {
                          return (
                            <div
                              key={pIdx}
                              className="w-24 sm:w-28 h-20 rounded-xl border border-[#EDE7DD] overflow-hidden bg-[#1B1B1B]"
                            >
                              <video src={pImg} controls className="w-full h-full object-cover" />
                            </div>
                          );
                        }
                        return (
                          <a
                            key={pIdx}
                            href={pImg}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl border border-[#EDE7DD] overflow-hidden bg-[#FAF6F0] hover:opacity-90 transition-opacity block"
                            title="View full photo"
                          >
                            <img
                              src={getDriveDirectImageUrl(pImg)}
                              alt="Review attachment"
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                              loading="lazy"
                              onError={(e) => handleImageErrorFallback(e, pImg)}
                            />
                          </a>
                        );
                      })}
                  </div>
                )}

                {rev.sellerReply && (
                  <div className="mt-2.5 pl-3 border-l-2 border-[#0E6B5C] bg-[#ECF5F3]/60 rounded-r-xl px-3 py-2 space-y-0.5">
                    <div className="text-[11px] font-bold text-[#0E6B5C]">
                      {t('বিক্রেতার উত্তর', 'Seller Reply')}
                    </div>
                    <p className="text-xs text-[#1B1B1B] leading-relaxed whitespace-pre-wrap break-words">
                      {rev.sellerReply}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const renderShippingContent = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 text-sm text-[#5C5A57]">
      <div className="p-4 sm:p-5 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD]">
        <h4 className="sf-serif text-base font-bold text-[#1B1B1B] mb-3 flex items-center gap-2">
          <Truck className="w-4 h-4 text-[#0E6B5C] shrink-0" />
          <span>{t('ডেলিভারি সময় ও চার্জ', 'Delivery Timelines & Charges')}</span>
        </h4>
        <ul className="space-y-2 text-xs sm:text-sm break-words">
          <li>
            • <strong className="text-[#1B1B1B]">{t('ঢাকার ভেতরে:', 'Inside Dhaka:')}</strong>{' '}
            {unifiedDelivery.insideDhakaTime} (৳{safeInsideDhaka})
          </li>
          {safeSubDhaka !== null && (
            <li>
              • <strong className="text-[#1B1B1B]">{t('সাব-ঢাকা:', 'Sub-Dhaka:')}</strong>{' '}
              {unifiedDelivery.subDhakaTime} (৳{safeSubDhaka})
            </li>
          )}
          <li>
            • <strong className="text-[#1B1B1B]">{t('ঢাকার বাইরে:', 'Outside Dhaka:')}</strong>{' '}
            {unifiedDelivery.outsideDhakaTime} (৳{safeOutsideDhaka})
          </li>
          {unifiedDelivery.isFreeDeliveryEnabled && (
            <li>
              • <strong className="text-[#1B1B1B]">{t('ফ্রি ডেলিভারি:', 'Free Delivery:')}</strong>{' '}
              {t(
                `৳${unifiedDelivery.freeDeliveryThreshold.toLocaleString('en-BD')}+ অর্ডারে ফ্রি ডেলিভারি`,
                `Free on orders of ৳${unifiedDelivery.freeDeliveryThreshold.toLocaleString('en-BD')}+`
              )}
            </li>
          )}
          <li>
            • <strong className="text-[#1B1B1B]">{t('হেল্পলাইন:', 'Helpline:')}</strong> {storeContact.phone}
          </li>
        </ul>
      </div>

      <div className="p-4 sm:p-5 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD]">
        <h4 className="sf-serif text-base font-bold text-[#1B1B1B] mb-3 flex items-center gap-2">
          <RotateCcw className="w-4 h-4 text-[#0E6B5C] shrink-0" />
          <span>{t('রিটার্ন ও এক্সচেঞ্জ', 'Return & Exchange')}</span>
        </h4>
        <p className="text-xs sm:text-sm leading-relaxed break-words">
          {t(
            'ভুল, ত্রুটিপূর্ণ বা ক্ষতিগ্রস্ত পণ্য পেলে ৭ দিনের মধ্যে আমাদের সাথে যোগাযোগ করুন। আমরা সহজ রিপ্লেসমেন্ট বা রিফান্ডের ব্যবস্থা করব।',
            'If you receive a defective, damaged, or incorrect item, contact us within 7 days for an easy replacement or refund.'
          )}
        </p>
      </div>
    </div>
  );

  return (
    <div className="bg-[#FAF6F0] text-[#1B1B1B] min-h-screen overflow-x-clip pb-36 md:pb-24 animate-in fade-in duration-200">
      {/* 1. Breadcrumbs and Top Navigation Bar */}
      <div className="bg-white border-b border-[#EDE7DD]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-2 text-xs">
          <nav className="flex items-center gap-1.5 text-[#5C5A57] min-w-0 flex-1 overflow-hidden">
            <button
              onClick={() => onNavigate('home')}
              className="hover:text-[#0E6B5C] transition-colors font-medium cursor-pointer shrink-0"
            >
              {t('হোম', 'Home')}
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-[#9A968F] shrink-0" />
            <button
              onClick={() => {
                if (onSelectCategory) onSelectCategory('All');
                onNavigate('shop');
              }}
              className="hover:text-[#0E6B5C] transition-colors font-medium cursor-pointer shrink-0"
            >
              {t('সব পণ্য', 'Shop')}
            </button>
            {product.category && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-[#9A968F] shrink-0" />
                <button
                  onClick={() => {
                    if (onSelectCategory) onSelectCategory(product.category);
                    onNavigate('shop');
                  }}
                  className="hover:text-[#0E6B5C] transition-colors font-semibold text-[#1B1B1B] cursor-pointer shrink-0 truncate max-w-[110px] sm:max-w-none"
                >
                  {product.category}
                </button>
              </>
            )}
            {product.subcategory && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-[#9A968F] shrink-0" />
                <button
                  onClick={() => {
                    if (onSelectCategory) onSelectCategory(product.category, product.subcategory);
                    onNavigate('shop');
                  }}
                  className="hover:text-[#0E6B5C] transition-colors font-semibold text-[#0E6B5C] cursor-pointer shrink-0 truncate max-w-[110px] sm:max-w-none"
                >
                  {product.subcategory}
                </button>
              </>
            )}
            {product.subSubcategory && (
              <>
                <ChevronRight className="w-3.5 h-3.5 text-[#9A968F] shrink-0" />
                <span className="font-semibold text-[#0E6B5C] shrink-0 truncate max-w-[90px] sm:max-w-none">
                  {product.subSubcategory}
                </span>
              </>
            )}
          </nav>

          <button
            onClick={onBack ? onBack : () => onNavigate('shop')}
            className="px-3 py-1.5 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer text-xs shrink-0 ml-auto"
            title={
              previousItem?.type === 'product' && previousItem.productName
                ? t(`আগের প্রোডাক্টে ফিরে যান (${previousItem.productName})`, `Back to previous item (${previousItem.productName})`)
                : t('আগের পেজে ফিরে যান', 'Go Back')
            }
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span className="whitespace-nowrap">
              {previousItem?.type === 'product'
                ? t('আগের পণ্য', 'Previous')
                : t('ফিরে যান', 'Back')}
            </span>
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-3 sm:pt-4 md:pt-5">
        {(() => {
          const productInfoBlock = productBlocks.find((b) => b.type === 'product_info');
          const orderButtonCustomLabel = productInfoBlock?.buttonLabel?.trim();

          const renderGalleryColumn = (colSpanClass: string) => (
            <div key="product-gallery-col" className={`${colSpanClass} flex flex-col min-w-0`}>
              {/* PART A: Thumbnail Position ('left' vertical strip on desktop >= md, 'bottom' horizontal row default; mobile always full-width main image + horizontal row under it) */}
              <div
                className={
                  thumbnailPosition === 'left'
                    ? 'flex flex-col md:flex-row md:items-start gap-2.5 md:gap-3'
                    : 'flex flex-col'
                }
              >
                {/* Desktop Left Vertical Thumbnail Strip (only when thumbnailPosition === 'left') */}
                {thumbnailPosition === 'left' && (
                  <div
                    className="hidden md:flex flex-col items-center gap-1.5 shrink-0"
                    onMouseEnter={() => setIsPaused(true)}
                    onMouseLeave={() => setIsPaused(false)}
                  >
                    {leftThumbOverflow.canUp && (
                      <button
                        type="button"
                        data-testid="left-thumb-scroll-up"
                        onClick={() => scrollLeftThumbs('up')}
                        aria-label={t('উপরের ছবি দেখুন', 'Scroll thumbnails up')}
                        className="w-full h-6 rounded-lg bg-white/90 hover:bg-white border border-[#EDE7DD] text-[#0E6B5C] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <div
                      ref={leftThumbStripRef}
                      onScroll={updateThumbOverflowIndicators}
                      data-testid="product-thumbnails-left"
                      style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                      className="flex flex-col gap-2 max-h-[480px] overflow-y-auto scrollbar-none no-scrollbar"
                    >
                      {validProductImages.map((img, idx) => (
                        <button
                          key={`${img}-${idx}`}
                          type="button"
                          onClick={() => {
                            setTouchZoomScale(1);
                            handleSelectImageSlide(idx);
                          }}
                          className={`${
                            totalSlides > 6
                              ? 'w-[58px] h-[58px] lg:w-[62px] lg:h-[62px]'
                              : 'w-[70px] h-[70px] lg:w-[74px] lg:h-[74px]'
                          } rounded-xl border-2 overflow-hidden shrink-0 bg-white p-1 cursor-pointer transition-all ${
                            selectedImageIndex === idx
                              ? 'border-[#0E6B5C] ring-2 ring-[#0E6B5C]/20'
                              : 'border-[#EDE7DD] hover:border-[#0E6B5C]/50'
                          }`}
                        >
                          <img
                            src={getOptimizedImageUrl(img, 160)}
                            alt={`${product.name} Thumbnail ${idx + 1}`}
                            loading="lazy"
                            decoding="async"
                            onLoad={() => markImageLoaded(img, 160)}
                            onError={(e) => {
                              const target = e.currentTarget;
                              if (target.src !== NEUTRAL_PRODUCT_PLACEHOLDER) {
                                target.src = NEUTRAL_PRODUCT_PLACEHOLDER;
                              }
                            }}
                            className="w-full h-full object-contain"
                          />
                        </button>
                      ))}
                    </div>
                    {leftThumbOverflow.canDown && (
                      <button
                        type="button"
                        data-testid="left-thumb-scroll-down"
                        onClick={() => scrollLeftThumbs('down')}
                        aria-label={t('নিচের ছবি দেখুন', 'Scroll thumbnails down')}
                        className="w-full h-6 rounded-lg bg-white/90 hover:bg-white border border-[#EDE7DD] text-[#0E6B5C] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <ChevronDown className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Main Image Frame */}
                <div className="flex-1 min-w-0">
                  <div
                    onMouseEnter={() => setIsPaused(true)}
                    onMouseLeave={() => setIsPaused(false)}
                    className="relative aspect-square rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] overflow-hidden flex items-center justify-center group"
                  >
                    <div
                      className={`relative w-full h-full flex items-center justify-center overflow-hidden select-none touch-pan-y ${
                        enableImageZoom ? 'cursor-zoom-in' : ''
                      }`}
                      onMouseMove={enableImageZoom ? handleMouseMoveZoom : undefined}
                      onMouseEnter={enableImageZoom ? handleMouseMoveZoom : undefined}
                      onMouseLeave={enableImageZoom ? handleMouseLeaveZoom : undefined}
                      onTouchStart={enableImageZoom ? handleGalleryTouchStart : undefined}
                      onTouchMove={enableImageZoom ? handleGalleryTouchMove : undefined}
                      onTouchEnd={enableImageZoom ? handleGalleryTouchEnd : undefined}
                    >
                      <img
                        src={getOptimizedImageUrl(currentDisplayImage, 1800)}
                        alt={product.name}
                        loading="eager"
                        decoding="async"
                        onLoad={() => markImageLoaded(currentDisplayImage, 1800)}
                        onError={(e) => {
                          const target = e.currentTarget;
                          if (target.src !== NEUTRAL_PRODUCT_PLACEHOLDER) {
                            target.src = NEUTRAL_PRODUCT_PLACEHOLDER;
                          }
                        }}
                        style={{
                          transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                          transform: `scale(${effectiveZoomScale})`,
                          transition: effectiveZoomScale > 1 ? 'transform 0.08s ease-out' : 'transform 0.25s ease-out',
                        }}
                        className="w-full h-full object-contain p-2.5 sm:p-5 will-change-transform pointer-events-none"
                      />
                      {touchZoomScale > 1.05 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTouchZoomScale(1);
                            setIsPaused(false);
                          }}
                          className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-[#1B1B1B]/80 text-white text-[11px] font-semibold z-20 cursor-pointer"
                        >
                          {t('রিসেট জুম', 'Reset Zoom')}
                        </button>
                      )}
                    </div>

                    {totalSlides > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTouchZoomScale(1);
                            handlePrevSlide();
                          }}
                          className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 hover:bg-white text-[#1B1B1B] border border-[#EDE7DD] shadow-sm flex items-center justify-center transition-all sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer z-20"
                          aria-label="Previous Slide"
                        >
                          <ChevronLeft className="w-4 h-4 text-[#0E6B5C]" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTouchZoomScale(1);
                            handleNextSlide();
                          }}
                          className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/95 hover:bg-white text-[#1B1B1B] border border-[#EDE7DD] shadow-sm flex items-center justify-center transition-all sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer z-20"
                          aria-label="Next Slide"
                        >
                          <ChevronRight className="w-4 h-4 text-[#0E6B5C]" />
                        </button>
                      </>
                    )}

                    {activeColorImage && selectedColor && (
                      <div className="absolute top-3 left-3 px-3 py-1 rounded-lg bg-white/95 border border-[#EDE7DD] text-[#1B1B1B] text-xs font-semibold flex items-center gap-1.5 z-10">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-[#EDE7DD]"
                          style={{ backgroundColor: resolveVariantColorHex(selectedColor) }}
                        />
                        <span>{selectedColor}</span>
                      </div>
                    )}
                  </div>

                  {/* Horizontal Thumbnails Row (shown always on mobile; shown on desktop only when thumbnailPosition === 'bottom') */}
                  <div
                    className={`${
                      thumbnailPosition === 'left' ? 'flex md:hidden' : 'flex'
                    } items-center gap-1.5 mt-2.5 sm:mt-3`}
                    onMouseEnter={() => setIsPaused(true)}
                    onMouseLeave={() => setIsPaused(false)}
                  >
                    {bottomThumbOverflow.canPrev && (
                      <button
                        type="button"
                        data-testid="bottom-thumb-scroll-prev"
                        onClick={() => scrollBottomThumbs('prev')}
                        aria-label={t('আগের থাম্বনেইল দেখুন', 'Scroll thumbnails left')}
                        className="hidden sm:flex w-7 h-10 rounded-lg bg-white/90 hover:bg-white border border-[#EDE7DD] text-[#0E6B5C] items-center justify-center shrink-0 transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <div
                      ref={bottomThumbStripRef}
                      onScroll={updateThumbOverflowIndicators}
                      data-testid="product-thumbnails-bottom"
                      style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                      className="flex flex-1 min-w-0 items-center gap-2 sm:gap-2.5 overflow-x-auto scrollbar-none no-scrollbar pb-0.5"
                    >
                      {validProductImages.map((img, idx) => (
                        <button
                          key={`${img}-${idx}`}
                          type="button"
                          onClick={() => {
                            setTouchZoomScale(1);
                            handleSelectImageSlide(idx);
                          }}
                          className={`${
                            totalSlides > 5
                              ? 'w-12 h-12 sm:w-16 sm:h-16'
                              : 'w-14 h-14 sm:w-[72px] sm:h-[72px]'
                          } rounded-xl border-2 overflow-hidden shrink-0 bg-white p-1 cursor-pointer transition-all ${
                            selectedImageIndex === idx
                              ? 'border-[#0E6B5C] ring-2 ring-[#0E6B5C]/20'
                              : 'border-[#EDE7DD] hover:border-[#0E6B5C]/50'
                          }`}
                        >
                          <img
                            src={getOptimizedImageUrl(img, 160)}
                            alt={`${product.name} Thumbnail ${idx + 1}`}
                            loading="lazy"
                            decoding="async"
                            onLoad={() => markImageLoaded(img, 160)}
                            onError={(e) => {
                              const target = e.currentTarget;
                              if (target.src !== NEUTRAL_PRODUCT_PLACEHOLDER) {
                                target.src = NEUTRAL_PRODUCT_PLACEHOLDER;
                              }
                            }}
                            className="w-full h-full object-contain"
                          />
                        </button>
                      ))}
                    </div>
                    {bottomThumbOverflow.canNext && (
                      <button
                        type="button"
                        data-testid="bottom-thumb-scroll-next"
                        onClick={() => scrollBottomThumbs('next')}
                        aria-label={t('পরবর্তী থাম্বনেইল দেখুন', 'Scroll thumbnails right')}
                        className="hidden sm:flex w-7 h-10 rounded-lg bg-white/90 hover:bg-white border border-[#EDE7DD] text-[#0E6B5C] items-center justify-center shrink-0 transition-colors cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Dedicated Product Video Box Directly Under Product Image Gallery */}
              {hasVideo && product.videoUrl && (
                <div className="mt-4 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD] overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-white border-b border-[#EDE7DD] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Film className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                      <span className="text-xs sm:text-sm font-bold text-[#1B1B1B] truncate">
                        {t('পণ্যের ভিডিও', 'Product Video')}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-md bg-[#FAF6F0] border border-[#EDE7DD] text-[10px] font-semibold text-[#5C5A57] shrink-0">
                      {product.videoSourceType === 'upload' ||
                      product.videoUrl.startsWith('media://productVideoMedia/') ||
                      product.videoUrl.startsWith('data:video')
                        ? t('আপলোড করা ভিডিও', 'Uploaded Video')
                        : /youtu\.?be/i.test(product.videoUrl)
                        ? 'YouTube'
                        : t('ভিডিও লিংক', 'Video Link')}
                    </span>
                  </div>

                  {isInlineVideoPlaying ? (
                    <div className="relative aspect-video bg-black">
                      <ProductVideoPlayer
                        videoUrl={product.videoUrl}
                        title={product.name}
                        autoPlay={true}
                        unmutedOnMount={true}
                        useNativeControls={true}
                        loop={false}
                        className="w-full h-full object-contain bg-black"
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setIsInlineVideoPlaying(true)}
                      className="relative w-full aspect-video bg-[#1B1B1B] flex items-center justify-center group cursor-pointer overflow-hidden text-left"
                      aria-label={t('পণ্যের ভিডিও দেখুন', 'Play product video')}
                    >
                      {videoThumbnailUrl && videoThumbnailUrl !== validProductImages[0] ? (
                        <img
                          src={videoThumbnailUrl}
                          alt={`${product.name} Video Preview`}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : resolvedInlineVideoThumbSrc &&
                        !/youtu\.?be|facebook\.com|fb\.watch|tiktok\.com|drive\.google\.com/i.test(
                          resolvedInlineVideoThumbSrc
                        ) ? (
                        <video
                          src={`${resolvedInlineVideoThumbSrc}#t=0.5`}
                          preload="metadata"
                          muted
                          playsInline
                          className="w-full h-full object-contain bg-black pointer-events-none"
                        />
                      ) : (
                        <img
                          src={getOptimizedImageUrl(validProductImages[0], 720)}
                          alt={`${product.name} Video Cover`}
                          className="w-full h-full object-contain opacity-75 group-hover:scale-105 transition-transform duration-300"
                        />
                      )}
                      <div className="absolute inset-0 bg-black/35 group-hover:bg-black/45 transition-colors flex flex-col items-center justify-center gap-2">
                        <div className="w-14 h-14 rounded-full bg-[#0E6B5C] group-hover:bg-[#0B564A] text-white shadow-lg flex items-center justify-center transition-transform group-hover:scale-105">
                          <Play className="w-6 h-6 fill-white ml-0.5" />
                        </div>
                        <span className="px-3 py-1 rounded-lg bg-white/95 text-[#1B1B1B] text-xs font-bold shadow-xs">
                          {t('ভিডিও প্লে করুন', 'Play Video')}
                        </span>
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>
          );

          const renderInfoColumn = (colSpanClass: string) => (
            <div key="product-info-col" className={`${colSpanClass} flex flex-col lg:justify-between min-w-0`}>
              <div className="space-y-3 sm:space-y-5">
                {/* Standalone Serif Product Title */}
                <div className="min-w-0">
                  <h1 className="sf-serif text-xl sm:text-3xl font-bold text-[#1B1B1B] leading-snug sm:leading-tight break-words">
                    {product.name}
                  </h1>
                  {product.banglaName && product.banglaName.trim() !== product.name.trim() && (
                    <p className="text-xs sm:text-sm text-[#5C5A57] mt-0.5 sm:mt-1 break-words">{product.banglaName}</p>
                  )}
                </div>

                {/* Price Display */}
                <div className="py-2 border-y border-[#EDE7DD]">
                  <div className="flex flex-wrap items-baseline gap-2.5 sm:gap-3">
                    <span className="sf-serif text-2xl sm:text-4xl font-bold text-[#0E6B5C]">
                      {formatTaka(activeUnitPrice * quantity, isBn)}
                    </span>
                    {activeOriginalPrice > activeUnitPrice && (
                      <span className="text-sm sm:text-lg text-[#9A968F] line-through font-medium">
                        {formatTaka(activeOriginalPrice * quantity, isBn)}
                      </span>
                    )}
                    {computedDiscountPct > 0 && (
                      <span className="px-2.5 py-0.5 rounded-lg bg-[#E9A426] text-[#1B1B1B] text-xs font-bold">
                        -{computedDiscountPct}% {t('ছাড়', 'OFF')}
                      </span>
                    )}
                    {isPreOrder && (
                      <span
                        data-testid="storefront-page-preorder-badge"
                        className="px-2.5 py-0.5 rounded-lg bg-[#F2A007] text-[#1B1B1B] text-xs font-bold"
                      >
                        প্রি অর্ডার চলছে
                      </span>
                    )}
                    {quantity > 1 && (
                      <span className="text-xs text-[#5C5A57] font-medium">
                        ({formatTaka(activeUnitPrice, isBn)} × {isBn ? toBanglaDigits(quantity) : quantity})
                      </span>
                    )}
                  </div>
                  {matchedVariant && (
                    <p className="text-xs text-[#5C5A57] mt-1">
                      {t('নির্বাচিত ভ্যারিয়েন্ট:', 'Selected variant:')}{' '}
                      <span className="font-semibold text-[#1B1B1B]">{matchedVariant.name}</span>
                    </p>
                  )}
                  {(product.freeDelivery || (isPreOrder && product.preOrderDate)) && (
                    <div className="flex flex-wrap items-center gap-2 mt-2.5">
                      {product.freeDelivery && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F766E]/10 text-[#0F766E] border border-[#0F766E]/20 text-xs font-semibold">
                          <Truck className="w-3.5 h-3.5 shrink-0" />
                          <span>{t('ফ্রি ডেলিভারি', 'Free Delivery')}</span>
                        </span>
                      )}
                      {isPreOrder && product.preOrderDate && (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FEF3C7] text-[#92400E] border border-[#F2A007]/40 text-xs font-semibold">
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span>{product.preOrderDate}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Short Description (suppress gibberish text; never fabricate copy) */}
                {hasValidShortDescription && product.shortDescription && (
                  <div className="p-3.5 rounded-xl bg-[#FAF6F0] border border-[#EDE7DD]">
                    <FormattedText
                      content={product.shortDescription}
                      className="text-sm text-[#5C5A57] leading-relaxed"
                    />
                  </div>
                )}

                {/* Unified Variation Axes + Quantity Row */}
                {axes.map((ax) => {
                  const isColor = isColorAxis(ax);
                  const activeLang: 'bn' | 'en' = language === 'en' ? 'en' : 'bn';
                  const activeVal = selectedAxes[ax.typeName] || '';
                  const activeAxisValueObj = activeVal
                    ? ax.values.find(
                        (v) => formatVariantValueDisplay(v, ax.unit, ax.kind) === activeVal
                      )
                    : undefined;
                  const localizedAxisHeading = isColor
                    ? t('রং', 'Color')
                    : isSizeAxis(ax)
                    ? t('সাইজ', 'Size')
                    : ax.typeName;
                  const localizedActiveVal = activeVal
                    ? isColor
                      ? getLocalizedColorLabel(activeAxisValueObj || activeVal, activeLang)
                      : activeVal
                    : '';
                  return (
                    <div key={ax.typeId || ax.typeName}>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-[#5C5A57]">
                            {localizedAxisHeading}:
                          </span>
                          <span className="text-xs font-bold text-[#0E6B5C]">
                            {localizedActiveVal || t('সিলেক্ট করুন', 'Select')}
                          </span>
                        </div>
                      </div>

                      {variantSelectorStyle === 'dropdown' ? (
                        <select
                          data-testid={`variant-dropdown-${ax.typeName}`}
                          value={activeVal}
                          onChange={(e) => {
                            const chosenDisplay = e.target.value;
                            if (!chosenDisplay) return;
                            const foundVal = ax.values.find(
                              (v) => formatVariantValueDisplay(v, ax.unit, ax.kind) === chosenDisplay
                            );
                            handleSelectAxisOption(
                              ax.typeName,
                              chosenDisplay,
                              isColor,
                              foundVal?.imageUrl
                            );
                          }}
                          className="w-full sm:w-auto min-w-[200px] h-10 px-3 rounded-xl border border-[#0E6B5C]/40 bg-white text-xs sm:text-sm font-semibold text-[#1B1B1B] focus:outline-none focus:border-[#0E6B5C] cursor-pointer"
                        >
                          <option value="">{t('সিলেক্ট করুন', 'Select')}</option>
                          {ax.values.map((val) => {
                            const displayVal = formatVariantValueDisplay(val, ax.unit, ax.kind);
                            const visibleLabel = isColor
                              ? getLocalizedColorLabel(val, activeLang)
                              : displayVal;
                            const outOfStock = isVariantChoiceOutOfStock(
                              product,
                              ax.typeName,
                              displayVal,
                              selectedAxes,
                              variantTypes
                            );
                            return (
                              <option
                                key={displayVal}
                                value={displayVal}
                                disabled={outOfStock && activeVal !== displayVal}
                              >
                                {visibleLabel}
                                {outOfStock ? ` (${t('স্টকে নেই', 'Out')})` : ''}
                              </option>
                            );
                          })}
                        </select>
                      ) : isColor ? (
                        <div
                          className="flex flex-wrap items-start gap-3"
                          onMouseEnter={() => setIsPaused(true)}
                          onMouseLeave={() => setIsPaused(false)}
                        >
                          {ax.values.map((val) => {
                            const displayVal = formatVariantValueDisplay(val, ax.unit, ax.kind);
                            const visibleColorName = getLocalizedColorLabel(val, activeLang);
                            const isSelected = activeVal === displayVal;
                            const outOfStock = isVariantChoiceOutOfStock(
                              product,
                              ax.typeName,
                              displayVal,
                              selectedAxes,
                              variantTypes
                            );
                            const swatchHex = resolveVariantColorHex(val.label, val.colorHex);
                            const resolvedSwatchImg =
                              val.imageUrl?.trim() ||
                              galleryMapping.colorToImageMap.get(displayVal) ||
                              '';

                            return (
                              <button
                                key={displayVal}
                                type="button"
                                disabled={outOfStock && !isSelected}
                                onClick={() =>
                                  handleSelectAxisOption(
                                    ax.typeName,
                                    displayVal,
                                    true,
                                    resolvedSwatchImg || undefined
                                  )
                                }
                                className={`flex flex-col items-center gap-1.5 group focus:outline-hidden ${
                                  outOfStock && !isSelected ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
                                }`}
                                title={visibleColorName}
                              >
                                <span
                                  className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-all ${
                                    isSelected
                                      ? 'ring-2 ring-[#0E6B5C] ring-offset-2 ring-offset-[#FAF6F0] scale-105'
                                      : 'border border-[#EDE7DD] group-hover:border-[#0E6B5C]'
                                  }`}
                                  style={
                                    resolvedSwatchImg
                                      ? undefined
                                      : { backgroundColor: swatchHex }
                                  }
                                >
                                  {resolvedSwatchImg ? (
                                    <img
                                      src={resolvedSwatchImg}
                                      alt={visibleColorName}
                                      className="w-full h-full rounded-full object-cover"
                                    />
                                  ) : null}
                                  {isSelected && (
                                    <span className="w-4 h-4 rounded-full bg-[#0E6B5C] text-white flex items-center justify-center shadow-xs">
                                      <Check className="w-2.5 h-2.5 stroke-[3]" />
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={`text-[11px] max-w-[74px] truncate ${
                                    outOfStock && !isSelected
                                      ? 'line-through text-[#9A968F]'
                                      : isSelected
                                      ? 'font-bold text-[#0E6B5C]'
                                      : 'font-medium text-[#5C5A57]'
                                  }`}
                                >
                                  {visibleColorName}
                                </span>
                                {outOfStock && (
                                  <span className="text-[9px] font-bold text-[#B91C1C]">
                                    {t('স্টকে নেই', 'Out')}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          {ax.values.map((val) => {
                            const displayVal = formatVariantValueDisplay(val, ax.unit, ax.kind);
                            const isSelected = activeVal === displayVal;
                            const outOfStock = isVariantChoiceOutOfStock(
                              product,
                              ax.typeName,
                              displayVal,
                              selectedAxes,
                              variantTypes
                            );
                            return (
                              <button
                                key={displayVal}
                                type="button"
                                disabled={outOfStock && !isSelected}
                                onClick={() => handleSelectAxisOption(ax.typeName, displayVal, false)}
                                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors ${
                                  outOfStock && !isSelected
                                    ? 'bg-[#FAF6F0] border border-[#EDE7DD] text-[#9A968F] cursor-not-allowed opacity-70'
                                    : isSelected
                                    ? 'bg-[#0E6B5C] text-white border-[1.5px] border-[#0E6B5C] cursor-pointer'
                                    : 'bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] cursor-pointer'
                                }`}
                              >
                                <span className={outOfStock && !isSelected ? 'line-through' : ''}>
                                  {displayVal}
                                </span>
                                {outOfStock && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-[#B91C1C]">
                                    {t('স্টকে নেই', 'Out')}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Quantity Stepper (compact inline on mobile, stacked label on desktop) */}
                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                  <div className="flex sm:flex-col items-center sm:items-start gap-3 sm:gap-0 w-full sm:w-auto">
                    <div className="text-xs font-bold uppercase tracking-wider text-[#5C5A57] sm:mb-2 shrink-0">
                      {t('পরিমাণ', 'Quantity')}
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                      <div className="inline-flex items-center border border-[#EDE7DD] rounded-xl bg-[#FAF6F0] h-10 px-1">
                        <button
                          type="button"
                          onClick={() => setQuantity((prev) => Math.max(1, prev - 1))}
                          disabled={quantity <= 1}
                          className="w-8 h-8 flex items-center justify-center text-[#1B1B1B] hover:bg-white disabled:opacity-40 rounded-lg font-bold text-sm transition-colors cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          −
                        </button>
                        <span className="text-sm font-bold text-[#1B1B1B] px-3 select-none min-w-[32px] text-center">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPreOrder) {
                              setQuantity((prev) => prev + 1);
                              return;
                            }
                            if (effectiveMaxStock <= 0) {
                              setVariationError('স্টকে নেই');
                              emitStorefrontToast('স্টকে নেই');
                              return;
                            }
                            if (quantity >= effectiveMaxStock) {
                              const msg = formatInsufficientStockMessage(effectiveMaxStock);
                              setVariationError(msg);
                              emitStorefrontToast(msg);
                              return;
                            }
                            setVariationError(null);
                            setQuantity((prev) => Math.min(effectiveMaxStock, prev + 1));
                          }}
                          aria-disabled={!isPreOrder && (effectiveMaxStock <= 0 || quantity >= effectiveMaxStock)}
                          className={`w-8 h-8 flex items-center justify-center text-[#1B1B1B] hover:bg-white rounded-lg font-bold text-sm transition-colors ${
                            !isPreOrder && (effectiveMaxStock <= 0 || quantity >= effectiveMaxStock)
                              ? 'opacity-40 cursor-not-allowed'
                              : 'cursor-pointer'
                          }`}
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>
                      {(axes.length === 0 || allRequiredAxesSelected) &&
                        (isPreOrder || stockDisplayMode !== 'hide') && (
                          <span
                            data-testid="product-stock-badge"
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              isPreOrder
                                ? 'px-2.5 py-1 rounded-lg bg-[#F2A007] text-[#1B1B1B] font-bold'
                                : effectiveStockStatus === 'in_stock'
                                ? 'text-[#1E7A46]'
                                : effectiveStockStatus === 'upcoming'
                                ? 'text-[#B45309]'
                                : 'text-[#B91C1C]'
                            }`}
                          >
                            {isPreOrder ? (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            ) : effectiveStockStatus === 'in_stock' ? (
                              <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                            ) : effectiveStockStatus === 'upcoming' ? (
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {isPreOrder
                                ? 'প্রি অর্ডার চলছে'
                                : effectiveStockStatus === 'in_stock'
                                ? stockDisplayMode === 'in_stock_only' || isUnverifiedStock999
                                  ? t('ইন স্টক', 'In Stock')
                                  : t(
                                      `ইন স্টক: ${toBanglaDigits(effectiveMaxStock)}টি`,
                                      `In Stock: ${effectiveMaxStock}`
                                    )
                                : effectiveStockStatus === 'upcoming'
                                ? language === 'bn'
                                  ? stockStatusInfo.labelBn
                                  : stockStatusInfo.labelEn
                                : t('স্টকে নেই', 'Out of stock')}
                            </span>
                          </span>
                        )}
                    </div>
                    {showLowStockUrgency &&
                      !isPreOrder &&
                      !isUnverifiedStock999 &&
                      effectiveMaxStock > 0 &&
                      effectiveMaxStock <= lowStockThreshold &&
                      (axes.length === 0 || allRequiredAxesSelected) && (
                        <p
                          data-testid="product-low-stock-urgency"
                          className="text-xs font-bold text-[#B45309] mt-1.5"
                        >
                          {t(`মাত্র ${toBanglaDigits(effectiveMaxStock)}টি বাকি`, `Only ${effectiveMaxStock} left`)}
                        </p>
                      )}
                  </div>
                </div>

                {/* Inline variation error only if somehow unset */}
                {variationError && (
                  <div className="p-2.5 sm:p-3 rounded-xl bg-[#FDF5E4] border border-[#E9A426] text-[#1B1B1B] font-semibold text-xs flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#E9A426] shrink-0" />
                    <span>{variationError}</span>
                  </div>
                )}

                {/* Added to Cart Feedback */}
                {addedFeedback && (
                  <div className="p-2.5 sm:p-3 rounded-xl bg-[#ECF5F3] border border-[#0E6B5C]/30 text-[#0E6B5C] text-xs font-semibold flex items-center gap-2">
                    <CheckCircle className="w-4 h-4 shrink-0" />
                    <span>{t('পণ্যটি কার্টে যোগ করা হয়েছে।', 'Added to your cart.')}</span>
                  </div>
                )}

                {/* Primary CTA (ONE solid Deep Teal button) + Quiet Secondary Add to Cart — ref tracked for Part E sticky order bar */}
                <div ref={buyAreaRef} className="pt-1 sm:pt-2 space-y-2.5 sm:space-y-3">
                  {effectiveStockStatus === 'out_of_stock' ? (
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      <button
                        disabled
                        className="flex-1 py-3 sm:py-3.5 px-5 sm:px-6 rounded-xl bg-[#FAF6F0] text-[#9A968F] font-semibold text-sm flex items-center justify-center gap-2 border border-[#EDE7DD] cursor-not-allowed"
                      >
                        <AlertCircle className="w-4 h-4" />
                        <span>{t('স্টকে নেই', 'Out of Stock')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(product)}
                        className="h-11 w-11 sm:h-12 sm:w-12 shrink-0 rounded-xl border-[1.5px] border-[#0E6B5C] bg-white text-[#0E6B5C] hover:bg-[#ECF5F3] flex items-center justify-center transition-colors cursor-pointer"
                        aria-label="Wishlist"
                      >
                        <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-[#0E6B5C]' : ''}`} />
                      </button>
                    </div>
                  ) : effectiveStockStatus === 'upcoming' ? (
                    <div className="flex items-center gap-2.5 sm:gap-3">
                      <button
                        disabled
                        className="flex-1 py-3 sm:py-3.5 px-5 sm:px-6 rounded-xl bg-[#FAF6F0] text-[#5C5A57] font-semibold text-sm flex items-center justify-center gap-2 border border-[#EDE7DD] cursor-not-allowed"
                      >
                        <Clock className="w-4 h-4 text-[#0E6B5C]" />
                        <span>{t('শীঘ্রই আসছে', 'Coming Soon')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleWishlist(product)}
                        className="h-11 w-11 sm:h-12 sm:w-12 shrink-0 rounded-xl border-[1.5px] border-[#0E6B5C] bg-white text-[#0E6B5C] hover:bg-[#ECF5F3] flex items-center justify-center transition-colors cursor-pointer"
                        aria-label="Wishlist"
                      >
                        <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-[#0E6B5C]' : ''}`} />
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2 sm:space-y-2.5">
                      {/* Primary Solid Deep Teal CTA (+ desktop wishlist toggle) */}
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          data-testid="product-page-buy-now-btn"
                          onClick={handleBuyNowClick}
                          className="w-full sm:flex-1 py-3.5 px-5 sm:px-6 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <span>
                            {isPreOrder
                              ? 'প্রি অর্ডার করুন'
                              : orderButtonCustomLabel || t('অর্ডার করুন', 'Order Now')}{' '}
                            — {formatTaka(activeUnitPrice * quantity, isBn)}
                          </span>
                        </button>

                        {/* Desktop Wishlist toggle (stays beside Order Now on desktop) */}
                        <button
                          type="button"
                          onClick={() => onToggleWishlist(product)}
                          className="hidden sm:flex h-12 w-12 shrink-0 rounded-xl border-[1.5px] border-[#0E6B5C] bg-white text-[#0E6B5C] hover:bg-[#ECF5F3] items-center justify-center transition-colors cursor-pointer"
                          title={isWishlisted ? t('উইশলিস্ট থেকে মুছুন', 'Remove from Wishlist') : t('উইশলিস্টে রাখুন', 'Save to Wishlist')}
                        >
                          <Heart className={`w-5 h-5 ${isWishlisted ? 'fill-[#0E6B5C]' : ''}`} />
                        </button>
                      </div>

                      {/* Secondary row: full-width Add to Cart + Wishlist on mobile; quiet inline row on desktop */}
                      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 pt-0.5 sm:pt-1">
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={handleAddToCartClick}
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 rounded-xl bg-white border-[1.5px] border-[#0E6B5C] text-[#0E6B5C] hover:bg-[#ECF5F3] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                          >
                            <ShoppingCart className="w-4 h-4 shrink-0" />
                            <span>{t('কার্টে যোগ করুন', 'Add to Cart')}</span>
                          </button>

                          {/* Mobile Wishlist toggle cleanly paired with Add to Cart */}
                          <button
                            type="button"
                            onClick={() => onToggleWishlist(product)}
                            className="sm:hidden h-[42px] w-[42px] shrink-0 rounded-xl border-[1.5px] border-[#0E6B5C] bg-white text-[#0E6B5C] hover:bg-[#ECF5F3] flex items-center justify-center transition-colors cursor-pointer"
                            aria-label={isWishlisted ? t('উইশলিস্ট থেকে মুছুন', 'Remove from Wishlist') : t('উইশলিস্টে রাখুন', 'Save to Wishlist')}
                          >
                            <Heart className={`w-4 h-4 ${isWishlisted ? 'fill-[#0E6B5C]' : ''}`} />
                          </button>
                        </div>

                        <div className="grid grid-cols-3 sm:flex items-center gap-1.5 sm:gap-3 text-xs font-semibold text-[#0E6B5C] pt-0.5 sm:pt-0">
                          <a
                            href={`tel:${cleanCallPhone}`}
                            className="inline-flex items-center justify-center gap-1 py-1.5 sm:py-0 rounded-lg bg-[#FAF6F0] sm:bg-transparent hover:underline"
                          >
                            <Phone className="w-3.5 h-3.5 shrink-0" />
                            <span>{t('কল করুন', 'Call')}</span>
                          </a>
                          <a
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center gap-1 py-1.5 sm:py-0 rounded-lg bg-[#FAF6F0] sm:bg-transparent hover:underline"
                          >
                            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                            <span>WhatsApp</span>
                          </a>
                          {showShareButtons && (
                            <button
                              type="button"
                              onClick={handleShareClick}
                              data-testid="product-share-btn"
                              className="inline-flex items-center justify-center gap-1 py-1.5 sm:py-0 rounded-lg bg-[#FAF6F0] sm:bg-transparent hover:underline cursor-pointer"
                            >
                              <Share2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{copiedLink ? t('কপি হয়েছে', 'Copied') : t('শেয়ার', 'Share')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Tidy 3-Row Trust List (toggled via product_info.showDeliveryInfo) */}
                {showDeliveryInfo && (
                  <div
                    data-testid="product-delivery-info-block"
                    className="pt-3 sm:pt-4 border-t border-[#EDE7DD] space-y-2 sm:space-y-2.5 text-xs sm:text-sm text-[#5C5A57]"
                  >
                    <div className="flex items-start sm:items-center gap-2.5">
                      <Truck className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-0.5 sm:mt-0" />
                      <span className="leading-snug">
                        {t(
                          `ক্যাশ অন ডেলিভারি — ঢাকায় ৳${safeInsideDhaka}${safeSubDhaka !== null ? `, সাব-ঢাকা ৳${safeSubDhaka}` : ''}, ঢাকার বাইরে ৳${safeOutsideDhaka}${unifiedDelivery.isFreeDeliveryEnabled ? ` (৳${unifiedDelivery.freeDeliveryThreshold.toLocaleString('en-BD')}+ অর্ডারে ফ্রি)` : ''}`,
                          `Cash on Delivery — Inside Dhaka ৳${safeInsideDhaka}${safeSubDhaka !== null ? `, Sub-Dhaka ৳${safeSubDhaka}` : ''}, Outside Dhaka ৳${safeOutsideDhaka}${unifiedDelivery.isFreeDeliveryEnabled ? ` (Free over ৳${unifiedDelivery.freeDeliveryThreshold.toLocaleString('en-BD')})` : ''}`
                        )}
                      </span>
                    </div>
                    <div className="flex items-start sm:items-center gap-2.5">
                      <RotateCcw className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-0.5 sm:mt-0" />
                      <span className="leading-snug">
                        {t('৭ দিনের সহজ রিটার্ন ও এক্সচেঞ্জ সুবিধা', '7-day easy return & exchange policy')}
                      </span>
                    </div>
                    <div className="flex items-start sm:items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-[#0E6B5C] shrink-0 mt-0.5 sm:mt-0" />
                      <span className="leading-snug">
                        {t('ডেলিভারির আগে প্রতিটি পণ্যের মান যাচাই করা হয়', 'Every item is quality-checked before dispatch')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );

          const renderDetailsSection = () => (
            <div
              key="product-details-tabs"
              ref={detailsSectionRef}
              className="mt-5 sm:mt-8 md:mt-12 bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden"
            >
              {/* PART C — Mobile Accordion Pattern (fits 360px cleanly with zero squeezing or viewport jump) */}
              <div
                data-testid="product-mobile-accordions"
                className="md:hidden divide-y divide-[#EDE7DD] [overflow-anchor:none]"
              >
                {(
                  [
                    {
                      id: 'details' as const,
                      label: t('বিবরণ', 'Description'),
                      icon: Package,
                    },
                    {
                      id: 'specs' as const,
                      label: t('স্পেসিফিকেশন', 'Specifications'),
                      icon: Award,
                    },
                    {
                      id: 'reviews' as const,
                      label: `${t('রিভিউ', 'Reviews')} (${reviews.length})`,
                      icon: MessageSquare,
                    },
                    {
                      id: 'shipping' as const,
                      label: t('ডেলিভারি ও রিটার্ন', 'Delivery & Return'),
                      icon: Truck,
                    },
                  ]
                ).map((sec) => {
                  const IconComp = sec.icon;
                  const isOpen = mobileOpenSection === sec.id;
                  return (
                    <div
                      key={sec.id}
                      ref={(el) => {
                        mobileSectionRefs.current[sec.id] = el;
                      }}
                      data-mobile-accordion-section={sec.id}
                      className="scroll-mt-24"
                    >
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => handleMobileAccordionToggle(sec.id)}
                        className={`w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                          isOpen ? 'bg-[#FAF6F0]/80 text-[#0E6B5C]' : 'bg-white text-[#1B1B1B]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 text-sm font-bold min-w-0">
                          <IconComp className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                          <span className="truncate">{sec.label}</span>
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-[#5C5A57] shrink-0 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-[#0E6B5C]' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <MobileAccordionPanel
                          key={sec.id}
                          animateOnMount={hasInteractedMobileAccordionRef.current}
                        >
                          {sec.id === 'details' && renderDescriptionContent()}
                          {sec.id === 'specs' && renderSpecsContent(true)}
                          {sec.id === 'reviews' && renderReviewsContent()}
                          {sec.id === 'shipping' && renderShippingContent()}
                        </MobileAccordionPanel>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Tabs Navigation & Panes (md+ — unchanged) */}
              <div className="hidden md:block">
                <div className="flex items-center border-b border-[#EDE7DD] overflow-x-auto bg-[#FAF6F0]">
                  <button
                    type="button"
                    onClick={() => setActiveTab('details')}
                    className={`px-6 py-4 text-xs sm:text-sm font-bold transition-colors border-b-2 cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                      activeTab === 'details'
                        ? 'border-[#0E6B5C] text-[#0E6B5C] bg-white'
                        : 'border-transparent text-[#5C5A57] hover:text-[#1B1B1B]'
                    }`}
                  >
                    <Package className="w-4 h-4 text-[#0E6B5C]" />
                    <span>{t('বিবরণ', 'Description')}</span>
                  </button>

                  {hasSpecifications && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('specs')}
                      className={`px-6 py-4 text-xs sm:text-sm font-bold transition-colors border-b-2 cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                        activeTab === 'specs'
                          ? 'border-[#0E6B5C] text-[#0E6B5C] bg-white'
                          : 'border-transparent text-[#5C5A57] hover:text-[#1B1B1B]'
                      }`}
                    >
                      <Award className="w-4 h-4 text-[#0E6B5C]" />
                      <span>{t('স্পেসিফিকেশন', 'Specifications')}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setActiveTab('reviews')}
                    className={`px-6 py-4 text-xs sm:text-sm font-bold transition-colors border-b-2 cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                      activeTab === 'reviews'
                        ? 'border-[#0E6B5C] text-[#0E6B5C] bg-white'
                        : 'border-transparent text-[#5C5A57] hover:text-[#1B1B1B]'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4 text-[#0E6B5C]" />
                    <span>
                      {t('রিভিউ', 'Reviews')} ({reviews.length})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('shipping')}
                    className={`px-6 py-4 text-xs sm:text-sm font-bold transition-colors border-b-2 cursor-pointer whitespace-nowrap flex items-center gap-2 ${
                      activeTab === 'shipping'
                        ? 'border-[#0E6B5C] text-[#0E6B5C] bg-white'
                        : 'border-transparent text-[#5C5A57] hover:text-[#1B1B1B]'
                    }`}
                  >
                    <Truck className="w-4 h-4 text-[#0E6B5C]" />
                    <span>{t('ডেলিভারি ও রিটার্ন', 'Delivery & Return')}</span>
                  </button>
                </div>

                <div className="p-5 sm:p-8">
                  {activeTab === 'details' && renderDescriptionContent()}
                  {activeTab === 'specs' && renderSpecsContent(false)}
                  {activeTab === 'reviews' && renderReviewsContent()}
                  {activeTab === 'shipping' && renderShippingContent()}
                </div>
              </div>
            </div>
          );

          const renderSimilarBlock = (blk: StorePageBlock) => {
            const items = resolveSimilarItemsForBlock(blk);
            if (items.length === 0) return null;
            const titleText = blk.similarData?.title?.trim() || t('সম্পর্কিত পণ্যসমূহ', 'Similar Products');
            return (
              <section key={blk.id} data-testid="product-similar-section" className="mt-8 sm:mt-10 md:mt-14">
                <div className="flex items-center justify-between gap-3 mb-4 sm:mb-6">
                  <h2 className="sf-serif text-xl sm:text-3xl font-bold text-[#1B1B1B]">
                    {titleText}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      if (onSelectCategory) onSelectCategory(product.category);
                      onNavigate('shop');
                    }}
                    className="text-xs sm:text-sm font-semibold text-[#0E6B5C] hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span>{t('সব দেখুন', 'View All')}</span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                  {items.map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      onAddToCart={(prod) => onAddToCart(prod, 1)}
                      onBuyNow={(prod) => onBuyNow(prod, 1)}
                      onQuickView={(prod) => {
                        onSelectProduct(prod);
                        window.scrollTo({ top: 0, behavior: 'instant' });
                      }}
                      onToggleWishlist={onToggleWishlist}
                      isWishlisted={wishlist.some((w) => w.id === p.id)}
                      currentRole={currentRole}
                      isLoggedIn={isLoggedIn}
                      onOpenCustomerAuth={onOpenCustomerAuth}
                    />
                  ))}
                </div>
              </section>
            );
          };

          const renderRecentlyViewedBlock = (blk: StorePageBlock) => {
            const maxItems = Math.max(1, Math.min(10, Number(blk.maxItems) || 10));
            const items = recentlyViewedProducts.slice(0, maxItems);
            if (items.length === 0) return null;
            const headingText = blk.heading?.trim() || t('সম্প্রতি দেখা', 'Recently Viewed');
            return (
              <section
                key={blk.id}
                data-testid="product-recently-viewed-section"
                className="mt-8 sm:mt-10 md:mt-14"
              >
                <div className="flex items-center justify-between gap-3 mb-4 sm:mb-6">
                  <h2 className="sf-serif text-xl sm:text-3xl font-bold text-[#1B1B1B]">
                    {headingText}
                  </h2>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6">
                  {items.map((p) => (
                    <ProductCard
                      key={p.id}
                      product={p}
                      onAddToCart={(prod) => onAddToCart(prod, 1)}
                      onBuyNow={(prod) => onBuyNow(prod, 1)}
                      onQuickView={(prod) => {
                        onSelectProduct(prod);
                        window.scrollTo({ top: 0, behavior: 'instant' });
                      }}
                      onToggleWishlist={onToggleWishlist}
                      isWishlisted={wishlist.some((w) => w.id === p.id)}
                      currentRole={currentRole}
                      isLoggedIn={isLoggedIn}
                      onOpenCustomerAuth={onOpenCustomerAuth}
                    />
                  ))}
                </div>
              </section>
            );
          };

          const renderedNodes: React.ReactNode[] = [];
          let detailsRendered = false;
          const hasProductInfo = productBlocks.some((b) => b.type === 'product_info');

          for (let i = 0; i < productBlocks.length; i++) {
            const blk = productBlocks[i];

            if (blk.type === 'product_gallery' || blk.type === 'product_info') {
              const nextBlk = productBlocks[i + 1];
              const isPaired =
                nextBlk &&
                ((blk.type === 'product_gallery' && nextBlk.type === 'product_info') ||
                  (blk.type === 'product_info' && nextBlk.type === 'product_gallery'));

              if (isPaired) {
                renderedNodes.push(
                  <div key={`${blk.id}-${nextBlk.id}`} data-testid="product-top-showcase">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 lg:gap-10">
                      {blk.type === 'product_gallery'
                        ? renderGalleryColumn('lg:col-span-6')
                        : renderInfoColumn('lg:col-span-6')}
                      {nextBlk.type === 'product_gallery'
                        ? renderGalleryColumn('lg:col-span-6')
                        : renderInfoColumn('lg:col-span-6')}
                    </div>
                  </div>
                );
                if (!detailsRendered) {
                  renderedNodes.push(renderDetailsSection());
                  detailsRendered = true;
                }
                i++;
                continue;
              }

              renderedNodes.push(
                <div key={blk.id} data-testid="product-top-showcase" className={i > 0 ? 'mt-8' : ''}>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 lg:gap-10">
                    {blk.type === 'product_gallery'
                      ? renderGalleryColumn('lg:col-span-12')
                      : renderInfoColumn('lg:col-span-12')}
                  </div>
                </div>
              );
              if (!detailsRendered && (blk.type === 'product_info' || !hasProductInfo)) {
                renderedNodes.push(renderDetailsSection());
                detailsRendered = true;
              }
              continue;
            }

            if (blk.type === 'product_recently_viewed') {
              renderedNodes.push(renderRecentlyViewedBlock(blk));
              continue;
            }

            if (blk.type === 'product_similar') {
              renderedNodes.push(renderSimilarBlock(blk));
              continue;
            }

            // Owner-added content blocks (Promo Banner, Promo Grid, Product Slider, Text Announcement, etc.)
            if (siteSettings) {
              renderedNodes.push(
                <div key={blk.id} className="mt-8 sm:mt-10">
                  <StorefrontContentBlock
                    block={blk}
                    siteSettings={siteSettings}
                    products={allProducts}
                    categories={categories}
                    orders={orders}
                    coupons={coupons}
                    wishlist={wishlist}
                    currentRole={currentRole}
                    isLoggedIn={isLoggedIn}
                    onSelectCategory={(cat) => {
                      if (onSelectCategory) onSelectCategory(cat);
                      onNavigate('shop');
                    }}
                    onNavigate={(view) => onNavigate(view)}
                    onOpenProductDetail={(prod) => {
                      onSelectProduct(prod);
                      window.scrollTo({ top: 0, behavior: 'instant' });
                    }}
                    onAddToCart={(prod, qty) => onAddToCart(prod, qty || 1)}
                    onBuyNow={(prod, qty) => onBuyNow(prod, qty || 1)}
                    onToggleWishlist={onToggleWishlist}
                    onOpenCustomerAuth={onOpenCustomerAuth}
                    onCopyCoupon={onCopyCoupon}
                  />
                </div>
              );
            }
          }

          return renderedNodes;
        })()}
      </div>

      {/* PART E — Scroll-Triggered Sticky Order Bar (Mobile bottom above bottom nav + Desktop bottom bar; never overlaps chat or footer) */}
      {showStickyOrderBar && (
        <div
          data-testid="product-sticky-order-bar"
          className="fixed left-0 right-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] md:bottom-0 z-40 bg-white/[0.98] border-t border-[#EDE7DD] shadow-[0_-6px_24px_rgba(27,27,27,0.08)]"
        >
          <div className="max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 py-2.5 md:py-3 flex items-center justify-between gap-3 sm:gap-6">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={getOptimizedImageUrl(currentDisplayImage, 120)}
                alt={product.name}
                className="hidden sm:block w-11 h-11 rounded-lg object-contain bg-[#FAF6F0] border border-[#EDE7DD] p-0.5 shrink-0"
              />
              <div className="min-w-0">
                <p className="hidden md:block text-xs font-semibold text-[#5C5A57] truncate max-w-[340px]">
                  {product.name}
                  {matchedVariant?.name ? ` • ${matchedVariant.name}` : ''}
                </p>
                <div className="flex items-baseline gap-2">
                  <span className="sf-serif text-lg sm:text-xl md:text-2xl font-bold text-[#0E6B5C] leading-none whitespace-nowrap">
                    ৳ {(activeUnitPrice * quantity).toLocaleString('en-BD')}
                  </span>
                  {activeOriginalPrice > activeUnitPrice && (
                    <span className="hidden sm:inline text-xs text-[#9A968F] line-through font-medium">
                      ৳ {(activeOriginalPrice * quantity).toLocaleString('en-BD')}
                    </span>
                  )}
                  {quantity > 1 && (
                    <span className="text-[11px] font-semibold text-[#5C5A57] whitespace-nowrap">
                      × {quantity}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {isOrderUnavailable ? (
              <div className="flex-1 sm:flex-initial sm:min-w-[200px] py-2.5 px-4 rounded-xl bg-[#FAF6F0] text-[#9A968F] font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 border border-[#EDE7DD] cursor-not-allowed">
                {effectiveStockStatus === 'upcoming' ? (
                  <>
                    <Clock className="w-4 h-4 text-[#0E6B5C] shrink-0" />
                    <span>{t('শীঘ্রই আসছে', 'Coming Soon')}</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{t('স্টকে নেই', 'Out of Stock')}</span>
                  </>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleBuyNowClick}
                className="flex-1 sm:flex-initial sm:min-w-[220px] py-2.5 sm:py-3 px-5 rounded-xl bg-[#0E6B5C] hover:bg-[#0B564A] text-white font-bold text-sm text-center cursor-pointer transition-colors shadow-xs active:scale-[0.99]"
              >
                {isPreOrder ? 'প্রি অর্ডার করুন' : t('অর্ডার করুন', 'Order Now')}
              </button>
            )}
          </div>
        </div>
      )}

      {/* PART F — Clean Round Back-to-Top Button (brand colour, icon only, stacked cleanly above chat button & sticky order bar) */}
      {showBackToTop && (
        <button
          type="button"
          data-testid="product-back-to-top-btn"
          aria-label={t('উপরে যান', 'Back to top')}
          title={t('উপরে যান', 'Back to top')}
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className={`fixed right-3.5 sm:right-6 md:right-6 z-40 w-11 h-11 rounded-full bg-[#0E6B5C] hover:bg-[#0B564A] text-white shadow-lg border border-white/25 flex items-center justify-center cursor-pointer transition-all active:scale-95 ${
            showStickyOrderBar
              ? 'bottom-[216px] sm:bottom-[228px] md:bottom-[156px]'
              : 'bottom-[148px] sm:bottom-[160px] md:bottom-[92px]'
          }`}
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}
    </div>
  );
};

export default ProductPageView;
