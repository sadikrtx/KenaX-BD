import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_EMAIL_TEMPLATES,
  DEFAULT_GMAIL_SETTINGS,
  renderEmailTemplate,
} from '../src/lib/emailService.ts';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function run() {
  console.log('Running Parts 1–6 Rebuild Verification Suite...');

  // PART 1: Delivery Charges Locked by Default + Dirty Navigation Guard
  const setupPage = read('src/components/admin/AdminCourierLogisticsSettings.tsx');
  const deliveryPage = read('src/components/admin/AdminDelivery.tsx');
  const khataPage = read('src/components/admin/AdminCourierKhata.tsx');
  const adminPortal = read('src/components/AdminPortal.tsx');

  assert.equal(setupPage.includes('এডিট'), true, 'Setup page has এডিট unlock buttons');
  assert.equal(setupPage.includes('সেভ'), true, 'Setup page has সেভ button');
  assert.equal(setupPage.includes('বাতিল'), true, 'Setup page has বাতিল button');
  assert.equal(setupPage.includes('onDirtyStateChange'), true, 'Setup page reports dirty state');
  assert.equal(setupPage.includes('beforeunload'), true, 'Setup page guards beforeunload');
  assert.equal(deliveryPage.includes('onDirtyStateChange'), true, 'Delivery page forwards dirty state');
  assert.equal(adminPortal.includes('isCourierSettingsDirty'), true, 'AdminPortal tracks dirty courier settings');
  assert.equal(
    adminPortal.includes('পরিবর্তন সেভ করা হয়নি — রেখে যাবেন?'),
    true,
    'AdminPortal shows Bangla unsaved changes dialog'
  );
  assert.equal(adminPortal.includes('থাকুন') && adminPortal.includes('ছেড়ে যান'), true);

  // PART 2: Courier Zone-Rate Responsive Grid + Loss Badge Preserved
  assert.equal(setupPage.includes('xl:grid-cols-2'), true, 'Courier cards use xl:grid-cols-2');
  assert.equal(setupPage.includes('এই জোনে লোকসান'), true, 'Loss warning badge preserved');
  assert.equal(setupPage.includes('Integration-এ যান'), true, 'Integration link preserved');

  // PART 3: Parcel Tracking Clean Table + চার্জ Column + Mobile Overflow Menu
  assert.equal(deliveryPage.includes('পার্সেল ট্র্যাকিং'), true);
  assert.equal(deliveryPage.includes('>চার্জ<'), true, 'Desktop table includes চার্জ column');
  assert.equal(deliveryPage.includes('চার্জ: ৳'), true, 'Mobile cards display চার্জ chip');
  assert.equal(deliveryPage.includes('openActionMenuId'), true, 'Mobile cards use compact ⋯ action menu');
  assert.equal(deliveryPage.includes('লজিস্টিকস'), true);
  assert.equal(deliveryPage.includes('লেবেল'), true);
  assert.equal(deliveryPage.includes('বিস্তারিত'), true);

  // PART 4: Courier Khata Clean Bangla + Zero Dev Codes + 4 KPI + আদায় + Custom Due Range + Invoice Upload
  assert.equal(/\(D\d+[a-z]*\)/i.test(khataPage), false, 'Zero (D...) dev tags anywhere in AdminCourierKhata');
  assert.equal(khataPage.includes('হাতে পাবো'), true);
  assert.equal(khataPage.includes('মোট আদায়'), true);
  assert.equal(khataPage.includes('কুরিয়ার চার্জ'), true);
  assert.equal(khataPage.includes('মোট পাওনা'), true);
  assert.equal(khataPage.includes('আদায়'), true, 'One-click collect uses আদায় label');
  assert.equal(khataPage.includes('customDueMode'), true, 'Custom due range filter implemented');
  assert.equal(khataPage.includes('কাস্টম'), true, 'Custom due range button present');
  assert.equal(khataPage.includes('saveCourierInvoiceToDB'), true, 'Invoice upload wired to Firestore');
  assert.equal(khataPage.includes('resolveCourierInvoiceDataUrl'), true, 'Invoice view/download resolution wired');
  assert.equal(khataPage.includes('deleteCourierInvoiceFromDB'), true, 'Invoice delete wired');
  assert.equal(khataPage.includes('onDirtyStateChange'), true, 'Khata courier zone rates guard dirty state');

  const rules = read('firestore.rules');
  assert.equal(rules.includes('match /courierInvoices/{invoiceId}'), true, 'Firestore rules protect courierInvoices');
  assert.equal(rules.includes('match /preview_courierInvoices/{invoiceId}'), true, 'Firestore rules protect preview_courierInvoices');

  // PART 5: Gmail Alerts Minimal Cards + Create New + Mobile Full-Screen Editor + Contrast Email Footer
  const gmailPage = read('src/components/admin/AdminGmailAlerts.tsx');
  assert.equal(gmailPage.includes('+ নতুন টেমপ্লেট'), true, 'New template creation button exists');
  assert.equal(gmailPage.includes('handleCreateTemplate'), true, 'New template creation handler exists');
  assert.equal(gmailPage.includes('fixed inset-0 z-50 bg-[#FFF9EC]'), true, 'Mobile full-screen editor sheet exists');
  assert.equal(gmailPage.includes('অতিরিক্ত অপশন'), true, 'Collapsible advanced options toggle exists');
  assert.equal(gmailPage.includes('Live Engine Active'), false);
  assert.equal(gmailPage.includes('Primary Inbox Deliverability'), false);
  assert.equal(gmailPage.includes('SMTP & Notifications'), false);

  const rendered = renderEmailTemplate(
    DEFAULT_EMAIL_TEMPLATES.user_order_placed,
    DEFAULT_EMAIL_TEMPLATES.user_order_placed.sampleData || {},
    DEFAULT_GMAIL_SETTINGS
  );
  assert.equal(rendered.html.includes('#FFF9EC'), true, 'Email footer uses Warm Ivory background');
  assert.equal(rendered.html.includes('#F2A007'), true, 'Email footer uses Marigold border');
  assert.equal(rendered.html.includes('#0F766E'), true, 'Email footer uses Deep Teal high contrast');
  assert.equal(/telegram|t\.me/i.test(rendered.html), false, 'Zero telegram promo in rendered HTML');

  // PART 6: Reviews Moderation + Manual Review Addition + Honesty Rule
  const reviewsPage = read('src/components/admin/AdminReviews.tsx');
  const productView = read('src/components/ProductPageView.tsx');
  const customerPerf = read('src/components/admin/customers/CustomerPerformancePage.tsx');
  const productPerf = read('src/components/admin/products/ProductPerformancePage.tsx');

  assert.equal(reviewsPage.includes('onAddDemoReview'), true, 'AdminReviews receives and uses onAddDemoReview');
  assert.equal(reviewsPage.includes('+ রিভিউ যোগ করুন'), true, 'Manual add review button exists');
  assert.equal(reviewsPage.includes("source: 'admin_manual'"), true, 'Sets admin_manual source');
  assert.equal(reviewsPage.includes('isAdminAdded: true'), true, 'Sets isAdminAdded flag');
  assert.equal(reviewsPage.includes('verifiedPurchase: false'), true, 'Never marks admin-added review as verifiedPurchase');
  assert.equal(reviewsPage.includes('অ্যাডমিন যোগ করেছেন'), true, 'Shows অ্যাডমিন যোগ করেছেন badge in AdminReviews');

  assert.equal(productView.includes("|| 'Verified Buyer'"), false, 'ProductPageView no longer falls back to Verified Buyer');
  assert.equal(productView.includes("|| 'ক্রেতা'"), true, 'ProductPageView falls back to ক্রেতা');
  assert.equal(productView.includes("!r.isAdminAdded &&") && productView.includes("r.source !== 'admin_manual'"), true);
  assert.equal(customerPerf.includes("!rev.isAdminAdded && rev.source !== 'admin_manual'"), true);
  assert.equal(productPerf.includes("!rev.isAdminAdded && rev.source !== 'admin_manual'"), true);

  console.log('ALL PARTS 1–6 REBUILD VERIFICATION TESTS PASSED.');
}

run();
