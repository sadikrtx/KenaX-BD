import type { Product, ProductVariant, ProductVariantAxis, VariantLibraryType } from '../types/index';
import { NEUTRAL_PRODUCT_PLACEHOLDER } from './imageOptimizer';
import {
  formatVariantValueDisplay,
  isColorAxis,
  isVariantChoiceOutOfStock,
  resolveProductVariantSchema,
} from './variantSystem';

export interface GalleryColorMappingResult {
  axes: ProductVariantAxis[];
  variants: ProductVariant[];
  colorAxis: ProductVariantAxis | undefined;
  galleryImages: string[];
  colorToImageMap: Map<string, string>;
  imageToColorMap: Map<string, string>;
}

export interface InitialProductGalleryState {
  selections: Record<string, string>;
  selectedImageIndex: number;
  activeColorImage: string | null;
  mapping: GalleryColorMappingResult;
}

export interface SlideChangeGalleryState {
  nextIndex: number;
  nextSlideUrl: string;
  nextSelectedAxes: Record<string, string>;
  nextActiveColorImage: string | null;
  didChangeColor: boolean;
}

export function normalizeGalleryImageUrl(url?: string | null): string {
  return typeof url === 'string' ? url.trim() : '';
}

function doesVariantBelongToColor(
  variant: ProductVariant,
  colorAxisName: string,
  colorDisplayVal: string,
  rawColorLabel: string
): boolean {
  const targets = new Set(
    [colorDisplayVal, rawColorLabel]
      .map((s) => String(s || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (targets.size === 0) return false;

  if (variant.color && targets.has(variant.color.trim().toLowerCase())) {
    return true;
  }

  const attrs = variant.attributes || {};
  if (attrs[colorAxisName] && targets.has(String(attrs[colorAxisName]).trim().toLowerCase())) {
    return true;
  }

  for (const [k, v] of Object.entries(attrs)) {
    if (isColorAxis(k) && targets.has(String(v || '').trim().toLowerCase())) {
      return true;
    }
  }

  return false;
}

/**
 * Builds the deduplicated gallery image list and bi-directional colour <-> image mappings
 * for a Product, preserving stored order and appending any colour-specific images not yet
 * present in `product.images`.
 */
export function buildGalleryAndColorMap(
  product: Product | null | undefined,
  variantTypes?: VariantLibraryType[]
): GalleryColorMappingResult {
  if (!product) {
    return {
      axes: [],
      variants: [],
      colorAxis: undefined,
      galleryImages: [NEUTRAL_PRODUCT_PLACEHOLDER],
      colorToImageMap: new Map(),
      imageToColorMap: new Map(),
    };
  }

  const { axes, variants } = resolveProductVariantSchema(product, variantTypes);
  const colorAxis = axes.find((ax) => isColorAxis(ax));

  const colorToImageMap = new Map<string, string>();
  const imageToColorsSetMap = new Map<string, Set<string>>();

  const registerColorImage = (colorDisplayVal: string, rawUrl?: string | null, setAsPrimaryIfEmpty = true) => {
    const cleanUrl = normalizeGalleryImageUrl(rawUrl);
    if (!cleanUrl || !colorDisplayVal) return;

    if (setAsPrimaryIfEmpty && !colorToImageMap.has(colorDisplayVal)) {
      colorToImageMap.set(colorDisplayVal, cleanUrl);
    }

    let colorSet = imageToColorsSetMap.get(cleanUrl);
    if (!colorSet) {
      colorSet = new Set<string>();
      imageToColorsSetMap.set(cleanUrl, colorSet);
    }
    colorSet.add(colorDisplayVal);
  };

  if (colorAxis) {
    for (const val of colorAxis.values) {
      const displayVal = formatVariantValueDisplay(val, colorAxis.unit, colorAxis.kind);
      if (!displayVal) continue;
      const rawLabelLower = String(val.label || '').trim().toLowerCase();
      const displayLower = displayVal.trim().toLowerCase();

      // 1. Direct axis value imageUrl
      registerColorImage(displayVal, val.imageUrl);

      // 2. Legacy product.colors match (supports canonical, Bangla, and English names)
      if (Array.isArray(product.colors)) {
        const valTokens = new Set(
          [displayVal, val.label, val.labelBn, val.labelEn]
            .map((s) => String(s || '').trim().toLowerCase())
            .filter(Boolean)
        );
        for (const c of product.colors) {
          const cTokens = [c?.name, c?.colorName, c?.nameBn, c?.nameEn]
            .map((s) => String(s || '').trim().toLowerCase())
            .filter(Boolean);
          if (cTokens.some((tok) => valTokens.has(tok))) {
            registerColorImage(displayVal, c.imageUrl);
          }
        }
      }

      // 3. Legacy product.colorVariants match
      if (Array.isArray(product.colorVariants)) {
        for (const cv of product.colorVariants as any[]) {
          if (!cv) continue;
          const cvName = String(cv.colorName || cv.name || '').trim().toLowerCase();
          if (cvName && (cvName === displayLower || cvName === rawLabelLower)) {
            registerColorImage(displayVal, cv.imageUrl || cv.image || (Array.isArray(cv.images) ? cv.images[0] : ''));
          }
        }
      }

      // 4. Variant rows matching this colour
      for (const v of variants) {
        if (v.image && doesVariantBelongToColor(v, colorAxis.typeName, displayVal, val.label)) {
          registerColorImage(displayVal, v.image);
        }
      }
    }
  }

  // Only map an image to a colour when it belongs uniquely to one colour variant
  const imageToColorMap = new Map<string, string>();
  for (const [imgUrl, colorsSet] of imageToColorsSetMap.entries()) {
    if (colorsSet.size === 1) {
      const soleColor = Array.from(colorsSet)[0];
      if (soleColor) {
        imageToColorMap.set(imgUrl, soleColor);
      }
    }
  }

  // Deduplicate product.images while preserving exact stored order
  const galleryImages: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (rawUrl?: string | null) => {
    const clean = normalizeGalleryImageUrl(rawUrl);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    galleryImages.push(clean);
  };

  if (Array.isArray(product.images)) {
    for (const img of product.images) {
      pushUnique(img);
    }
  }

  // Append any colour-mapped images not already included in product.images
  for (const colorImgUrl of colorToImageMap.values()) {
    pushUnique(colorImgUrl);
  }

  if (galleryImages.length === 0) {
    galleryImages.push(NEUTRAL_PRODUCT_PLACEHOLDER);
  }

  return {
    axes,
    variants,
    colorAxis,
    galleryImages,
    colorToImageMap,
    imageToColorMap,
  };
}

/**
 * Resolves initial variant axis selections + initial gallery slide index so that on initial page
 * load, the displayed main image and the default selected colour ALWAYS agree.
 */
export function resolveInitialProductGalleryState(
  product: Product | null | undefined,
  variantTypes?: VariantLibraryType[]
): InitialProductGalleryState {
  const mapping = buildGalleryAndColorMap(product, variantTypes);
  if (!product) {
    return {
      selections: {},
      selectedImageIndex: 0,
      activeColorImage: null,
      mapping,
    };
  }

  const selections: Record<string, string> = {};
  for (const ax of mapping.axes) {
    const firstInStock = ax.values.find(
      (val) =>
        !isVariantChoiceOutOfStock(
          product,
          ax.typeName,
          formatVariantValueDisplay(val, ax.unit, ax.kind),
          selections,
          variantTypes
        )
    );
    const picked = firstInStock || ax.values[0];
    if (picked) {
      selections[ax.typeName] = formatVariantValueDisplay(picked, ax.unit, ax.kind);
    }
  }

  const { colorAxis, galleryImages, colorToImageMap, imageToColorMap } = mapping;
  if (!colorAxis) {
    return {
      selections,
      selectedImageIndex: 0,
      activeColorImage: null,
      mapping,
    };
  }

  const pickedColor = selections[colorAxis.typeName] || '';
  const pickedColorImg = pickedColor ? colorToImageMap.get(pickedColor) : undefined;

  if (pickedColorImg) {
    const idx = galleryImages.findIndex((img) => img === pickedColorImg);
    return {
      selections,
      selectedImageIndex: idx >= 0 ? idx : 0,
      activeColorImage: pickedColorImg,
      mapping,
    };
  }

  // Selected default colour has no image of its own; check if slide 0 belongs to another colour
  const slide0Color = imageToColorMap.get(galleryImages[0]);
  if (slide0Color) {
    const slide0OutOfStock = isVariantChoiceOutOfStock(
      product,
      colorAxis.typeName,
      slide0Color,
      selections,
      variantTypes
    );
    if (!slide0OutOfStock) {
      selections[colorAxis.typeName] = slide0Color;
      return {
        selections,
        selectedImageIndex: 0,
        activeColorImage: galleryImages[0],
        mapping,
      };
    }

    // Slide 0 belongs to an out-of-stock colour while pickedColor has no mapped image;
    // prefer an unmapped slide if available so we don't show the wrong colour's photo
    const unmappedIdx = galleryImages.findIndex((img) => !imageToColorMap.has(img));
    if (unmappedIdx >= 0) {
      return {
        selections,
        selectedImageIndex: unmappedIdx,
        activeColorImage: null,
        mapping,
      };
    }
  }

  return {
    selections,
    selectedImageIndex: 0,
    activeColorImage: null,
    mapping,
  };
}

/**
 * Resolves the state update when changing slides (via auto-slide, thumbnail click, or prev/next).
 * If the target image maps to a colour variant, updates the selected colour simultaneously;
 * if it is an unmapped/extra angle shot, preserves the current colour selection.
 */
export function resolveSlideChangeGalleryState(params: {
  targetIndex: number;
  galleryImages: string[];
  imageToColorMap: Map<string, string>;
  colorAxis?: ProductVariantAxis;
  currentSelections: Record<string, string>;
}): SlideChangeGalleryState {
  const { targetIndex, galleryImages, imageToColorMap, colorAxis, currentSelections } = params;
  const total = galleryImages.length;
  if (total === 0) {
    return {
      nextIndex: 0,
      nextSlideUrl: NEUTRAL_PRODUCT_PLACEHOLDER,
      nextSelectedAxes: currentSelections,
      nextActiveColorImage: null,
      didChangeColor: false,
    };
  }

  const nextIndex = ((targetIndex % total) + total) % total;
  const nextSlideUrl = galleryImages[nextIndex] || galleryImages[0];
  const mappedColor = colorAxis ? imageToColorMap.get(normalizeGalleryImageUrl(nextSlideUrl)) : undefined;

  if (colorAxis && mappedColor) {
    const currentColor = currentSelections[colorAxis.typeName] || '';
    const nextSelectedAxes =
      currentColor === mappedColor
        ? currentSelections
        : { ...currentSelections, [colorAxis.typeName]: mappedColor };
    return {
      nextIndex,
      nextSlideUrl,
      nextSelectedAxes,
      nextActiveColorImage: nextSlideUrl,
      didChangeColor: currentColor !== mappedColor,
    };
  }

  return {
    nextIndex,
    nextSlideUrl,
    nextSelectedAxes: currentSelections,
    nextActiveColorImage: null,
    didChangeColor: false,
  };
}

/**
 * Resolves the target slide index and active color image when a user clicks a colour swatch.
 */
export function resolveColorSwatchGalleryTarget(params: {
  colorDisplayValue: string;
  explicitColorImageUrl?: string;
  colorToImageMap: Map<string, string>;
  galleryImages: string[];
  currentImageIndex: number;
}): {
  nextImageIndex: number;
  nextActiveColorImage: string | null;
} {
  const {
    colorDisplayValue,
    explicitColorImageUrl,
    colorToImageMap,
    galleryImages,
    currentImageIndex,
  } = params;

  const resolvedUrl =
    normalizeGalleryImageUrl(explicitColorImageUrl) ||
    normalizeGalleryImageUrl(colorToImageMap.get(colorDisplayValue));

  if (!resolvedUrl) {
    return {
      nextImageIndex: 0,
      nextActiveColorImage: null,
    };
  }

  const foundIndex = galleryImages.findIndex((img) => normalizeGalleryImageUrl(img) === resolvedUrl);
  return {
    nextImageIndex: foundIndex >= 0 ? foundIndex : currentImageIndex,
    nextActiveColorImage: resolvedUrl,
  };
}
