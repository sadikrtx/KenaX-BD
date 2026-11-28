import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(root, relPath), 'utf8');
}

console.log('Running Order Success Page V1 verification tests...');

// 1. Verify old animation & popup files are deleted
assert.equal(
  fs.existsSync(path.join(root, 'src/components/OrderProcessingAnimation.tsx')),
  false,
  'OrderProcessingAnimation.tsx should be completely removed'
);
assert.equal(
  fs.existsSync(path.join(root, 'src/components/OrderSuccessModal.tsx')),
  false,
  'OrderSuccessModal.tsx should be completely removed'
);

// 2. Verify App.tsx has no references to old animation/popup and routes handleOrderPlaced to /order-success
const appTsx = readFile('src/App.tsx');
assert.equal(appTsx.includes('OrderProcessingAnimation'), false, 'App.tsx must not reference OrderProcessingAnimation');
assert.equal(appTsx.includes('OrderSuccessModal'), false, 'App.tsx must not reference OrderSuccessModal');
assert.equal(appTsx.includes('OrderSuccessPageView'), true, 'App.tsx must render OrderSuccessPageView');
assert.equal(appTsx.includes("setCurrentView('order-success')"), true, 'handleOrderPlaced must navigate to order-success view');
assert.equal(
  appTsx.includes("window.history.replaceState(null, '', '/order-success')"),
  true,
  'App.tsx must use window.history.replaceState to /order-success so Back button never re-submits order'
);

// 3. Verify ProductLandingPageView no longer renders an inline orderSuccess card
const landingPageTsx = readFile('src/components/ProductLandingPageView.tsx');
assert.equal(
  landingPageTsx.includes('const [orderSuccess, setOrderSuccess]'),
  false,
  'ProductLandingPageView.tsx must not trap orders in an inline orderSuccess state'
);

// 4. Verify OrderSuccessPageView.tsx implements all V1 prompt requirements
const successPageTsx = readFile('src/components/OrderSuccessPageView.tsx');

const requiredStrings = [
  '#0F766E',
  '#F2A007',
  '#FFF9EC',
  'prefers-reduced-motion: reduce',
  'অর্ডার সফল হয়েছে!',
  'ধন্যবাদ! আপনার অর্ডারটি আমরা পেয়ে গেছি।',
  'ডেলিভারির সময় পরিশোধ করতে হবে: ৳',
  'এরপর কী হবে',
  '১) আমরা কল করে আপনার অর্ডারটি নিশ্চিত করব',
  '২) পণ্যটি প্যাক করে কুরিয়ারে পাঠিয়ে দেব',
  '৩) পণ্য হাতে পেয়ে ডেলিভারি ম্যানকে টাকা পরিশোধ করুন',
  'অর্ডার ট্র্যাক করুন',
  'আরও শপিং করুন',
  'বিবরণ কপি করুন',
  'এখানে দেখানোর মতো নতুন অর্ডার নেই',
];

for (const str of requiredStrings) {
  assert.equal(
    successPageTsx.includes(str),
    true,
    `OrderSuccessPageView.tsx must include "${str}"`
  );
}

console.log('All Order Success Page V1 tests passed!');
