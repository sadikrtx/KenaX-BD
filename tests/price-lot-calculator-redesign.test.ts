import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeSellingPrice,
  toBanglaDigits,
  type CalculatorInputs,
} from '../src/components/admin/SellingPriceCalculator';
import {
  createEmptyMultiLot,
  createEmptySingleLot,
  createSampleMultiLot,
  createSampleSingleLot,
} from '../src/components/admin/LotCostCalculator';
import {
  compareTwoLots,
  computeMultiLot,
  computeSingleLot,
  formatMoneyPaisa,
  formatMoneyWhole,
} from '../src/utils/lotCostEngine';

const mainSource = fs.readFileSync(
  path.resolve('src/components/admin/SellingPriceCalculator.tsx'),
  'utf8'
);
const lotSource = fs.readFileSync(
  path.resolve('src/components/admin/LotCostCalculator.tsx'),
  'utf8'
);

let passed = 0;
const test = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
};

// 1. ZERO-DEFAULT STATE — BOTH TABS
test('Main calculator starts at zero default (no sample prefill, zero results)', () => {
  assert.match(
    mainSource,
    /useState<boolean>\(false\)/,
    'isSampleMode must default to false'
  );
  assert.doesNotMatch(
    mainSource,
    /return\s*\{\s*\.\.\.SAMPLE_INPUTS\s*\}/,
    'Initial state must never return SAMPLE_INPUTS'
  );
  assert.match(
    mainSource,
    /useState<string>\(''\);[\s\S]*marginNotice/,
    'marginInputText must start blank on page load'
  );

  const emptyInputs: CalculatorInputs = {
    basePurchasePrice: '',
    transportImportCost: '',
    packagingCost: '',
    deliverySubsidy: '',
    codFee: '',
    otherOpsCost: '',
    adCostMode: 'direct',
    directAdCost: '',
    adsManagerCpo: '',
    deliverySuccessRate: '',
    returnReserve: '',
    targetMarginPercent: 25,
    competitorPrice: '',
    discountPercent: '',
  };
  const zeroCalc = computeSellingPrice(emptyInputs, false, '');
  assert.equal(zeroCalc.hasCalculation, false);
  assert.equal(zeroCalc.totalTrueCost, 0);
  assert.equal(zeroCalc.recommendedRounded, 0);
  assert.equal(zeroCalc.actualNetProfit, 0);
});

test('Lot calculator (Single Lot A, Lot B, and Multi Lot) starts at zero default', () => {
  assert.match(
    lotSource,
    /const \[lotA, setLotA\] = useState<SingleLotInputState>\(\(\) => createEmptySingleLot\(\)\)/
  );
  assert.match(
    lotSource,
    /const \[lotB, setLotB\] = useState<SingleLotInputState>\(\(\) => createEmptySingleLot\(\)\)/
  );
  assert.match(
    lotSource,
    /const \[multiLot, setMultiLot\] = useState<MultiLotInputState>\(\(\) => createEmptyMultiLot\(\)\)/
  );

  const emptySingle = createEmptySingleLot();
  assert.equal(emptySingle.quantity, '');
  assert.equal(emptySingle.totalPurchasePrice, '');
  assert.equal(emptySingle.reverseTargetMargin, '');
  assert.equal(emptySingle.costRows[0].amount, '');

  const compEmptyA = computeSingleLot(emptySingle);
  const compEmptyB = computeSingleLot(createEmptySingleLot());
  assert.equal(compEmptyA.hasValidQuantity, false);
  assert.equal(compEmptyA.totalPerUnit, null);
  assert.equal(compareTwoLots(compEmptyA, compEmptyB), null);

  const emptyMulti = createEmptyMultiLot();
  const compEmptyMulti = computeMultiLot(emptyMulti);
  assert.equal(compEmptyMulti.totalPurchasePool, 0);
  assert.equal(compEmptyMulti.totalExtraCosts, 0);
  assert.equal(compEmptyMulti.eligibleCount, 0);
});

// 2. SAMPLE-ON-CLICK EXACT WORKED EXAMPLE & BANGLA NUMERALS
test('Single Lot sample matches exact owner worked example (2000 pcs, ৳20,000, ৳700 -> ৳10.00 / ৳0.35 / ৳10.35)', () => {
  const sample = createSampleSingleLot();
  assert.equal(sample.quantity, '2000');
  assert.equal(sample.totalPurchasePrice, '20000');
  assert.equal(sample.costRows[0].amount, '700');

  const comp = computeSingleLot(sample);
  assert.equal(comp.hasValidQuantity, true);
  assert.equal(comp.purchasePerUnit, 10);
  assert.equal(comp.bringingPerUnit, 0.35);
  assert.equal(comp.totalPerUnit, 10.35);

  assert.equal(toBanglaDigits(formatMoneyPaisa(comp.purchasePerUnit!), true), '৳১০.০০');
  assert.equal(toBanglaDigits(formatMoneyPaisa(comp.bringingPerUnit!), true), '৳০.৩৫');
  assert.equal(toBanglaDigits(formatMoneyPaisa(comp.totalPerUnit!), true), '৳১০.৩৫');
});

test('Sample chip renders near results and clears immediately on ANY edit in both tabs', () => {
  assert.match(mainSource, /data-testid="main-sample-chip"/);
  assert.match(lotSource, /data-testid="lot-sample-chip"/);
  assert.match(lotSource, /data-testid="multi-sample-chip"/);

  // Every edit path in SellingPriceCalculator clears isSampleMode
  const clearCount = (mainSource.match(/setIsSampleMode\(false\)/g) || []).length;
  assert.ok(clearCount >= 7, `Expected >= 7 sample-clear paths in main tab, found ${clearCount}`);

  // LotCostCalculator wraps all lot updaters to clear sample flag on any edit
  assert.match(lotSource, /const updateLotA[\s\S]*setIsLotASample\(false\)/);
  assert.match(lotSource, /const updateLotB[\s\S]*setIsLotBSample\(false\)/);
  assert.match(lotSource, /const updateMultiLot[\s\S]*setIsMultiSample\(false\)/);
});

// 3. LOT A vs LOT B COMPARISON & PROPORTIONAL BARS
test('Lot A vs Lot B comparison computes cheaper lot, per-unit ৳/%, full-qty ৳ savings, and equal verdict', () => {
  const lotA = computeSingleLot(createSampleSingleLot()); // 10.35 / pc for 2000 pcs
  const lotB = computeSingleLot({
    ...createSampleSingleLot(),
    totalPurchasePrice: '19000',
    costRows: [{ id: 'f2', label: 'গাড়ি ভাড়া / পরিবহন', amount: '900' }],
  }); // (19000 + 900) / 2000 = 9.95 / pc

  const cmp = compareTwoLots(lotA, lotB);
  assert.ok(cmp !== null);
  assert.equal(cmp!.cheaperLot, 'B');
  assert.ok(Math.abs(cmp!.diffPerUnit - 0.4) < 0.0001);
  assert.ok(Math.abs(cmp!.diffPercent - (0.4 / 10.35) * 100) < 0.01);
  assert.ok(Math.abs(cmp!.savingsOnCheaperLotQty - 800) < 0.01);
  assert.equal(toBanglaDigits(formatMoneyWhole(cmp!.savingsOnCheaperLotQty), true), '৳৮০০');

  // Equal lots -> 'equal'
  const cmpEqual = compareTwoLots(lotA, lotA);
  assert.ok(cmpEqual !== null);
  assert.equal(cmpEqual!.cheaperLot, 'equal');
  assert.equal(cmpEqual!.diffPerUnit, 0);
  assert.equal(cmpEqual!.savingsOnCheaperLotQty, 0);

  // Structural checks for redesigned comparison UI
  assert.match(lotSource, /data-testid="lot-vs-badge"/);
  assert.match(lotSource, /data-testid="lot-comparison-verdict"/);
  assert.match(lotSource, /data-testid="lot-a-compare-bar"/);
  assert.match(lotSource, /data-testid="lot-b-compare-bar"/);
  assert.match(lotSource, /lg:grid-cols-\[minmax\(0,1fr\)_auto_minmax\(0,1fr\)\]/);
  assert.match(lotSource, /bg-\[#B45309\]/);
});

// 4. MULTI-PRODUCT ALLOCATION RECONCILIATION (PRESERVED UNTOUCHED)
test('Multi-product lot sample reconciles shares to 100% and allocated extras to exact pool', () => {
  const multi = computeMultiLot(createSampleMultiLot());
  assert.equal(multi.poolCheckPassed, true);
  assert.ok(Math.abs(multi.sumOfSharesPercent - 100) < 0.01);
  assert.ok(Math.abs(multi.sumOfAllocatedExtra - multi.totalExtraCosts) < 0.01);
  assert.equal(multi.totalExtraCosts, 1500);
});

// 5. RESPONSIVE DESIGN, SMART TABS, MODE CARDS & PURE CALCULATOR CHECKS
test('Segmented tab bar, mode cards, lg 55/45 sticky layout, 48px mobile inputs, and bottom summary bars exist', () => {
  // §1 Segmented tab bar
  assert.match(mainSource, /role="tablist"[\s\S]*rounded-full[\s\S]*w-full lg:w-fit/);
  assert.match(mainSource, /sticky top-0 z-30[\s\S]*lg:static/);
  assert.match(mainSource, /min-h-\[48px\] lg:min-h-\[42px\]/);

  // §2 Desktop 55/45 + sticky results in BOTH tabs
  assert.match(mainSource, /lg:grid-cols-\[minmax\(0,55fr\)_minmax\(0,45fr\)\]/);
  assert.match(mainSource, /id="main-calc-results"[\s\S]*lg:sticky lg:top-6/);
  assert.match(lotSource, /lg:grid-cols-\[minmax\(0,55fr\)_minmax\(0,45fr\)\]/);
  assert.match(lotSource, /lg:sticky lg:top-6/);

  // §2 Mobile ergonomics: 48px 16px inputs, large slider thumb, 44px row buttons, zero overflow
  assert.match(mainSource, /overflow-x-clip/);
  assert.match(lotSource, /overflow-x-clip/);
  assert.match(mainSource, /min-h-\[48px\][\s\S]*text-base/);
  assert.match(mainSource, /\[&::-webkit-slider-thumb\]:w-6 \[&::-webkit-slider-thumb\]:h-6/);
  assert.match(lotSource, /min-h-\[48px\][\s\S]*text-base/);
  assert.match(lotSource, /min-h-\[44px\] min-w-\[44px\]/);

  // §2 Sticky bottom summary bars
  assert.match(mainSource, /data-testid="main-mobile-summary-bar"[\s\S]*lg:hidden fixed bottom-0/);
  assert.match(lotSource, /data-testid="lot-mobile-summary-bar"[\s\S]*lg:hidden fixed bottom-0/);

  // §3 Selectable mode cards
  assert.match(lotSource, /data-testid="lot-mode-single"[\s\S]*min-h-\[56px\]/);
  assert.match(lotSource, /data-testid="lot-mode-multi"[\s\S]*min-h-\[56px\]/);
  assert.match(lotSource, /একটি পণ্য/);
  assert.match(lotSource, /একাধিক পণ্য/);
  assert.match(lotSource, /border-2 border-\[#0F766E\]/);

  // Pure calculators: zero Firebase / persistence writes
  assert.doesNotMatch(mainSource, /firebase|firestore|localStorage|sessionStorage/);
  assert.doesNotMatch(lotSource, /firebase|firestore|localStorage|sessionStorage/);
});

console.log(`\nALL ${passed} PRICE + LOT CALCULATOR REDESIGN CHECKS PASSED.`);
