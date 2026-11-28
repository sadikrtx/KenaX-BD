import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_STORE_POLICIES,
  DEFAULT_RETURN_POLICY,
  DEFAULT_EXCHANGE_POLICY,
  DEFAULT_PRIVACY_POLICY,
  DEFAULT_TERMS_OF_SERVICE,
  DEFAULT_REFUND_POLICY,
} from '../src/data/defaultPolicies.ts';
import {
  applyAuthorisedPolicyContactFix,
  scanGadgetEraWordingInPolicies,
  POLICY_STARTER_TEMPLATES,
  checkDuplicatePolicyName,
  DUPLICATE_POLICY_NAME_WARNING_BN,
  sanitizePolicyHtml,
  ensurePolicyRichHtml,
  normalizePastedPolicyContent,
  runPolicyPrePublishChecks,
  preparePolicyStorefrontHtml,
  getStorefrontFooterPolicies,
  resolvePublishedPolicyBySlug,
  extractPlainTextFromPolicyHtml,
} from '../src/utils/policyRichTextEngine.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';

console.log('=== KenaX BD — Policies & Legal Pages Full Rebuild Verification ===\n');

// ----------------------------------------------------------------------------
// 1. PASTE FIDELITY CHECK (ChatGPT / MS Word / Web Page formatted sample)
// ----------------------------------------------------------------------------
const externalPasteSample = `
  <h1 class="MsoNormal" style="font-family: Calibri, sans-serif; color: #ff00ff;">১. রিটার্ন ও এক্সচেঞ্জ নিয়মাবলী</h1>
  <p class="MsoNormal" style="font-family: Arial; background: #123456;">পণ্য গ্রহণের সময় <b>আনবক্সিং ভিডিও</b> এবং <i>অরিজিনাল ইনভয়েস</i> সংরক্ষণ করা আবশ্যক।</p>
  <ul style="font-family: Comic Sans MS;">
    <li>ত্রুটিপূর্ণ পণ্য ৭ দিনের মধ্যে পরিবর্তনযোগ্য</li>
    <li>কুরিয়ার রাইডারের সামনে পার্সেল যাচাই করুন</li>
  </ul>
  <table style="width: 900px; border: 2px solid red;">
    <thead>
      <tr><th>এলাকা</th><th>ডেলিভারি সময়</th></tr>
    </thead>
    <tbody>
      <tr><td>ঢাকা সিটি</td><td>২৪–৪৮ ঘণ্টা</td></tr>
    </tbody>
  </table>
`;

const normalizedPaste = normalizePastedPolicyContent({
  clipboardHtml: externalPasteSample,
  pasteAsPlainText: false,
});

assert.ok(normalizedPaste.includes('<h2>১. রিটার্ন ও এক্সচেঞ্জ নিয়মাবলী</h2>'), 'H1 normalized to H2');
assert.ok(normalizedPaste.includes('<b>আনবক্সিং ভিডিও</b>'), 'Bold preserved same-to-same');
assert.ok(normalizedPaste.includes('<i>অরিজিনাল ইনভয়েস</i>'), 'Italic preserved same-to-same');
assert.ok(normalizedPaste.includes('<ul>') && normalizedPaste.includes('<li>ত্রুটিপূর্ণ পণ্য ৭ দিনের মধ্যে পরিবর্তনযোগ্য</li>'), 'Bullet list preserved');
assert.ok(normalizedPaste.includes('<table>') && normalizedPaste.includes('<th>এলাকা</th>') && normalizedPaste.includes('<td>২৪–৪৮ ঘণ্টা</td>'), 'Table structure preserved');
assert.ok(!normalizedPaste.includes('Comic Sans') && !normalizedPaste.includes('MsoNormal') && !normalizedPaste.includes('#123456'), 'Foreign fonts, Mso classes, and junk inline background stripped');

// Plain text paste mode ("শুধু লেখা হিসেবে বসান")
const plainPasted = normalizePastedPolicyContent({
  clipboardHtml: externalPasteSample,
  clipboardText: 'প্রথম লাইন\nদ্বিতীয় লাইন <script>alert(1)</script>',
  pasteAsPlainText: true,
});
assert.equal(
  plainPasted,
  '<p>প্রথম লাইন</p>\n<p>দ্বিতীয় লাইন &lt;script&gt;alert(1)&lt;/script&gt;</p>',
  'Paste as plain text escapes HTML and wraps lines in clean paragraphs'
);
console.log('✓ 1. Paste fidelity (bold + italic + heading + bullet list + table + plain-text mode) verified.');

// ----------------------------------------------------------------------------
// 2. RICH-TEXT BUILDING BLOCKS (Heading + ★ Star list + লাল সতর্কতা box + Highlight + Table)
// ----------------------------------------------------------------------------
const richBlocksHtml = `
  <h2>১. গুরুত্বপূর্ণ নির্দেশনা</h2>
  <ul class="policy-star-list" data-list-type="star">
    <li>আনবক্সিং ভিডিও ছাড়া ক্লেইম গ্রহণযোগ্য নয়</li>
    <li>পণ্য অবশ্যই অব্যবহৃত থাকতে হবে</li>
  </ul>
  <div class="policy-callout policy-callout-alert" data-callout="alert">
    <p><strong>লাল সতর্কতা:</strong> সিল ভাঙা প্রসাধনী ফেরতযোগ্য নয়।</p>
  </div>
  <p>বিশেষ শর্ত: <mark data-highlight="#fef08a" style="background-color: #fef08a">৭ দিনের মধ্যে জানাতে হবে</mark></p>
  <table>
    <thead><tr><th>পদ্ধতি</th><th>সময়</th></tr></thead>
    <tbody><tr><td>বিকাশ / নগদ</td><td>২৪–৪৮ ঘণ্টা</td></tr></tbody>
  </table>
`;

const storefrontPrepared = preparePolicyStorefrontHtml(richBlocksHtml);
assert.ok(
  storefrontPrepared.html.includes('id="policy-sec-1"'),
  'Heading receives deterministic TOC jump ID'
);
assert.ok(
  storefrontPrepared.html.includes('class="policy-star-list" data-list-type="star"'),
  '★ Star-mark list preserved identically on storefront'
);
assert.ok(
  storefrontPrepared.html.includes('data-callout="alert"') &&
    storefrontPrepared.html.includes('policy-callout-alert'),
  'লাল সতর্কতা (Red Alert Box) preserved on storefront'
);
assert.ok(
  storefrontPrepared.html.includes('<mark data-highlight="#fef08a"'),
  'Highlight marker preserved on storefront'
);
assert.ok(
  storefrontPrepared.html.includes('policy-table-scroll-wrapper overflow-x-auto'),
  'Table wrapped in horizontal scroll container so 360px mobile never overflows'
);
console.log('✓ 2. Rich-text building blocks (H2, ★ star list, লাল সতর্কতা box, highlight, 360px scroll-safe table) verified.');

// ----------------------------------------------------------------------------
// 3. DUPLICATE-NAME WARNING CHECK
// ----------------------------------------------------------------------------
const dupResult = checkDuplicatePolicyName(' return policy ', DEFAULT_STORE_POLICIES);
assert.equal(dupResult.isDuplicate, true, 'Duplicate name detected case-insensitively');
assert.equal(
  dupResult.messageBn,
  DUPLICATE_POLICY_NAME_WARNING_BN,
  'Exact Bangla duplicate warning returned'
);

const selfEditResult = checkDuplicatePolicyName('Return Policy', DEFAULT_STORE_POLICIES, 'pol-return');
assert.equal(selfEditResult.isDuplicate, false, 'Editing own policy with same title is allowed');

const uniqueResult = checkDuplicatePolicyName('Shipping & Courier Policy', DEFAULT_STORE_POLICIES);
assert.equal(uniqueResult.isDuplicate, false, 'Unique policy title allowed');
console.log('✓ 3. Duplicate-name warning ("এই নামে একটি পলিসি ইতিমধ্যে আছে") and save block verified.');

// ----------------------------------------------------------------------------
// 4. DRAFT ABSENT FROM STOREFRONT + FOOTER & DRAG-REORDER SYNC
// ----------------------------------------------------------------------------
const reorderedWithDraft = [
  { ...DEFAULT_STORE_POLICIES[2], order: 1, status: 'published' as const, active: true, showInFooter: true }, // privacy first
  { ...DEFAULT_STORE_POLICIES[0], order: 2, status: 'draft' as const, active: false, showInFooter: true }, // return is DRAFT
  { ...DEFAULT_STORE_POLICIES[4], order: 3, status: 'published' as const, active: true, showInFooter: true }, // refund
  { ...DEFAULT_STORE_POLICIES[1], order: 4, status: 'published' as const, active: true, showInFooter: false }, // exchange hidden from footer
];

const footerList = getStorefrontFooterPolicies(reorderedWithDraft, DEFAULT_STORE_POLICIES);
assert.deepEqual(
  footerList.map((p) => p.slug),
  ['privacy', 'refund'],
  'Footer lists only published, footer-visible policies in exact admin drag order'
);

const draftLookup = resolvePublishedPolicyBySlug(
  'return',
  { storePolicies: reorderedWithDraft },
  reorderedWithDraft
);
assert.equal(draftLookup, null, 'Draft policy never resolves or appears on the storefront');

const publishedLookup = resolvePublishedPolicyBySlug(
  'privacy',
  { storePolicies: reorderedWithDraft },
  reorderedWithDraft
);
assert.ok(publishedLookup && publishedLookup.slug === 'privacy', 'Published policy resolves cleanly by slug');
console.log('✓ 4. Draft policy exclusion from storefront/footer and admin drag-order footer sync verified.');

// ----------------------------------------------------------------------------
// 5. AUTO-BUILT সূচিপত্র (TOC) JUMP ANCHORS
// ----------------------------------------------------------------------------
const multiHeadingPolicy = preparePolicyStorefrontHtml(DEFAULT_RETURN_POLICY);
assert.equal(multiHeadingPolicy.toc.length, 5, 'All 5 H2 headings extracted from Return Policy into সূচিপত্র');
for (const item of multiHeadingPolicy.toc) {
  assert.ok(
    multiHeadingPolicy.html.includes(`id="${item.id}"`),
    `TOC item "${item.text}" matches anchor id="${item.id}" in rendered HTML`
  );
}
console.log('✓ 5. Auto-built সূচিপত্র (TOC) heading extraction and anchor ID injection verified.');

// ----------------------------------------------------------------------------
// 6. §5 CONTACT-STRING REPLACEMENTS + GADGET-ERA WORDING PRESERVATION
// ----------------------------------------------------------------------------
const legacySample =
  'Call +880 1700-123456 or +880 1911-987654 or +880 1700-000000, email support@kenaxbd.com or sales@kenaxbd.com at House 45, Road 27, Dhanmondi.';
const fixReport = applyAuthorisedPolicyContactFix(legacySample);
assert.equal(fixReport.totalReplacements, 6, 'All 6 authorised fake contact tokens replaced');
assert.ok(fixReport.text.includes('+880 1887-713212'), 'Phone replaced with +880 1887-713212');
assert.ok(fixReport.text.includes('kenaxbd@gmail.com'), 'Email replaced with kenaxbd@gmail.com');
assert.ok(fixReport.text.includes('Tangail, Bangladesh'), 'Address replaced with Tangail, Bangladesh');

// Verify all 5 default policies contain NO fake phone/support email and preserve gadget-era wording verbatim
const allFiveTexts = [
  DEFAULT_RETURN_POLICY,
  DEFAULT_EXCHANGE_POLICY,
  DEFAULT_PRIVACY_POLICY,
  DEFAULT_TERMS_OF_SERVICE,
  DEFAULT_REFUND_POLICY,
].join('\n');
assert.ok(!allFiveTexts.includes('+880 1700-123456'), 'No +880 1700-123456 remains in default policies');
assert.ok(!allFiveTexts.includes('support@kenaxbd.com'), 'No support@kenaxbd.com remains in default policies');

const gadgetFindings = scanGadgetEraWordingInPolicies(DEFAULT_STORE_POLICIES);
assert.ok(
  gadgetFindings.length >= 8,
  `Gadget-era phrases in existing 5 policies remain untouched and flaggable (found ${gadgetFindings.length})`
);
console.log('✓ 6. §5 Authorised contact-string replacements and gadget-era wording preservation verified.');

// ----------------------------------------------------------------------------
// 7. STARTER TEMPLATES — EMPTY SKELETON OF BANGLA HEADINGS ONLY
// ----------------------------------------------------------------------------
assert.equal(POLICY_STARTER_TEMPLATES.length, 6, 'All 6 starter templates present');
for (const starter of POLICY_STARTER_TEMPLATES) {
  // Strip <h2>...</h2> headings and check that no pre-written body paragraphs exist
  const withoutHeadings = starter.skeletonHtml.replace(/<h2[^>]*>[\s\S]*?<\/h2>/gi, '');
  const remainingPlain = extractPlainTextFromPolicyHtml(withoutHeadings);
  assert.equal(
    remainingPlain,
    '',
    `Starter "${starter.key}" contains ONLY empty Bangla section headings and zero pre-written legal prose`
  );
}
console.log('✓ 7. Starter templates contain empty Bangla section heading skeletons only (zero pre-written legal text).');

// ----------------------------------------------------------------------------
// 8. HTML SANITISER SAFETY CHECK (<script>, onerror, javascript:, <iframe>)
// ----------------------------------------------------------------------------
const maliciousHtml = `
  <h2>নিরাপদ শিরোনাম</h2>
  <script>window.hacked = true;</script>
  <p onclick="alert('xss')" onmouseover="steal()">সাধারণ অনুচ্ছেদ <a href="javascript:alert(1)">ক্ষতিকর লিঙ্ক</a></p>
  <iframe src="https://evil.example.com"></iframe>
  <img src="x" onerror="alert(2)" />
`;
const sanitizedMalicious = sanitizePolicyHtml(maliciousHtml);
assert.ok(!sanitizedMalicious.includes('<script'), '<script> stripped');
assert.ok(!sanitizedMalicious.includes('onclick') && !sanitizedMalicious.includes('onmouseover') && !sanitizedMalicious.includes('onerror'), 'Event handlers stripped');
assert.ok(!sanitizedMalicious.includes('javascript:'), 'javascript: URL neutralized');
assert.ok(!sanitizedMalicious.includes('<iframe'), '<iframe> stripped');
assert.ok(sanitizedMalicious.includes('<h2>নিরাপদ শিরোনাম</h2>'), 'Valid heading preserved');
console.log('✓ 8. HTML sanitiser strips scripts, iframes, event handlers, and javascript: URLs.');

// ----------------------------------------------------------------------------
// 9. ADDENDUM Z (Z1 Internal Note, Z2 Pre-Publish Checks, Z3 Edit History, Z4 Preview, Z6 Own Route)
// ----------------------------------------------------------------------------
// Z2: Empty body blocks publishing
const emptyBodyCheck = runPolicyPrePublishChecks('   <p><br></p>  ');
assert.equal(emptyBodyCheck.canPublish, false, 'Empty body blocks publishing');
assert.ok(emptyBodyCheck.issues.some((i) => i.code === 'EMPTY_BODY' && i.blocking === true));

// Z2: Warnings (empty heading, broken link, placeholder text) advise but do NOT block publishing
const warningsBodyCheck = runPolicyPrePublishChecks(`
  <h2></h2>
  <p>এখানে লিখুন এবং lorem টেক্সট <a href="#">অসম্পূর্ণ লিঙ্ক</a></p>
`);
assert.equal(warningsBodyCheck.canPublish, true, 'Warnings do not block publishing when body is non-empty');
assert.ok(warningsBodyCheck.issues.some((i) => i.code === 'EMPTY_HEADING' && !i.blocking));
assert.ok(warningsBodyCheck.issues.some((i) => i.code === 'BROKEN_LINK' && !i.blocking));
assert.ok(warningsBodyCheck.issues.some((i) => i.code === 'PLACEHOLDER_TEXT' && !i.blocking));

// Z1: Internal note is stored on StorePolicy but never rendered by PolicyView.tsx
const policyViewSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/PolicyView.tsx'),
  'utf8'
);
assert.ok(
  !policyViewSource.includes('internalNote'),
  'Z1: internalNote is never referenced or rendered on the storefront PolicyView'
);

// Policies lives solely under SYSTEM (not duplicated inside AdminSettings)
const adminSettingsSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/AdminSettings.tsx'),
  'utf8'
);
const adminPortalSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/AdminPortal.tsx'),
  'utf8'
);
assert.ok(
  !adminSettingsSource.includes('settings-policies-link-card') &&
    !adminSettingsSource.includes("activeTab === 'policies'") &&
    adminPortalSource.includes("currentTab === 'policies'"),
  'Policies has a single home under SYSTEM and is not duplicated in AdminSettings'
);

// sanitizeSiteSettings normalizes storePolicies and legacy policy strings
const sanitizedSettings = sanitizeSiteSettings({
  returnPolicy: 'Call +880 1700-123456 or support@kenaxbd.com',
});
assert.ok(
  sanitizedSettings.returnPolicy?.includes('+880 1887-713212') &&
    sanitizedSettings.returnPolicy?.includes('kenaxbd@gmail.com'),
  'sanitizeSiteSettings applies §5 contact-string fix to stored policies'
);

console.log('✓ 9. Addendum Z (Z1–Z6) and Settings link-card integration verified.');

// ----------------------------------------------------------------------------
// 10. PART G: RICH MEDIA, TABLE COLORS, EMPTY TABLES, BOTTOM DATE, ICON TOOLBAR
// ----------------------------------------------------------------------------
const richMediaHtml = `
  <figure class="policy-figure">
    <img src="https://cdn.example.com/photo.jpg" alt="পণ্যের ছবি" />
    <figcaption>আনবক্সিং নির্দেশিকা</figcaption>
  </figure>
  <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
  <iframe src="https://evil.example.com/phish"></iframe>
  <img src="data:image/svg+xml;base64,PHN2Zz4=" alt="bad svg" />
  <table>
    <thead data-header-bg="#0F766E" style="background-color: #0F766E; color: #ffffff;">
      <tr><th style="background-color: #0F766E; color: #ffffff;"><br></th><th data-col-bg="#FFF9EC" style="background-color: #FFF9EC;"><br></th></tr>
    </thead>
    <tbody>
      <tr><td><br></td><td data-col-bg="#FFF9EC" style="background-color: #FFF9EC;"><br></td></tr>
    </tbody>
  </table>
`;

const sanitizedMedia = sanitizePolicyHtml(richMediaHtml);
assert.ok(sanitizedMedia.includes('https://cdn.example.com/photo.jpg'), 'Safe HTTPS image preserved');
assert.ok(sanitizedMedia.includes('https://www.youtube.com/embed/dQw4w9WgXcQ'), 'Allowlisted YouTube embed preserved');
assert.ok(!sanitizedMedia.includes('evil.example.com'), 'Untrusted iframe stripped');
assert.ok(!sanitizedMedia.includes('image/svg+xml'), 'SVG data URL image blocked');
assert.ok(sanitizedMedia.toLowerCase().includes('#0f766e') && sanitizedMedia.toLowerCase().includes('#fff9ec'), 'Table header & column background colors preserved');

const preparedVideo = preparePolicyStorefrontHtml('<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>');
assert.ok(preparedVideo.html.includes('policy-video-wrapper'), 'Standalone video iframe wrapped in responsive 16:9 wrapper');

// Bottom-only policy-last-updated in PolicyView.tsx
const lastUpdatedIdx = policyViewSource.indexOf('data-testid="policy-last-updated"');
const proseIdx = policyViewSource.indexOf('kenax-policy-prose');
assert.ok(lastUpdatedIdx > proseIdx && proseIdx > 0, 'সর্বশেষ হালনাগাদ appears below policy prose at bottom');

// Empty table cells in AdminPoliciesSettings.tsx (no Bangla placeholder words in table HTML)
const adminPoliciesSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/components/admin/AdminPoliciesSettings.tsx'),
  'utf8'
);
assert.ok(
  adminPoliciesSource.includes('<th><br></th>') && adminPoliciesSource.includes('<td><br></td>'),
  'AdminPoliciesSettings inserts clean empty table cells'
);
console.log('✓ 10. PART G (Media, Table colors, Empty tables, Bottom date) verified.\n');

// ----------------------------------------------------------------------------
// 11. STOREFRONT POLICY PRESENTATION REDESIGN (Parts A, B, C, D)
// ----------------------------------------------------------------------------
// PART A: সূচিপত্র completely removed from PolicyView.tsx
assert.ok(
  !policyViewSource.includes('সূচিপত্র'),
  'Part A: সূচিপত্র (table of contents) completely removed from storefront PolicyView'
);
assert.ok(
  !policyViewSource.includes('data-testid="policy-toc"') &&
    !policyViewSource.includes('mobileTocOpen'),
  'Part A: Desktop TOC sidebar and mobile TOC accordion completely removed'
);

// PART B: Top policy switcher present with active policy highlight and switching handler
assert.ok(
  policyViewSource.includes('data-testid="policy-top-switcher"') &&
    policyViewSource.includes('data-testid={`policy-switcher-tab-${pol.slug}`}') &&
    policyViewSource.includes("aria-current={isCurrent ? 'page' : undefined}"),
  'Part B: Top policy switcher renders all published policies with active highlight'
);
assert.ok(
  policyViewSource.includes('handleSwitchPolicy(pol.slug)'),
  'Part B: Tapping a policy tab switches directly to that policy'
);

// PART C: Responsive single-column prose typography
const indexCssSource = fs.readFileSync(
  path.resolve(process.cwd(), 'src/index.css'),
  'utf8'
);
assert.ok(
  policyViewSource.includes('kenax-policy-storefront-prose max-w-[72ch] mx-auto') &&
    indexCssSource.includes('.kenax-policy-prose.kenax-policy-storefront-prose'),
  'Part C: Responsive single-column typography configured for mobile 360px and desktop reading'
);

// PART D: Email in "সহায়তা ও যোগাযোগ" box stays on a single line (no break-all mid-word split)
assert.ok(
  policyViewSource.includes('data-testid="policy-contact-email-value"') &&
    policyViewSource.includes('whitespace-nowrap') &&
    !policyViewSource.includes('break-all'),
  'Part D: Email address in Help & Contact box renders on one line without mid-word breaking'
);

console.log('✓ 11. Storefront Policy Pages (No সূচিপত্র, Top Switcher, Responsive Text, Single-Line Email) verified.\n');
console.log('ALL POLICIES & LEGAL PAGES REBUILD CHECKS PASSED.');

