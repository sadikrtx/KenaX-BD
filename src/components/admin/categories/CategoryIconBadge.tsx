import React, { useState, useEffect } from 'react';
import {
  Smartphone,
  Watch,
  Headphones,
  Laptop,
  Shirt,
  ShoppingBag,
  Home,
  Sparkles,
  Camera,
  Gamepad2,
  Heart,
  Baby,
  Car,
  BookOpen,
  Gift,
  Dumbbell,
  Utensils,
  Zap,
  Tag,
  Layers,
  FolderTree,
  Package,
  Gem,
  Footprints,
  Sun,
  Coffee,
  Wrench,
  Music,
  Tv,
  Lamp,
} from 'lucide-react';
import type { CategoryDisplayStyle } from '../../../types';

export interface CuratedCategoryIcon {
  name: string;
  labelBn: string;
  labelEn: string;
  Icon: React.ComponentType<{ className?: string }>;
}

export const CURATED_CATEGORY_ICONS: CuratedCategoryIcon[] = [
  { name: 'FolderTree', labelBn: 'ফোল্ডার', labelEn: 'Folder', Icon: FolderTree },
  { name: 'Layers', labelBn: 'লেয়ার', labelEn: 'Layers', Icon: Layers },
  { name: 'Tag', labelBn: 'ট্যাগ', labelEn: 'Tag', Icon: Tag },
  { name: 'Smartphone', labelBn: 'মোবাইল', labelEn: 'Mobile', Icon: Smartphone },
  { name: 'Watch', labelBn: 'ঘড়ি', labelEn: 'Watch', Icon: Watch },
  { name: 'Headphones', labelBn: 'অডিও', labelEn: 'Audio', Icon: Headphones },
  { name: 'Laptop', labelBn: 'ল্যাপটপ', labelEn: 'Laptop', Icon: Laptop },
  { name: 'Shirt', labelBn: 'ফ্যাশন', labelEn: 'Fashion', Icon: Shirt },
  { name: 'ShoppingBag', labelBn: 'ব্যাগ', labelEn: 'Bag', Icon: ShoppingBag },
  { name: 'Footprints', labelBn: 'জুতা', labelEn: 'Shoes', Icon: Footprints },
  { name: 'Gem', labelBn: 'জুয়েলারি', labelEn: 'Jewelry', Icon: Gem },
  { name: 'Sparkles', labelBn: 'বিউটি', labelEn: 'Beauty', Icon: Sparkles },
  { name: 'Home', labelBn: 'হোম', labelEn: 'Home', Icon: Home },
  { name: 'Lamp', labelBn: 'লাইট', labelEn: 'Lighting', Icon: Lamp },
  { name: 'Utensils', labelBn: 'কিচেন', labelEn: 'Kitchen', Icon: Utensils },
  { name: 'Camera', labelBn: 'ক্যামেরা', labelEn: 'Camera', Icon: Camera },
  { name: 'Gamepad2', labelBn: 'গেমিং', labelEn: 'Gaming', Icon: Gamepad2 },
  { name: 'Tv', labelBn: 'ইলেকট্রনিক্স', labelEn: 'Electronics', Icon: Tv },
  { name: 'Zap', labelBn: 'গ্যাজেট', labelEn: 'Gadget', Icon: Zap },
  { name: 'Baby', labelBn: 'বেবি', labelEn: 'Kids', Icon: Baby },
  { name: 'Heart', labelBn: 'স্বাস্থ্য', labelEn: 'Health', Icon: Heart },
  { name: 'Dumbbell', labelBn: 'ফিটনেস', labelEn: 'Fitness', Icon: Dumbbell },
  { name: 'Car', labelBn: 'অটো', labelEn: 'Auto', Icon: Car },
  { name: 'Wrench', labelBn: 'টুলস', labelEn: 'Tools', Icon: Wrench },
  { name: 'BookOpen', labelBn: 'বই', labelEn: 'Books', Icon: BookOpen },
  { name: 'Gift', labelBn: 'গিফট', labelEn: 'Gift', Icon: Gift },
  { name: 'Coffee', labelBn: 'খাবার', labelEn: 'Food', Icon: Coffee },
  { name: 'Sun', labelBn: 'আউটডোর', labelEn: 'Outdoor', Icon: Sun },
  { name: 'Music', labelBn: 'মিউজিক', labelEn: 'Music', Icon: Music },
  { name: 'Package', labelBn: 'প্যাকেজ', labelEn: 'Package', Icon: Package },
];

const ICON_MAP = new Map<string, React.ComponentType<{ className?: string }>>(
  CURATED_CATEGORY_ICONS.map((entry) => [entry.name.toLowerCase(), entry.Icon])
);

export function getCategoryIconComponent(
  iconName?: string
): React.ComponentType<{ className?: string }> {
  if (!iconName) return FolderTree;
  return ICON_MAP.get(iconName.trim().toLowerCase()) || FolderTree;
}

/**
 * Five muted house-compatible category tints rotated consistently across
 * Tree nodes, Card View tiles, AND the Donut chart so each main category
 * carries the exact same visual color identity everywhere.
 */
export interface CategoryTintToken {
  id: 'teal' | 'marigold' | 'sky' | 'rose' | 'violet';
  /** Soft chip surface + text + border for icon/image containers */
  chipClass: string;
  /** Very faint wash for card header bands or tinted icon chips */
  softSurfaceClass: string;
  /** Subtle accent border on hover/active */
  ringClass: string;
  /** Exact chart segment hex color (synced with Donut chart) */
  chartHex: string;
  /** Dark-mode friendly chart/dot color */
  accentTextClass: string;
}

export const CATEGORY_TINT_PALETTE: ReadonlyArray<CategoryTintToken> = [
  {
    id: 'teal',
    chipClass:
      'bg-[#E6F4F1] dark:bg-[#132B27] text-[#0F766E] dark:text-[#5EEAD4] border-[#B9E2DA] dark:border-[#1E4B44]',
    softSurfaceClass: 'bg-[#F1FAF8] dark:bg-[#122421]',
    ringClass: 'ring-[#0F766E]/25',
    chartHex: '#0F766E',
    accentTextClass: 'text-[#0F766E] dark:text-[#5EEAD4]',
  },
  {
    id: 'marigold',
    chipClass:
      'bg-[#FEF5DF] dark:bg-[#2F2411] text-[#A16207] dark:text-[#FBBF24] border-[#F4D996] dark:border-[#5D451B]',
    softSurfaceClass: 'bg-[#FFFBF0] dark:bg-[#241D11]',
    ringClass: 'ring-[#F2A007]/30',
    chartHex: '#E09206',
    accentTextClass: 'text-[#A16207] dark:text-[#FBBF24]',
  },
  {
    id: 'sky',
    chipClass:
      'bg-[#EBF5FC] dark:bg-[#132433] text-[#0369A1] dark:text-[#7DD3FC] border-[#BFE0F5] dark:border-[#1E4361]',
    softSurfaceClass: 'bg-[#F4FAFE] dark:bg-[#121F2B]',
    ringClass: 'ring-[#0284C7]/25',
    chartHex: '#0284C7',
    accentTextClass: 'text-[#0369A1] dark:text-[#7DD3FC]',
  },
  {
    id: 'rose',
    chipClass:
      'bg-[#FDEFF3] dark:bg-[#311620] text-[#BE123C] dark:text-[#FDA4AF] border-[#F6C4D1] dark:border-[#5B2336]',
    softSurfaceClass: 'bg-[#FFF5F7] dark:bg-[#26141B]',
    ringClass: 'ring-[#E11D48]/25',
    chartHex: '#D6385B',
    accentTextClass: 'text-[#BE123C] dark:text-[#FDA4AF]',
  },
  {
    id: 'violet',
    chipClass:
      'bg-[#F3EEFE] dark:bg-[#221836] text-[#6D28D9] dark:text-[#C4B5FD] border-[#D8C5FA] dark:border-[#422D69]',
    softSurfaceClass: 'bg-[#F8F5FF] dark:bg-[#1C162B]',
    ringClass: 'ring-[#7C3AED]/25',
    chartHex: '#7C3AED',
    accentTextClass: 'text-[#6D28D9] dark:text-[#C4B5FD]',
  },
] as const;

export function getCategoryTint(index: number): CategoryTintToken {
  const safeIndex = Math.abs(Math.floor(Number.isFinite(index) ? index : 0));
  return CATEGORY_TINT_PALETTE[safeIndex % CATEGORY_TINT_PALETTE.length];
}

export const CategoryIconBadge: React.FC<{
  icon?: string;
  className?: string;
}> = ({ icon, className = 'w-4 h-4' }) => {
  const Icon = getCategoryIconComponent(icon);
  return <Icon className={className} />;
};

export const CategoryIconRenderer: React.FC<{
  iconName?: string;
  icon?: string;
  className?: string;
}> = ({ iconName, icon, className = 'w-4 h-4' }) => {
  const Icon = getCategoryIconComponent(iconName || icon);
  return <Icon className={className} />;
};

/**
 * Tiny visual mini-preview rendered inside the Global Display Style segmented control
 * (সার্কেল | বক্স | আইকন) so the owner immediately sees the shape each style produces.
 */
export const DisplayStyleMiniPreview: React.FC<{
  style: CategoryDisplayStyle;
  active: boolean;
}> = ({ style, active }) => {
  if (style === 'circle') {
    return (
      <span
        aria-hidden="true"
        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
          active
            ? 'border-white/80 bg-white/20'
            : 'border-[#0F766E]/55 bg-[#E6F4F1] dark:bg-[#132B27]'
        }`}
      >
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            active ? 'bg-white' : 'bg-[#0F766E] dark:bg-[#5EEAD4]'
          }`}
        />
      </span>
    );
  }
  if (style === 'box') {
    return (
      <span
        aria-hidden="true"
        className={`w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
          active
            ? 'border-white/80 bg-white/20'
            : 'border-[#0F766E]/55 bg-[#E6F4F1] dark:bg-[#132B27]'
        }`}
      >
        <span
          className={`w-2 h-1.5 rounded-[1.5px] ${
            active ? 'bg-white' : 'bg-[#0F766E] dark:bg-[#5EEAD4]'
          }`}
        />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`w-4 h-4 rounded-md flex items-center justify-center shrink-0 transition-colors ${
        active
          ? 'bg-white/20 text-white'
          : 'bg-[#FEF5DF] dark:bg-[#2F2411] text-[#A16207] dark:text-[#FBBF24]'
      }`}
    >
      <Sparkles className="w-2.5 h-2.5" />
    </span>
  );
};

/**
 * Storefront-accurate visual preview for Circle, Box, or Icon global display style.
 * Uses strict aspect-square + object-cover so photos never stretch and falls back cleanly on image error.
 */
export const CategoryVisualPreview: React.FC<{
  image?: string;
  icon?: string;
  name: string;
  displayStyle?: CategoryDisplayStyle;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  tintIndex?: number;
}> = ({ image, icon, name, displayStyle = 'box', size = 'sm', tintIndex = 0 }) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [image]);

  const sizeMap = {
    xs: { box: 'w-7 h-7', icon: 'w-3.5 h-3.5', radius: 'rounded-lg' },
    sm: { box: 'w-9 h-9', icon: 'w-4 h-4', radius: 'rounded-xl' },
    md: { box: 'w-12 h-12', icon: 'w-5 h-5', radius: 'rounded-xl' },
    lg: { box: 'w-14 h-14', icon: 'w-6 h-6', radius: 'rounded-2xl' },
  }[size];

  const tint = getCategoryTint(tintIndex);
  const hasPhoto = Boolean(image && image.trim().length > 0 && !imgFailed);

  if (displayStyle === 'icon') {
    return (
      <div
        className={`${sizeMap.box} ${sizeMap.radius} aspect-square border flex items-center justify-center shrink-0 ${tint.chipClass}`}
        aria-hidden="true"
      >
        <CategoryIconBadge icon={icon} className={sizeMap.icon} />
      </div>
    );
  }

  if (displayStyle === 'circle') {
    return (
      <div
        className={`${sizeMap.box} aspect-square rounded-full border overflow-hidden flex items-center justify-center shrink-0 ${tint.chipClass}`}
      >
        {hasPhoto ? (
          <img
            src={image}
            alt={name}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <CategoryIconBadge icon={icon} className={sizeMap.icon} />
        )}
      </div>
    );
  }

  // Default: 'box'
  return (
    <div
      className={`${sizeMap.box} ${sizeMap.radius} aspect-square border overflow-hidden flex items-center justify-center shrink-0 ${tint.chipClass}`}
    >
      {hasPhoto ? (
        <img
          src={image}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <CategoryIconBadge icon={icon} className={sizeMap.icon} />
      )}
    </div>
  );
};
