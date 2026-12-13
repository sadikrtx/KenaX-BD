import assert from 'node:assert/strict';
import type { Order, Product, SiteSettings } from '../src/types/index.ts';
import {
  buildAdvancePaymentReceiptHtml,
  buildCodCollectionReceiptHtml,
  buildOrderInvoiceStandaloneHtml,
  buildOrderReceiptStandaloneHtml,
  formatPdfCurrency,
} from '../src/utils/premiumPdfTemplate.ts';
import { buildStandalonePrintDocument } from '../src/utils/orderPrintSystem.ts';
import {
  embedDocumentImagesForOrders,
  resolveOrderItemImageCandidates,
  resolveToAbsoluteImageUrl,
} from '../src/utils/pdfImageEmbedder.ts';
import {
  buildAccountingMonthlyStatementHtml,
  buildAccountingPeriodSummaryHtml,
} from '../src/utils/accountingExport.ts';
import { computeOrderCodLedger } from '../src/utils/codCollectionEngine.ts';
import { buildNormalizedAdvanceRecords } from '../src/utils/advancePaymentEngine.ts';

const LIVE_SETTINGS: SiteSettings = {
  siteName: 'KenaX BD',
  siteNameEn: 'KenaX BD',
  siteNameBn: 'কেনাএক্স বিডি',
  customLogo: 'https://cdn.kenaxbd.com/logo.png',
  address: 'Tangail, Bangladesh',
  phone: '+880 1887-713212',
  email: 'kenaxbd@gmail.com',
} as SiteSettings;

const SETTINGS_NO_LOGO: SiteSettings = {
  siteName: 'KenaX BD',
  address: 'Tangail, Bangladesh',
  phone: '+880 1887-713212',
  email: '',
} as SiteSettings;

const SAMPLE_PRODUCTS: Product[] = [
  {
    id: 'prod-1',
    name: 'Premium Cotton Panjabi',
    price: 1260,
    image: 'https://cdn.kenaxbd.com/panjabi.jpg',
  } as Product,
  {
    id: 'prod-2',
    name: 'Leather Wallet',
    price: 850,
    image: '',
  } as Product,
];

const SAMPLE_ORDER: Order = {
  id: 'KB-404412',
  customerName: 'আরিফুল ইসলাম',
  customerMobile: '01712345678',
  fullAddress: 'হাউস ১২, রোড ৫, সন্তোষ, টাঙ্গাইল',
  district: 'টাঙ্গাইল',
  division: 'ঢাকা',
  createdAt: '2026-12-03T10:30:00.000Z',
  status: 'Delivered',
  paymentMethod: 'COD (Delivery Charge Advance)',
  paymentOptionType: 'delivery_only',
  courierName: 'SteadFast',
  trackingNumber: 'SF-998877',
  subtotal: 3370,
  deliveryCharge: 120,
  discount: 0,
  totalAmount: 3490,
  paidAmount: 200,
  dueAmount: 3290,
  items: [
    {
      productId: 'prod-1',
      productName: 'প্রিমিয়াম কটন পাঞ্জাবি',
      selectedColor: 'নেভি ব্লু',
      selectedSize: 'L',
      quantity: 2,
      price: 1260,
      total: 2520,
      image: 'https://cdn.kenaxbd.com/panjabi.jpg',
    },
    {
      productId: 'prod-2',
      productName: 'লেদার ওয়ালেট',
      selectedColor: 'বাদামি',
      quantity: 1,
      price: 850,
      total: 850,
      image: '',
    },
  ],
  codCollections: [
    {
      id: 'cod_entry_1',
      type: 'collect',
      amount: 1500,
      collectedAt: '2026-12-03T11:00:00.000Z',
      staffId: 'stf-1',
      staffName: 'সাদিক',
      staffRole: 'super_admin',
      reason: 'কাস্টমার অর্ধেক নগদ দিয়েছে',
    },
    {
      id: 'cod_entry_2',
      type: 'collect',
      amount: 1000,
      collectedAt: '2026-12-03T15:00:00.000Z',
      staffId: 'stf-1',
      staffName: 'সাদিক',
      staffRole: 'super_admin',
      reason: 'বাকি ৭৯০ টাকা আগামীকাল দিবে',
    },
  ],
  advanceEntries: [
    {
      id: 'adv_entry_1',
      orderId: 'KB-404412',
      amount: 200,
      gateway: 'bkash',
      advanceType: 'delivery_only',
      source: 'checkout',
      senderNumber: '01712345678',
      transactionId: 'BKS99881122',
      status: 'verified',
      recordedAt: '2026-12-03T10:31:00.000Z',
      verifiedAt: '2026-12-03T10:40:00.000Z',
    },
  ],
} as unknown as Order;

// 1. Currency comma formatting
assert.equal(formatPdfCurrency(1260), '৳1,260');
assert.equal(formatPdfCurrency(0), '৳0');
assert.equal(formatPdfCurrency(125000), '৳125,000');
assert.equal(formatPdfCurrency(-500), '-৳500');

// 2. Order Invoice (BN) — verify EVERY spec element
const invoiceBn = buildOrderInvoiceStandaloneHtml({
  order: SAMPLE_ORDER,
  settings: LIVE_SETTINGS,
  products: SAMPLE_PRODUCTS,
  language: 'bn',
});

assert.ok(invoiceBn.includes('size: A4 portrait;'), 'A4 page rule missing');
assert.ok(invoiceBn.includes('margin: 40px;'), '40px A4 margin missing');
assert.ok(invoiceBn.includes('counter(page)'), 'Multi-page footer counter missing');
assert.ok(invoiceBn.includes('Hind+Siliguri'), 'Google Fonts Hind Siliguri missing');
assert.ok(invoiceBn.includes('#0F766E'), 'Deep Teal brand color missing');
assert.ok(invoiceBn.includes('#F2A007'), 'Marigold accent color missing');
assert.ok(invoiceBn.includes('#FFF9EC'), 'Warm Ivory surface color missing');
assert.ok(invoiceBn.includes('#1F2937'), 'Dark gray text color missing');
assert.ok(invoiceBn.includes('#6B7280'), 'Muted gray text color missing');
assert.ok(invoiceBn.includes('#E5E7EB'), 'Table border gray missing');
assert.ok(invoiceBn.includes('height: 3px;') && invoiceBn.includes('height: 1px;'), '3px Teal + 1px Marigold divider missing');
assert.ok(invoiceBn.includes('https://cdn.kenaxbd.com/logo.png'), 'Store logo missing');
assert.ok(invoiceBn.includes('Tangail, Bangladesh') && invoiceBn.includes('+880 1887-713212') && invoiceBn.includes('kenaxbd@gmail.com'), 'Store contact line missing');
assert.ok(invoiceBn.includes('>ইনভয়েস<'), 'BN Invoice title missing');
assert.ok(invoiceBn.includes('KB-404412'), 'Order ID missing');
assert.ok(invoiceBn.includes('বাকি আছে'), 'Due status pill missing');
assert.ok(invoiceBn.includes('SteadFast'), 'Courier name missing');
assert.ok(invoiceBn.includes('display: table-header-group;'), 'Multi-page repeating thead missing');
assert.ok(invoiceBn.includes('break-inside: avoid;'), 'Multi-page row break protection missing');
assert.ok(invoiceBn.includes('width: 48px;') && invoiceBn.includes('height: 48px;'), '48x48 thumbnail CSS missing');
assert.ok(invoiceBn.includes('https://cdn.kenaxbd.com/panjabi.jpg'), 'Product 1 thumbnail missing');
assert.ok(!invoiceBn.includes('crossorigin="anonymous"'), 'Invoice <img> must not set crossorigin="anonymous" which breaks external CDN images');
assert.ok(
  invoiceBn.includes('class="kx-pdf-thumb-placeholder"') && invoiceBn.includes('aria-label="KenaX BD"'),
  'Product 2 missing image must show clean KenaX BD logo mark placeholder (never broken-image icon)'
);
assert.ok(invoiceBn.includes('৳1,260') && invoiceBn.includes('৳2,520') && invoiceBn.includes('৳3,490') && invoiceBn.includes('৳3,290'), 'Comma currency formatting missing');
assert.ok(!/৳\d{4,}/.test(invoiceBn), 'Found unformatted 4+ digit currency without comma!');
assert.ok(!invoiceBn.includes('ডিসকাউন্ট'), 'Zero discount row must be omitted completely');
assert.ok(invoiceBn.includes('অগ্রিম পরিশোধ') && invoiceBn.includes('৳200'), 'Advance paid row missing');
assert.ok(invoiceBn.includes('ধন্যবাদ! KenaX BD-তে কেনাকাটার জন্য।'), 'Footer thank-you missing');
assert.ok(invoiceBn.includes('যেকোনো প্রয়োজনে কল করুন: +880 1887-713212'), 'Footer phone missing');

// Verify no-logo fallback renders only store name large & bold without empty email pipe
const invoiceNoLogo = buildOrderInvoiceStandaloneHtml({
  order: SAMPLE_ORDER,
  settings: SETTINGS_NO_LOGO,
  products: SAMPLE_PRODUCTS,
  language: 'bn',
});
assert.ok(invoiceNoLogo.includes('kx-pdf-store-name-hero'), 'No-logo hero store name missing');
assert.ok(!invoiceNoLogo.includes('class="kx-pdf-logo"'), 'Logo img should not render when customLogo is empty');
assert.ok(!invoiceNoLogo.includes('kenaxbd@gmail.com'), 'Empty email should be omitted');

// 3. Order Receipt (BN & EN language purity)
const receiptBn = buildOrderReceiptStandaloneHtml({
  order: { ...SAMPLE_ORDER, discount: 100, dueAmount: 0, paidAmount: 3390, totalAmount: 3390 },
  settings: LIVE_SETTINGS,
  products: SAMPLE_PRODUCTS,
  language: 'bn',
});
assert.ok(receiptBn.includes('>রসিদ<'), 'BN Receipt title missing');
assert.ok(receiptBn.includes('পরিশোধিত'), 'Paid pill missing on fully paid order');
assert.ok(receiptBn.includes('ডিসকাউন্ট') && receiptBn.includes('-৳100'), 'Discount row (>0) missing');

const receiptEn = buildOrderReceiptStandaloneHtml({
  order: SAMPLE_ORDER,
  settings: LIVE_SETTINGS,
  products: SAMPLE_PRODUCTS,
  language: 'en',
});
assert.ok(receiptEn.includes('>Receipt<'), 'EN Receipt title missing');
assert.ok(receiptEn.includes('Thank you for shopping with KenaX BD.'), 'EN footer missing');
assert.ok(receiptEn.includes('For any assistance, call: +880 1887-713212'), 'EN phone line missing');
assert.ok(receiptEn.includes('Subtotal') && receiptEn.includes('Delivery Charge') && receiptEn.includes('Grand Total'), 'EN totals labels missing');
assert.ok(!receiptEn.includes('সাবটোটাল') && !receiptEn.includes('ধন্যবাদ!'), 'EN receipt must not mix Bangla template labels');

// 4. Unified Print System produces the exact same shared template for invoice & order_receipt
const unifiedInvoice = buildStandalonePrintDocument({
  documentType: 'invoice',
  orders: [SAMPLE_ORDER],
  products: SAMPLE_PRODUCTS,
  settings: LIVE_SETTINGS,
  language: 'bn',
});
const unifiedReceipt = buildStandalonePrintDocument({
  documentType: 'order_receipt',
  orders: [SAMPLE_ORDER],
  products: SAMPLE_PRODUCTS,
  settings: LIVE_SETTINGS,
  language: 'bn',
});
assert.ok(unifiedInvoice.includes('kx-pdf-doc') && unifiedInvoice.includes('>ইনভয়েস<'));
assert.ok(unifiedReceipt.includes('kx-pdf-doc') && unifiedReceipt.includes('>রসিদ<'));

// 5. COD Collection Receipt — uses exact same shared template + 3 separate rows + partial reason
const codLedger = computeOrderCodLedger(SAMPLE_ORDER);
const secondEntry = codLedger.entries.find((e) => e.id === 'cod_entry_2')!;
const codReceiptHtml = buildCodCollectionReceiptHtml({
  order: SAMPLE_ORDER,
  ledger: codLedger,
  entry: secondEntry,
  settings: LIVE_SETTINGS,
  products: SAMPLE_PRODUCTS,
  language: 'bn',
});
assert.ok(codReceiptHtml.includes('kx-pdf-doc') && codReceiptHtml.includes('kx-pdf-rule-teal'), 'COD receipt must use shared template');
assert.ok(codReceiptHtml.includes('COD আদায় রসিদ'), 'COD receipt title missing');
assert.ok(codReceiptHtml.includes('আদায়ের পরিমাণ') && codReceiptHtml.includes('৳1,000'), 'Collection amount row missing');
assert.ok(codReceiptHtml.includes('আগে আদায় হয়েছে') && codReceiptHtml.includes('৳1,500'), 'Previously collected row missing');
assert.ok(codReceiptHtml.includes('বাকি') && codReceiptHtml.includes('৳790'), 'Remaining due row missing');
assert.ok(codReceiptHtml.includes('বাকি ৭৯০ টাকা আগামীকাল দিবে'), 'Partial collection reason missing');
assert.ok(!/৳\d{4,}/.test(codReceiptHtml), 'COD receipt has unformatted currency!');

// 6. Advance Payment Receipt — uses exact same shared template
const advanceRecords = buildNormalizedAdvanceRecords([SAMPLE_ORDER]);
assert.equal(advanceRecords.length, 1);
const advanceReceiptHtml = buildAdvancePaymentReceiptHtml({
  record: advanceRecords[0],
  settings: LIVE_SETTINGS,
  products: SAMPLE_PRODUCTS,
  language: 'bn',
});
assert.ok(advanceReceiptHtml.includes('kx-pdf-doc') && advanceReceiptHtml.includes('kx-pdf-rule-teal'), 'Advance receipt must use shared template');
assert.ok(advanceReceiptHtml.includes('অগ্রিম পেমেন্ট রসিদ'), 'Advance receipt title missing');
assert.ok(advanceReceiptHtml.includes('bKash') && advanceReceiptHtml.includes('BKS99881122'), 'Advance gateway/TrxID missing');
assert.ok(advanceReceiptHtml.includes('অগ্রিম পরিশোধ') && advanceReceiptHtml.includes('৳200'), 'Advance amount row missing');
assert.ok(!/৳\d{4,}/.test(advanceReceiptHtml), 'Advance receipt has unformatted currency!');

// 7. Accounting Summary & Monthly Statement — use exact same shared template
const accRange = { from: '2026-12-01', to: '2026-12-31', labelBn: 'ডিসেম্বর ২০২৬' } as any;
const accSummaryHtml = buildAccountingPeriodSummaryHtml({
  storeName: 'KenaX BD',
  settings: LIVE_SETTINGS,
  language: 'bn',
  range: accRange,
  activeRuleName: 'সমান ভাগ',
  totalInvestment: 50000,
  periodIncome: 12500,
  orderIncome: 10500,
  manualIncome: 2000,
  periodSpend: 4200,
  netProfit: 8300,
  cashPosition: 58300,
  partnerRows: [],
});
assert.ok(accSummaryHtml.includes('kx-pdf-doc') && accSummaryHtml.includes('kx-pdf-rule-teal'), 'Accounting summary must use shared template');
assert.ok(accSummaryHtml.includes('৳50,000') && accSummaryHtml.includes('৳12,500'), 'Accounting summary currency commas missing');
assert.ok(!/৳\d{4,}/.test(accSummaryHtml), 'Accounting summary has unformatted currency!');

const accMonthlyHtml = buildAccountingMonthlyStatementHtml({
  storeName: 'KenaX BD',
  settings: LIVE_SETTINGS,
  language: 'bn',
  range: accRange,
  statement: {
    fromYm: '2026-11',
    toYm: '2026-12',
    rows: [
      {
        ym: '2026-12',
        labelBn: 'ডিসেম্বর ২০২৬',
        orderIncome: 10500,
        manualIncome: 2000,
        totalIncome: 12500,
        spend: 4200,
        net: 8300,
        runningBalance: 58300,
      },
    ],
    totalOrderIncome: 10500,
    totalManualIncome: 2000,
    totalIncome: 12500,
    totalSpend: 4200,
    totalNet: 8300,
    closingBalance: 58300,
  },
});
assert.ok(accMonthlyHtml.includes('kx-pdf-doc') && accMonthlyHtml.includes('kx-pdf-rule-teal'), 'Accounting statement must use shared template');
assert.ok(!/৳\d{4,}/.test(accMonthlyHtml), 'Accounting statement has unformatted currency!');

// 8. Test order badge & watermark preserved + multi-item pagination test (25 items)
const manyItemsOrder: Order = {
  ...SAMPLE_ORDER,
  isTestOrder: true,
  items: Array.from({ length: 25 }, (_, i) => ({
    productId: `prod-${i + 1}`,
    productName: `টেস্ট পণ্য #${i + 1}`,
    quantity: 1,
    price: 1260,
    total: 1260,
    image: i % 2 === 0 ? 'https://cdn.kenaxbd.com/panjabi.jpg' : '',
  })),
};
const multiItemHtml = buildOrderInvoiceStandaloneHtml({
  order: manyItemsOrder,
  settings: LIVE_SETTINGS,
  language: 'bn',
});
assert.ok(multiItemHtml.includes('kx-pdf-test-watermark') && multiItemHtml.includes('kx-pdf-test-badge'), 'Test order badge/watermark missing');
assert.equal((multiItemHtml.match(/<tr[^>]*>/g) || []).length >= 26, true, 'All 25 items must render cleanly');

// 9. Packing Slip — shared brand family (Deep Teal, Marigold, Warm Ivory), checkboxes, barcode, STRICTLY NO PRICES
const packingSlipHtml = buildStandalonePrintDocument({
  documentType: 'packing_slip',
  orders: [SAMPLE_ORDER],
  products: SAMPLE_PRODUCTS,
  settings: LIVE_SETTINGS,
  language: 'bn',
});
assert.ok(packingSlipHtml.includes('kx-pdf-doc') && packingSlipHtml.includes('kx-pdf-rule-teal'), 'Packing Slip must use shared brand shell');
assert.ok(packingSlipHtml.includes('>প্যাকিং স্লিপ<'), 'Packing Slip title missing');
assert.ok(packingSlipHtml.includes('kx-checkbox') && packingSlipHtml.includes('প্যাক করেছেন:'), 'Packing Slip checkboxes/signoff missing');
assert.ok(!packingSlipHtml.includes('৳'), 'Packing Slip must NEVER contain prices or ৳');

// 10. Shipping Label (A6 100x150mm) — shared brand family, recipient bold, Code128 barcode, COD & PAID
const shippingLabelCodHtml = buildStandalonePrintDocument({
  documentType: 'shipping_label',
  orders: [SAMPLE_ORDER],
  products: SAMPLE_PRODUCTS,
  settings: LIVE_SETTINGS,
  language: 'bn',
});
assert.ok(shippingLabelCodHtml.includes('size: 100mm 150mm;'), 'Shipping Label must preserve A6 100x150mm size');
assert.ok(shippingLabelCodHtml.includes('#0F766E') && shippingLabelCodHtml.includes('#F2A007') && shippingLabelCodHtml.includes('#FFF9EC'), 'Shipping Label must share brand palette');
assert.ok(shippingLabelCodHtml.includes('শিপিং লেবেল') && shippingLabelCodHtml.includes('COD:'), 'Shipping Label title & COD highlight missing');
assert.ok(shippingLabelCodHtml.includes('আরিফুল ইসলাম') && shippingLabelCodHtml.includes('01712345678'), 'Shipping Label recipient details missing');
assert.ok(shippingLabelCodHtml.includes('<svg'), 'Shipping Label Code128 barcode missing');

const shippingLabelPaidHtml = buildStandalonePrintDocument({
  documentType: 'shipping_label',
  orders: [{ ...SAMPLE_ORDER, dueAmount: 0, paidAmount: 3490 }],
  products: SAMPLE_PRODUCTS,
  settings: LIVE_SETTINGS,
  language: 'bn',
});
assert.ok(shippingLabelPaidHtml.includes('পরিশোধিত') && shippingLabelPaidHtml.includes('kx-lbl-cod-paid'), 'Shipping Label PAID state missing');

// 11. Thermal Receipt (80mm B&W mono) — size & structure preserved
const thermalHtml = buildStandalonePrintDocument({
  documentType: 'thermal_receipt',
  orders: [SAMPLE_ORDER],
  products: SAMPLE_PRODUCTS,
  settings: LIVE_SETTINGS,
  language: 'bn',
});
assert.ok(thermalHtml.includes('size: 80mm auto;'), 'Thermal Receipt must preserve 80mm paper size');
assert.ok(thermalHtml.includes('রসিদ') && thermalHtml.includes('KB-404412'), 'Thermal Receipt title & Order ID missing');

// 12. Base64 Image Embedder — variant priority, relative URL resolution, fallback & embedded rendering
const variantProduct: Product = {
  id: 'prod-var',
  name: 'Variant Shirt',
  price: 990,
  image: '/uploads/main-shirt.png',
  colors: [
    { name: 'Maroon', hex: '#800000', imageUrl: '/uploads/maroon-shirt.png' },
  ],
} as unknown as Product;

const candidates = resolveOrderItemImageCandidates(
  {
    productId: 'prod-var',
    selectedColor: 'Maroon',
    image: '/uploads/saved-item.png',
  },
  [variantProduct]
);
assert.equal(candidates[0], '/uploads/maroon-shirt.png', 'Matched variant image must have highest priority');
assert.equal(candidates[1], '/uploads/saved-item.png', 'Saved item image must be second priority');
assert.equal(candidates[2], '/uploads/main-shirt.png', 'Product main image must be fallback priority');
assert.equal(
  resolveToAbsoluteImageUrl('/uploads/maroon-shirt.png', 'https://kenaxbd.com'),
  'https://kenaxbd.com/uploads/maroon-shirt.png',
  'Relative paths must resolve to full site URLs'
);

// Async base64 embedding test with mock fetcher (1 good PNG + 1 broken 404 image -> placeholder)
const TINY_PNG_BYTES = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137,
  0, 0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1, 13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

const mockFetcher = (async (url: string) => {
  if (url.includes('panjabi.jpg') || url.includes('logo.png')) {
    return new Response(TINY_PNG_BYTES, {
      status: 200,
      headers: { 'content-type': 'image/png' },
    });
  }
  return new Response('Not Found', { status: 404 });
}) as unknown as typeof fetch;

const runAsyncEmbeddingChecks = async () => {
  const embedded = await embedDocumentImagesForOrders(
    [SAMPLE_ORDER],
    SAMPLE_PRODUCTS,
    LIVE_SETTINGS,
    { fetcher: mockFetcher, bypassCache: true, origin: 'https://kenaxbd.com' }
  );

  assert.ok(embedded.logoDataUri?.startsWith('data:image/png;base64,'), 'Store logo must embed as base64 data URI');
  assert.ok(
    embedded.itemImages['KB-404412::0']?.startsWith('data:image/png;base64,'),
    'Product 1 thumbnail must embed as base64 data URI'
  );
  assert.equal(embedded.itemImages['KB-404412::1'], undefined, 'Missing/broken product 2 image must cleanly settle as absent');

  const embeddedInvoiceHtml = buildOrderInvoiceStandaloneHtml({
    order: SAMPLE_ORDER,
    settings: LIVE_SETTINGS,
    products: SAMPLE_PRODUCTS,
    language: 'bn',
    embeddedImages: embedded,
  });

  assert.ok(embeddedInvoiceHtml.includes('src="data:image/png;base64,'), 'Rendered invoice must contain embedded base64 data URI');
  assert.ok(!embeddedInvoiceHtml.includes('https://cdn.kenaxbd.com/panjabi.jpg'), 'Rendered invoice must use embedded base64 URI instead of raw remote URL');
  assert.ok(embeddedInvoiceHtml.includes('kx-pdf-thumb-placeholder'), 'Failed/missing image must render KenaX BD logo mark placeholder');

  console.log(
    '✅ ALL PREMIUM PDF & 4-DOCUMENT SUITE ASSERTIONS PASSED (Base64 Image Embedding, Variant Priority, KenaX Logo Placeholder, Invoice, Order Receipt, Packing Slip, Shipping Label A6, Thermal 80mm, COD & Advance Receipts, Accounting, BN/EN)'
  );
};

await runAsyncEmbeddingChecks();

