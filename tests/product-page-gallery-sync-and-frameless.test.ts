import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Product } from '../src/types/index';
import {
  buildGalleryAndColorMap,
  resolveColorSwatchGalleryTarget,
  resolveInitialProductGalleryState,
  resolveSlideChangeGalleryState,
} from '../src/utils/productGallerySync';
import { DEFAULT_VARIANT_TYPES } from '../src/utils/variantSystem';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

test('Part 1: Top showcase sits flat without outer white bordered card frame, lower tabbed card stays intact', () => {
  const src = read('src/components/ProductPageView.tsx');
  const css = read('src/index.css');

  // Top section wrapper has reduced padding and frameless showcase container
  assert.equal(src.includes('pt-3 sm:pt-4 md:pt-5'), true, 'Top spacing trimmed cleanly');
  assert.equal(src.includes('<div data-testid="product-top-showcase">'), true, 'Frameless top showcase wrapper present');
  assert.equal(
    src.includes('<div data-testid="product-top-showcase">\n          <div className="grid grid-cols-1 lg:grid-cols-12'),
    true,
    'Showcase grid sits directly inside frameless wrapper with no white bordered box'
  );
  assert.equal(
    src.includes('ring-offset-[#FAF6F0]'),
    true,
    'Selected colour swatch ring offset blends with #FAF6F0 canvas'
  );

  // Lower tabbed card section remains unchanged with its white card frame
  assert.equal(
    src.includes('ref={detailsSectionRef}\n          className="mt-5 sm:mt-8 md:mt-12 bg-white rounded-xl border border-[#EDE7DD] shadow-[0_4px_20px_-4px_rgba(27,27,27,0.06)] overflow-hidden"'),
    true,
    'Lower বিবরণ / স্পেসিফিকেশন / রিভিউ / ডেলিভারি card frame stays intact'
  );

  // Scrollbar-free CSS utility rules exist
  assert.equal(css.includes('.scrollbar-none'), true);
  assert.equal(css.includes('.no-scrollbar'), true);
});

test('Part 2: Desktop left & horizontal bottom thumbnail strips never show scrollbars and have overflow arrows', () => {
  const src = read('src/components/ProductPageView.tsx');

  // Both left and bottom thumbnail containers apply scrollbar-none + inline scrollbarWidth none
  const leftBlockMatch = src.match(/data-testid="product-thumbnails-left"[\s\S]{0,300}/);
  assert.ok(leftBlockMatch, 'Found left thumbnail strip');
  assert.equal(leftBlockMatch[0].includes('scrollbar-none no-scrollbar'), true);
  assert.equal(leftBlockMatch[0].includes("scrollbarWidth: 'none'"), true);

  const bottomBlockMatch = src.match(/data-testid="product-thumbnails-bottom"[\s\S]{0,300}/);
  assert.ok(bottomBlockMatch, 'Found bottom thumbnail strip');
  assert.equal(bottomBlockMatch[0].includes('scrollbar-none no-scrollbar'), true);
  assert.equal(bottomBlockMatch[0].includes("scrollbarWidth: 'none'"), true);

  // Subtle arrow controls for overflowing strips
  assert.equal(src.includes('data-testid="left-thumb-scroll-up"'), true);
  assert.equal(src.includes('data-testid="left-thumb-scroll-down"'), true);
  assert.equal(src.includes('data-testid="bottom-thumb-scroll-prev"'), true);
  assert.equal(src.includes('data-testid="bottom-thumb-scroll-next"'), true);

  // Adaptive compact thumbnail sizing for many-image products (6+ images fit cleanly on 360px & desktop)
  assert.equal(src.includes("totalSlides > 6"), true);
  assert.equal(src.includes("w-12 h-12 sm:w-16 sm:h-16"), true);

  // Smooth container-only scrolling (no window/page scrollIntoView for thumbnails)
  assert.equal(src.includes('keepActiveThumbVisible'), true);
});

test('Part 3A: Initial load syncs displayed image with default selected colour (no Pink photo while Black selected)', () => {
  const gownProduct: Product = {
    id: 'prod-gown-1',
    name: 'Georgette Two Piece Gown Set',
    price: 1850,
    category: 'Fashion',
    stock: 20,
    images: ['https://cdn.test/pink.jpg', 'https://cdn.test/black.jpg', 'https://cdn.test/blue.jpg'],
    variationAxes: [
      {
        typeId: 'vt-color',
        typeName: 'রং',
        kind: 'color',
        values: [
          { label: 'Black', colorHex: '#111827', imageUrl: 'https://cdn.test/black.jpg' },
          { label: 'Pink', colorHex: '#EC4899', imageUrl: 'https://cdn.test/pink.jpg' },
          { label: 'Blue', colorHex: '#2563EB', imageUrl: 'https://cdn.test/blue.jpg' },
        ],
      },
      {
        typeId: 'vt-size',
        typeName: 'সাইজ',
        kind: 'text',
        values: [{ label: 'M' }, { label: 'L' }],
      },
    ],
    variants: [
      { id: 'v1', name: 'Black · M', color: 'Black', size: 'M', stock: 5, image: 'https://cdn.test/black.jpg' },
      { id: 'v2', name: 'Pink · M', color: 'Pink', size: 'M', stock: 5, image: 'https://cdn.test/pink.jpg' },
      { id: 'v3', name: 'Blue · M', color: 'Blue', size: 'M', stock: 5, image: 'https://cdn.test/blue.jpg' },
    ],
  };

  const init = resolveInitialProductGalleryState(gownProduct, DEFAULT_VARIANT_TYPES);
  assert.equal(init.selections['রং'], 'Black');
  assert.equal(init.activeColorImage, 'https://cdn.test/black.jpg');
  assert.equal(init.selectedImageIndex, 1, 'Initial slide index jumps to Black image instead of Pink index 0');
  assert.equal(init.mapping.galleryImages[init.selectedImageIndex], 'https://cdn.test/black.jpg');
});

test('Part 3B: Auto-slide / thumbnail slide updates selected colour simultaneously, while extra unmapped angle shots preserve colour', () => {
  const multiAngleProduct: Product = {
    id: 'prod-gown-2',
    name: 'Georgette Gown with Extra Angles',
    price: 1950,
    category: 'Fashion',
    stock: 15,
    images: [
      'https://cdn.test/black.jpg',
      'https://cdn.test/blue.jpg',
      'https://cdn.test/detail-stitching.jpg',
      'https://cdn.test/pink.jpg',
    ],
    colors: [
      { name: 'Black', hexCode: '#111827', imageUrl: 'https://cdn.test/black.jpg' },
      { name: 'Blue', hexCode: '#2563EB', imageUrl: 'https://cdn.test/blue.jpg' },
      { name: 'Pink', hexCode: '#EC4899', imageUrl: 'https://cdn.test/pink.jpg' },
    ],
  };

  const init = resolveInitialProductGalleryState(multiAngleProduct, DEFAULT_VARIANT_TYPES);
  assert.equal(init.selections['রং'], 'Black');
  assert.equal(init.selectedImageIndex, 0);

  // Slide 0 -> Slide 1 (Blue): colour updates to Blue immediately
  const slideToBlue = resolveSlideChangeGalleryState({
    targetIndex: 1,
    galleryImages: init.mapping.galleryImages,
    imageToColorMap: init.mapping.imageToColorMap,
    colorAxis: init.mapping.colorAxis,
    currentSelections: init.selections,
  });
  assert.equal(slideToBlue.nextIndex, 1);
  assert.equal(slideToBlue.nextSelectedAxes['রং'], 'Blue');
  assert.equal(slideToBlue.nextActiveColorImage, 'https://cdn.test/blue.jpg');
  assert.equal(slideToBlue.didChangeColor, true);

  // Slide 1 -> Slide 2 (extra detail shot not mapped to any colour): Blue stays selected
  const slideToDetail = resolveSlideChangeGalleryState({
    targetIndex: 2,
    galleryImages: init.mapping.galleryImages,
    imageToColorMap: init.mapping.imageToColorMap,
    colorAxis: init.mapping.colorAxis,
    currentSelections: slideToBlue.nextSelectedAxes,
  });
  assert.equal(slideToDetail.nextIndex, 2);
  assert.equal(slideToDetail.nextSelectedAxes['রং'], 'Blue');
  assert.equal(slideToDetail.nextActiveColorImage, null);
  assert.equal(slideToDetail.didChangeColor, false);

  // Slide 2 -> Slide 3 (Pink): colour updates to Pink simultaneously
  const slideToPink = resolveSlideChangeGalleryState({
    targetIndex: 3,
    galleryImages: init.mapping.galleryImages,
    imageToColorMap: init.mapping.imageToColorMap,
    colorAxis: init.mapping.colorAxis,
    currentSelections: slideToDetail.nextSelectedAxes,
  });
  assert.equal(slideToPink.nextIndex, 3);
  assert.equal(slideToPink.nextSelectedAxes['রং'], 'Pink');
  assert.equal(slideToPink.nextActiveColorImage, 'https://cdn.test/pink.jpg');
  assert.equal(slideToPink.didChangeColor, true);
});

test('Part 3C: Manual swatch click jumps to colour image and ProductPageView resets hold timer & syncs AddToCart/BuyNow image', () => {
  const product8Images: Product = {
    id: 'prod-many-1',
    name: 'Premium Kurta Collection',
    price: 2200,
    category: 'Fashion',
    stock: 30,
    images: [
      'https://cdn.test/1.jpg',
      'https://cdn.test/2.jpg',
      'https://cdn.test/3.jpg',
      'https://cdn.test/4.jpg',
      'https://cdn.test/5.jpg',
      'https://cdn.test/6.jpg',
      'https://cdn.test/7.jpg',
    ],
    colors: [
      { name: 'Black', hexCode: '#111827', imageUrl: 'https://cdn.test/1.jpg' },
      { name: 'Emerald', hexCode: '#059669', imageUrl: 'https://cdn.test/8-emerald.jpg' },
    ],
  };

  const mapping = buildGalleryAndColorMap(product8Images, DEFAULT_VARIANT_TYPES);
  assert.equal(mapping.galleryImages.length, 8, 'Missing colour image appended cleanly to gallery (8 total)');

  const target = resolveColorSwatchGalleryTarget({
    colorDisplayValue: 'Emerald',
    colorToImageMap: mapping.colorToImageMap,
    galleryImages: mapping.galleryImages,
    currentImageIndex: 0,
  });
  assert.equal(target.nextImageIndex, 7);
  assert.equal(target.nextActiveColorImage, 'https://cdn.test/8-emerald.jpg');

  // Verify timer hold & WYSIWYG order/cart image consistency in ProductPageView.tsx
  const src = read('src/components/ProductPageView.tsx');
  assert.equal(src.includes('setManualInteractionTick((t) => t + 1);'), true);
  assert.equal(src.includes('return () => window.clearTimeout(timer);'), true);
  assert.equal(
    src.includes('const chosenImg =\n      currentDisplayImage !== NEUTRAL_PRODUCT_PLACEHOLDER'),
    true,
    'AddToCart and BuyNow both use currentDisplayImage so what is visible is always what is ordered'
  );
});

test('Part 3D: 1-2 image product with no colour variants slides cleanly with zero colour side effects', () => {
  const simpleProduct: Product = {
    id: 'prod-simple-1',
    name: 'Organic Honey Jar',
    price: 650,
    category: 'Grocery',
    stock: 50,
    images: ['https://cdn.test/honey-front.jpg', 'https://cdn.test/honey-back.jpg'],
  };

  const init = resolveInitialProductGalleryState(simpleProduct, DEFAULT_VARIANT_TYPES);
  assert.equal(init.mapping.colorAxis, undefined);
  assert.equal(init.selectedImageIndex, 0);
  assert.equal(init.activeColorImage, null);

  const slide2 = resolveSlideChangeGalleryState({
    targetIndex: 1,
    galleryImages: init.mapping.galleryImages,
    imageToColorMap: init.mapping.imageToColorMap,
    colorAxis: init.mapping.colorAxis,
    currentSelections: init.selections,
  });
  assert.equal(slide2.nextIndex, 1);
  assert.equal(slide2.nextSlideUrl, 'https://cdn.test/honey-back.jpg');
  assert.equal(slide2.didChangeColor, false);
  assert.deepEqual(slide2.nextSelectedAxes, {});
});

console.log('ALL PRODUCT PAGE GALLERY SYNC & FRAMELESS CHECKS PASSED');
