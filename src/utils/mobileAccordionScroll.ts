export interface AccordionScrollAdjustmentInput {
  /** Current window.scrollY read AFTER the DOM collapse/open commit */
  actualScrollY: number;
  /** Viewport-relative top of the clicked accordion header BEFORE state change */
  prevHeaderTop: number;
  /** Viewport-relative top of the clicked accordion header AFTER DOM commit */
  nextHeaderTop: number;
  /** Current viewport height (window.innerHeight) */
  viewportHeight: number;
  /** Height clearance below any sticky top navbar (in px) */
  stickyTopOffset: number;
}

export interface AccordionScrollAdjustmentResult {
  /** Immediate scrollY to cancel out collapse-induced jump before browser paint */
  instantScrollY: number;
  /** Optional smooth follow-up scrollY when header sits too low or under the sticky navbar */
  smoothTargetScrollY: number | null;
}

/**
 * Computes exact scroll adjustment when switching mobile product accordion sections
 * so collapsing a tall section above (e.g. Description) never yanks the newly opened
 * section (Specifications / Reviews / Delivery & Return) off-screen upward.
 */
export function computeMobileAccordionScrollAdjustment(
  input: AccordionScrollAdjustmentInput
): AccordionScrollAdjustmentResult {
  const actualScrollY = Math.max(0, Number.isFinite(input.actualScrollY) ? input.actualScrollY : 0);
  const prevHeaderTop = Number.isFinite(input.prevHeaderTop) ? input.prevHeaderTop : 0;
  const nextHeaderTop = Number.isFinite(input.nextHeaderTop) ? input.nextHeaderTop : 0;
  const viewportHeight = Math.max(320, Number.isFinite(input.viewportHeight) ? input.viewportHeight : 720);
  const stickyTopOffset = Math.max(12, Number.isFinite(input.stickyTopOffset) ? input.stickyTopOffset : 76);

  // Exact document Y of the clicked header after previous section collapsed
  const headerDocTop = actualScrollY + nextHeaderTop;

  // Keep the clicked header at the exact same screen Y immediately before paint (zero jump)
  const instantScrollY = Math.max(0, Math.round(headerDocTop - prevHeaderTop));
  const anchoredHeaderTop = headerDocTop - instantScrollY;

  // Comfort zone: below sticky navbar and inside upper ~42% of viewport so opened body fits below
  const maxComfortTop = Math.max(stickyTopOffset + 44, Math.round(viewportHeight * 0.42));

  if (anchoredHeaderTop < stickyTopOffset || anchoredHeaderTop > maxComfortTop) {
    const idealScrollY = Math.max(0, Math.round(headerDocTop - stickyTopOffset));
    if (Math.abs(idealScrollY - instantScrollY) >= 8) {
      return {
        instantScrollY,
        smoothTargetScrollY: idealScrollY,
      };
    }
  }

  return {
    instantScrollY,
    smoothTargetScrollY: null,
  };
}

/**
 * Measures the active sticky storefront header height so accordion headers never tuck under it.
 */
export function measureStickyHeaderOffset(fallbackPx = 76): number {
  if (typeof document === 'undefined') return fallbackPx;
  const stickyHeader = document.querySelector<HTMLElement>('header.sticky, header[data-header-style]');
  if (!stickyHeader) return fallbackPx;
  const rect = stickyHeader.getBoundingClientRect();
  if (!Number.isFinite(rect.height) || rect.height <= 0) return fallbackPx;
  return Math.max(12, Math.round(rect.height + 12));
}
