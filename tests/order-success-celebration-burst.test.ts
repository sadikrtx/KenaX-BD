import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const burstSrc = fs.readFileSync(path.join(root, 'src/components/OrderSuccessCelebrationBurst.tsx'), 'utf8');
const pageSrc = fs.readFileSync(path.join(root, 'src/components/OrderSuccessPageView.tsx'), 'utf8');

console.log('Running Order Success Celebration Burst verification tests...');

// 1. Immediate trigger, 3 waves ~0.3s apart, ~26 sparks per wave, ~1.8s burst, ~1.2s calm pause
assert.equal(burstSrc.includes('WAVE_OFFSETS_MS = [0, 300, 600]'), true, 'Must launch 3 waves ~0.3s apart starting immediately at 0ms');
assert.equal(burstSrc.includes('SPARKS_PER_WAVE = 26'), true, 'Must emit ~26 sparks per wave');
assert.equal(burstSrc.includes('BURST_DURATION_MS = 1820'), true, 'Full burst must last ~1.8s');
assert.equal(burstSrc.includes('PAUSE_BETWEEN_CYCLES_MS = 1200'), true, 'Calm pause between cycles must be ~1.2s');

// 2. Looping, visibility pause/resume, and reduced-motion one-gentle-burst-only behavior
assert.equal(burstSrc.includes('visibilitychange'), true, 'Must pause loop when tab is hidden and resume when visible');
assert.equal(burstSrc.includes('if (prefersReducedMotion)'), true, 'Must handle reduced-motion with one gentle burst only');
assert.equal(burstSrc.includes("setPhase('done')"), true, 'Reduced-motion must stop cleanly without looping');
assert.equal(burstSrc.includes('startBurstCycle();'), true, 'Must loop bursts continuously while page is visible');

// 3. Brand-only palette & real firework glitter shapes (dots, streaks, star glints — no confetti rain)
assert.equal(burstSrc.includes('rgba(242, 160, 7'), true, 'Must use Marigold gold #F2A007 glow');
assert.equal(burstSrc.includes('rgba(15, 118, 110'), true, 'Must use Deep Teal #0F766E accents');
assert.equal(burstSrc.includes('rgba(255, 249, 236'), true, 'Must use warm ivory white highlights');
assert.equal(burstSrc.includes('drawStarGlint'), true, 'Must include star-shaped glints that flash once');
assert.equal(burstSrc.includes('createRadialGradient'), true, 'Must render soft glowing halo around sparks');
assert.equal(burstSrc.includes('pointer-events-none absolute inset-0 z-0 w-full h-full'), true, 'Canvas must stay strictly behind text layer inside the success card');

// 4. OrderSuccessPageView untouched text/structure & burst properly wired behind text
assert.equal(pageSrc.includes('<OrderSuccessCelebrationBurst'), true, 'OrderSuccessPageView must render OrderSuccessCelebrationBurst');
assert.equal(pageSrc.includes('অর্ডার সফল হয়েছে!'), true, 'Heading text must remain untouched');
assert.equal(pageSrc.includes('ধন্যবাদ! আপনার অর্ডারটি আমরা পেয়ে গেছি।'), true, 'Subtext must remain untouched');
assert.equal(pageSrc.includes('data-testid="order-success-rotating-message"'), true, 'Rotating messages block must remain untouched');
assert.equal(pageSrc.includes('kenaxSparkFly'), false, 'Old dull CSS spark keyframes must be removed');

console.log('All Order Success Celebration Burst tests passed!');
