import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { computeMobileAccordionScrollAdjustment } from '../src/utils/mobileAccordionScroll.ts';

// 1. Tall Description (800px) collapses above Specifications while Specifications is in upper comfort band
{
  const result = computeMobileAccordionScrollAdjustment({
    actualScrollY: 1800,
    prevHeaderTop: 220,
    nextHeaderTop: -580, // Jumped 800px upward off-screen after Description collapsed
    viewportHeight: 720,
    stickyTopOffset: 80,
  });
  // Must instantly scroll back up by 800px so Specifications stays at 220px (zero jump!)
  assert.equal(result.instantScrollY, 1000);
  // 220px is cleanly inside [80, 302], so no extra smooth scroll needed
  assert.equal(result.smoothTargetScrollY, null);
}

// 2. Tall Description collapses AND browser clamped scrollY near bottom of page
{
  // Pre-collapse: scrollY=1800, prevHeaderTop=240 (docTop=2040).
  // Post-collapse: Description (-900px) -> docTop=1140; browser clamped scrollY to 1320 -> nextHeaderTop = 1140 - 1320 = -180
  const result = computeMobileAccordionScrollAdjustment({
    actualScrollY: 1320,
    prevHeaderTop: 240,
    nextHeaderTop: -180,
    viewportHeight: 720,
    stickyTopOffset: 80,
  });
  // headerDocTop = 1320 + (-180) = 1140 -> instantScrollY = 1140 - 240 = 900 -> anchored at 240px!
  assert.equal(result.instantScrollY, 900);
  assert.equal(result.smoothTargetScrollY, null);
}

// 3. User taps Delivery & Return near the bottom of mobile viewport -> anchor first, then gently glide under sticky header
{
  const result = computeMobileAccordionScrollAdjustment({
    actualScrollY: 1900,
    prevHeaderTop: 560,
    nextHeaderTop: -240, // 800px collapsed above
    viewportHeight: 720,
    stickyTopOffset: 80,
  });
  // headerDocTop = 1900 - 240 = 1660
  assert.equal(result.instantScrollY, 1100); // Keeps header at 560px immediately (no upward jump)
  assert.equal(result.smoothTargetScrollY, 1580); // Gently glides header up to 80px below top so body unfolds in full view
}

// 4. Clicked header was partially tucked under sticky top navbar -> smoothly reveal below sticky header
{
  const result = computeMobileAccordionScrollAdjustment({
    actualScrollY: 1200,
    prevHeaderTop: 20,
    nextHeaderTop: 20,
    viewportHeight: 720,
    stickyTopOffset: 80,
  });
  assert.equal(result.instantScrollY, 1200);
  assert.equal(result.smoothTargetScrollY, 1140); // headerDocTop (1220) - 80
}

// 5. Opening Description above Specifications (nothing collapsed above) -> zero jump
{
  const result = computeMobileAccordionScrollAdjustment({
    actualScrollY: 1100,
    prevHeaderTop: 140,
    nextHeaderTop: 140,
    viewportHeight: 720,
    stickyTopOffset: 80,
  });
  assert.equal(result.instantScrollY, 1100);
  assert.equal(result.smoothTargetScrollY, null);
}

// 6. Source wiring checks in ProductPageView
const productViewSrc = fs.readFileSync(
  path.join(process.cwd(), 'src/components/ProductPageView.tsx'),
  'utf8'
);
assert.ok(productViewSrc.includes('computeMobileAccordionScrollAdjustment'));
assert.ok(productViewSrc.includes('handleMobileAccordionToggle'));
assert.ok(productViewSrc.includes('[overflow-anchor:none]'));
assert.ok(productViewSrc.includes('MobileAccordionPanel'));
assert.ok(productViewSrc.includes('data-mobile-accordion-section={sec.id}'));

console.log('ALL MOBILE ACCORDION SCROLL TESTS PASSED');
