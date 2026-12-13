import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATEGORY_AUTO_MOVE_PRESETS,
  DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC,
  MAX_CATEGORY_AUTO_MOVE_DURATION_SEC,
  MIN_CATEGORY_AUTO_MOVE_DURATION_SEC,
  computeAutoMoveStepPx,
  normalizeCategoryAutoMoveDuration,
} from '../src/utils/categoryCarouselSettings.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';

// 1. Duration normalization
assert.equal(normalizeCategoryAutoMoveDuration(undefined), DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC);
assert.equal(normalizeCategoryAutoMoveDuration(null), DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC);
assert.equal(normalizeCategoryAutoMoveDuration(Number.NaN), DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC);
assert.equal(normalizeCategoryAutoMoveDuration('bad'), DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC);
assert.equal(normalizeCategoryAutoMoveDuration(2), MIN_CATEGORY_AUTO_MOVE_DURATION_SEC);
assert.equal(normalizeCategoryAutoMoveDuration(500), MAX_CATEGORY_AUTO_MOVE_DURATION_SEC);
assert.equal(normalizeCategoryAutoMoveDuration(44.6), 45);
assert.equal(normalizeCategoryAutoMoveDuration('60'), 60);

// 2. Presets stay strictly within valid bounds
for (const preset of CATEGORY_AUTO_MOVE_PRESETS) {
  assert.equal(normalizeCategoryAutoMoveDuration(preset.durationSec), preset.durationSec);
}

// 3. Auto-move step math: longer duration moves more slowly
const fastStep = computeAutoMoveStepPx(1200, 15, 16);
const slowStep = computeAutoMoveStepPx(1200, 60, 16);
assert.ok(fastStep > slowStep, 'Shorter duration must scroll faster than longer duration');
assert.ok(Math.abs(fastStep / slowStep - 4) < 0.001, '15s should be exactly 4x faster than 60s');
assert.equal(computeAutoMoveStepPx(0, 30, 16), 0);
assert.equal(computeAutoMoveStepPx(1200, 30, 0), 0);
// Frame spike clamping prevents jarring jumps when switching browser tabs
assert.equal(
  computeAutoMoveStepPx(1200, 30, 5000),
  computeAutoMoveStepPx(1200, 30, 100),
  'Large frame deltas should clamp to 100ms'
);

// 4. SiteSettings sanitization preserves and clamps auto-move config
const defaultSanitized = sanitizeSiteSettings(null);
assert.equal(defaultSanitized.categoryAutoMoveEnabled, false);
assert.equal(defaultSanitized.categoryAutoMoveDurationSec, DEFAULT_CATEGORY_AUTO_MOVE_DURATION_SEC);

const enabledSanitized = sanitizeSiteSettings({
  categoryAutoMoveEnabled: true,
  categoryAutoMoveDurationSec: 54,
});
assert.equal(enabledSanitized.categoryAutoMoveEnabled, true);
assert.equal(enabledSanitized.categoryAutoMoveDurationSec, 54);

const clampedSanitized = sanitizeSiteSettings({
  categoryAutoMoveEnabled: true,
  categoryAutoMoveDurationSec: 999,
});
assert.equal(clampedSanitized.categoryAutoMoveDurationSec, MAX_CATEGORY_AUTO_MOVE_DURATION_SEC);

// 5. Source wiring guards
const root = process.cwd();
const categoryNavSrc = fs.readFileSync(path.join(root, 'src/components/CategoryNav.tsx'), 'utf8');
assert.ok(categoryNavSrc.includes('data-testid="category-carousel-prev"'));
assert.ok(categoryNavSrc.includes('data-testid="category-carousel-next"'));
assert.ok(categoryNavSrc.includes('prefers-reduced-motion: reduce'));
assert.ok(categoryNavSrc.includes('aria-hidden="true"'));

const storefrontBlockSrc = fs.readFileSync(
  path.join(root, 'src/components/StorefrontContentBlock.tsx'),
  'utf8'
);
assert.ok(storefrontBlockSrc.includes('autoMoveEnabled={Boolean(siteSettings?.categoryAutoMoveEnabled)}'));
assert.ok(storefrontBlockSrc.includes('autoMoveDurationSec={siteSettings?.categoryAutoMoveDurationSec}'));

const workspaceSrc = fs.readFileSync(
  path.join(root, 'src/components/admin/categories/CategoriesWorkspace.tsx'),
  'utf8'
);
assert.ok(workspaceSrc.includes('data-testid="toggle-category-auto-move"'));
assert.ok(workspaceSrc.includes('data-testid="category-auto-move-duration-controls"'));

const adminPortalSrc = fs.readFileSync(path.join(root, 'src/components/AdminPortal.tsx'), 'utf8');
assert.ok(adminPortalSrc.includes('onToggleCategoryAutoMove='));
assert.ok(adminPortalSrc.includes('onChangeCategoryAutoMoveDuration='));

console.log('ALL CATEGORY CAROUSEL SETTINGS TESTS PASSED');
