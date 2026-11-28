import { useTheme } from '../context/ThemeContext';

/**
 * Shared dark-mode adaptive color mapping for charts across all Admin analytics pages.
 * Light mode returns the exact original hex unchanged.
 * Dark mode lifts dark/low-contrast strokes & fills so every series, gridline, axis label,
 * and tooltip meets high legibility on dark navy-charcoal surfaces (#111827).
 */
const DARK_SERIES_COLOR_MAP: Record<string, string> = {
  '#0F766E': '#14B8A6', // Deep Teal -> Luminous Teal
  '#115E59': '#2DD4BF', // Dark Teal -> Bright Teal
  '#0E6B5C': '#14B8A6',
  '#0D9488': '#2DD4BF',
  '#047857': '#34D399', // Deep Emerald -> Soft Emerald
  '#059669': '#34D399',
  '#16A34A': '#4ADE80',
  '#B45309': '#FBBF24', // Deep Amber -> Bright Amber/Marigold
  '#B46900': '#FBBF24',
  '#C27803': '#FBBF24',
  '#D97706': '#FBBF24',
  '#BE123C': '#FB7185', // Deep Rose -> Bright Rose
  '#E11D48': '#FB7185',
  '#DC2626': '#F87171',
  '#2563EB': '#60A5FA', // Royal Blue -> Soft Sky Blue
  '#1D4ED8': '#60A5FA',
  '#0284C7': '#38BDF8',
  '#4F46E5': '#818CF8', // Deep Indigo -> Soft Indigo
  '#6366F1': '#818CF8',
  '#7C3AED': '#A78BFA', // Deep Violet -> Soft Violet
  '#6D28D9': '#A78BFA',
  '#EA580C': '#FB923C', // Deep Orange -> Bright Orange
  '#334155': '#94A3B8', // Dark Slate -> Crisp Slate
  '#1E293B': '#94A3B8',
  '#0F172A': '#CBD5E1',
  '#475569': '#94A3B8',
  '#64748B': '#94A3B8',
};

export function resolveChartColor(hex: string, isDark: boolean): string {
  if (!isDark || !hex) return hex;
  const upper = hex.trim().toUpperCase();
  return DARK_SERIES_COLOR_MAP[upper] ?? hex;
}

export interface ChartThemeTokens {
  isDark: boolean;
  /** Subtle dashed gridline stroke */
  gridStroke: string;
  /** Solid axis baseline stroke */
  axisStroke: string;
  /** Donut/bar empty track stroke or fill */
  trackStroke: string;
  /** Axis tick & label fill */
  axisTextFill: string;
  /** Active / hovered axis or value text fill */
  axisTextActiveFill: string;
  /** SVG data-point inner dot / ring halo fill (matches card surface) */
  dotHaloStroke: string;
  /** Subtle hover band behind hovered bar group */
  hoverBandFill: string;
  /** Zero-value bar stub fill */
  zeroBarFill: string;
  /** Neutral muted swatch / inactive dot */
  mutedFill: string;
  /** Brand teal line/bar color adapted for dark mode */
  teal: string;
  /** Brand marigold accent color */
  marigold: string;
  /** Helper to adapt any series hex color for dark mode (no-op in light mode) */
  series: (hex: string) => string;
}

export function getChartTheme(isDark: boolean): ChartThemeTokens {
  if (!isDark) {
    return {
      isDark: false,
      gridStroke: '#E2E8F0',
      axisStroke: '#CBD5E1',
      trackStroke: '#F1F5F9',
      axisTextFill: '#64748B',
      axisTextActiveFill: '#0F172A',
      dotHaloStroke: '#FFFFFF',
      hoverBandFill: '#F8FAFC',
      zeroBarFill: '#E6DEC8',
      mutedFill: '#CBD5E1',
      teal: '#0F766E',
      marigold: '#F2A007',
      series: (hex: string) => hex,
    };
  }

  return {
    isDark: true,
    gridStroke: '#24324A',
    axisStroke: '#334461',
    trackStroke: '#1E293B',
    axisTextFill: '#94A3B8',
    axisTextActiveFill: '#F1F5F9',
    dotHaloStroke: '#111827',
    hoverBandFill: '#1A253A',
    zeroBarFill: '#24324A',
    mutedFill: '#475569',
    teal: '#14B8A6',
    marigold: '#FBBF24',
    series: (hex: string) => resolveChartColor(hex, true),
  };
}

export function useChartTheme(): ChartThemeTokens {
  const { isDark } = useTheme();
  return getChartTheme(isDark);
}
