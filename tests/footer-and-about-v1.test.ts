import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_STORE_TAGLINE_SEED,
  extractStoreProfileFacts,
  resolveOurStoryContent,
  resolveStoreTrustPoints,
} from '../src/lib/storeProfileAboutHelpers';
import { resolveStoreSocialLinks } from '../src/components/OfficialSocialIcons';
import { normalizePastedPolicyContent } from '../src/utils/policyRichTextEngine';

const readSrc = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');

console.log('Running Footer V1 & About Us V1 verification suite...');

// =========================================================================
// 1. Official Social Icons: exact 6 brands, empty/invalid links omitted
// =========================================================================
{
  const socialSource = readSrc('src/components/OfficialSocialIcons.tsx');
  assert.ok(socialSource.includes('#1877F2'), 'Facebook official brand color present');
  assert.ok(socialSource.includes('#E4405F'), 'Instagram official brand color present');
  assert.ok(socialSource.includes('#25D366'), 'WhatsApp official brand color present');
  assert.ok(socialSource.includes('#FF0000'), 'YouTube official brand color present');
  assert.ok(socialSource.includes('#000000'), 'TikTok official brand color present');
  assert.ok(socialSource.includes('#0084FF'), 'Messenger official brand color present');

  // Empty settings => zero icons
  const emptyLinks = resolveStoreSocialLinks({});
  assert.equal(emptyLinks.length, 0, 'Empty Store Profile should yield 0 social icons');

  // Placeholder "#" or blank strings must be omitted
  const hashLinks = resolveStoreSocialLinks({
    facebookUrl: '#',
    instagramUrl: '   ',
    youtubeUrl: '#top',
    tiktokUrl: '',
    messengerLink: '#',
    whatsappNumber: '',
  });
  assert.equal(hashLinks.length, 0, 'Hash or whitespace URLs must be omitted');

  // Valid Store Profile links resolve cleanly
  const populatedLinks = resolveStoreSocialLinks({
    facebookUrl: 'https://facebook.com/kenaxbd',
    instagramUrl: 'instagram.com/kenaxbd',
    whatsappNumber: '01719143897',
    youtubeUrl: 'https://youtube.com/@kenaxbd',
    tiktokUrl: 'https://tiktok.com/@kenaxbd',
    messengerLink: 'https://m.me/kenaxbd',
  });
  assert.equal(populatedLinks.length, 6, 'All 6 populated social links should resolve');
  assert.deepEqual(
    populatedLinks.map((l) => l.id),
    ['facebook', 'instagram', 'whatsapp', 'messenger', 'youtube', 'tiktok']
  );
  assert.equal(populatedLinks.find((l) => l.id === 'whatsapp')?.href, 'https://wa.me/8801719143897');
  assert.equal(populatedLinks.find((l) => l.id === 'instagram')?.href, 'https://instagram.com/kenaxbd');
}

// =========================================================================
// 2. Footer V1 structure: Store Profile facts, no payment/delivery text lines, 2x2 mobile grid
// =========================================================================
{
  const footerSource = readSrc('src/components/Footer.tsx');

  // No old letter-in-a-circle text chips or hardcoded generic social homepages
  assert.ok(!footerSource.includes("label: 'FB'"), 'Old FB letter chip removed');
  assert.ok(!footerSource.includes("label: 'IG'"), 'Old IG letter chip removed');
  assert.ok(!footerSource.includes('https://facebook.com'), 'Hardcoded facebook.com fallback removed');
  assert.ok(!footerSource.includes('https://instagram.com'), 'Hardcoded instagram.com fallback removed');
  assert.ok(!footerSource.includes('https://youtube.com'), 'Hardcoded youtube.com fallback removed');

  // Deleted written payment & delivery text lines
  assert.ok(!footerSource.includes('পেমেন্ট: Cash on Delivery'), 'Written payment text line removed');
  assert.ok(!footerSource.includes('ডেলিভারি: Steadfast'), 'Written delivery text line removed');
  assert.ok(!footerSource.includes('Steadfast · Pathao · Sundarban'), 'Courier text line removed');

  // Kept icon/mark payment row
  assert.ok(footerSource.includes('FooterPaymentMarks'), 'FooterPaymentMarks icon row present');
  const paymentMarksSource = readSrc('src/components/FooterPaymentMarks.tsx');
  assert.ok(paymentMarksSource.includes('bKash'), 'bKash mark present');
  assert.ok(paymentMarksSource.includes('Nagad'), 'Nagad mark present');
  assert.ok(paymentMarksSource.includes('Rocket'), 'Rocket mark present');
  assert.ok(paymentMarksSource.includes('COD') || paymentMarksSource.includes('ক্যাশ অন ডেলিভারি'), 'COD chip present');

  // Mobile 2x2 link columns grid + all 4 link groups
  assert.ok(footerSource.includes('grid-cols-2 lg:grid-cols-4'), 'Mobile 2x2 link grid present');
  assert.ok(footerSource.includes('গুরুত্বপূর্ণ লিংক'), 'Group 1 heading present');
  assert.ok(footerSource.includes('ক্যাটাগরি'), 'Group 2 heading present');
  assert.ok(footerSource.includes('নীতিমালা'), 'Group 3 heading present');
  assert.ok(footerSource.includes('সহায়তা'), 'Group 4 heading present');

  // Preserves data-testid for policies regression test
  assert.ok(footerSource.includes('data-testid="footer-policies-list"'), 'Footer policies testid preserved');

  // Store Profile facts extraction invents zero facts when empty
  const emptyFacts = extractStoreProfileFacts({});
  assert.equal(emptyFacts.address, '');
  assert.deepEqual(emptyFacts.phones, []);
  assert.deepEqual(emptyFacts.emails, []);
  assert.equal(emptyFacts.whatsappNumber, '');
  assert.equal(emptyFacts.openingHours, '');
  assert.equal(emptyFacts.footerNote, '');

  // Store Profile facts pull real fields accurately
  const realFacts = extractStoreProfileFacts({
    siteName: 'KenaX BD',
    address: 'ধানমন্ডি, ঢাকা',
    phone: '01719143897',
    helplines: ['01719143897', '01911000000'],
    whatsappNumber: '01719143897',
    email: 'support@kenaxbd.com',
    officialEmails: ['support@kenaxbd.com', 'sales@kenaxbd.com'],
    supportHours: 'সকাল ৯টা – রাত ১০টা',
    footerNote: 'আমাদের অফিশিয়াল স্টোর',
    copyrightText: '© ২০২৬ KenaX BD',
  });
  assert.equal(realFacts.address, 'ধানমন্ডি, ঢাকা');
  assert.deepEqual(realFacts.phones, ['01719143897', '01911000000']);
  assert.deepEqual(realFacts.emails, ['support@kenaxbd.com', 'sales@kenaxbd.com']);
  assert.equal(realFacts.whatsappHref, 'https://wa.me/8801719143897');
  assert.equal(realFacts.openingHours, 'সকাল ৯টা – রাত ১০টা');
  assert.equal(realFacts.footerNote, 'আমাদের অফিশিয়াল স্টোর');
  assert.equal(realFacts.copyrightText, '© ২০২৬ KenaX BD');
}

// =========================================================================
// 3. About Us V1: Single editable "আমাদের গল্প" source, seed-only, zero invented facts
// =========================================================================
{
  // Empty ourStory seeds ONLY with tagline (or DEFAULT_STORE_TAGLINE_SEED)
  const seeded = resolveOurStoryContent({});
  assert.equal(seeded.plainText, DEFAULT_STORE_TAGLINE_SEED);
  assert.equal(seeded.isSeedOnly, true);
  assert.equal(seeded.isLongerThanFooter, false);

  // Longer rich story truncates cleanly for footer and flags isLongerThanFooter
  const longHtml =
    '<h3>আমাদের যাত্রা</h3><p>আমরা প্রতিটি পণ্য যাচাই করে গ্রাহকের হাতে পৌঁছে দিই। ' +
    'নিত্যপ্রয়োজনীয় গ্যাজেট, লাইফস্টাইল ও ফ্যাশন পণ্যে সঠিক মান নিশ্চিত করাই আমাদের লক্ষ্য। ' +
    'সারা বাংলাদেশের যেকোনো প্রান্তে দ্রুত ও নিরাপদ ডেলিভারি দিয়ে থাকি। ' +
    'ক্রেতার সন্তুষ্টি এবং নির্ভরযোগ্য সাপোর্ট আমাদের প্রথম অগ্রাধিকার।</p>' +
    '<ul><li><strong>আসল পণ্য</strong> নিশ্চয়তা</li><li>দ্রুত ডেলিভারি</li></ul>';
  const resolved = resolveOurStoryContent({ ourStory: longHtml });
  assert.equal(resolved.isSeedOnly, false);
  assert.equal(resolved.isLongerThanFooter, true);
  assert.ok(resolved.footerExcerpt.endsWith('…'), 'Long story footer excerpt ends with ellipsis');
  assert.ok(resolved.html.includes('<h3>আমাদের যাত্রা</h3>'), 'Sub-headings preserved');
  assert.ok(resolved.html.includes('<strong>আসল পণ্য</strong>'), 'Bold formatting preserved');
  assert.ok(resolved.html.includes('<ul>'), 'Lists preserved');

  // Paste fidelity engine preserves bold, headings, and lists cleanly
  const pasted = normalizePastedPolicyContent({
    clipboardHtml: '<h2>শিরোনাম</h2><p style="color:red"><strong>গুরুত্বপূর্ণ</strong> তথ্য</p><ul><li>আইটেম ১</li><li>আইটেম ২</li></ul>',
    clipboardText: '',
  });
  assert.ok(pasted.includes('<strong>গুরুত্বপূর্ণ</strong>'), 'Paste keeps bold');
  assert.ok(pasted.includes('<ul>') && pasted.includes('<li>আইটেম ১</li>'), 'Paste keeps lists');
  assert.ok(!pasted.includes('style='), 'Paste strips noisy inline styles');

  // Trust points gate on COD & published return/exchange policy
  const pointsWithAll = resolveStoreTrustPoints({
    enableCod: true,
    nationwideDeliveryText: 'ঢাকায় ২৪-৪৮ ঘণ্টা, সারা দেশে ৩-৫ দিন।',
    storePolicies: [
      { id: 'terms', slug: 'terms', title: 'শর্তাবলী', content: '<p>আসল পণ্য</p>', status: 'published', active: true, showInFooter: true, order: 1, updatedAt: '2026-01-01' },
      { id: 'return', slug: 'return', title: 'রিটার্ন নীতিমালা', content: '<p>৭ দিনের মধ্যে রিটার্ন</p>', status: 'published', active: true, showInFooter: true, order: 2, updatedAt: '2026-01-01' },
      { id: 'exchange', slug: 'exchange', title: 'এক্সচেঞ্জ নীতিমালা', content: '<p>সহজ এক্সচেঞ্জ</p>', status: 'published', active: true, showInFooter: true, order: 3, updatedAt: '2026-01-01' },
    ],
  });
  assert.equal(pointsWithAll.length, 4, '4 verified trust points when COD + Terms + Return + Exchange are active');
  assert.equal(pointsWithAll.find((p) => p.key === 'return_exchange')?.titleBn, 'সহজ রিটার্ন ও এক্সচেঞ্জ');
  assert.equal(pointsWithAll.find((p) => p.key === 'nationwide')?.descriptionBn, 'ঢাকায় ২৪-৪৮ ঘণ্টা, সারা দেশে ৩-৫ দিন।');

  // If COD disabled and only Return policy is published (not Exchange)
  const pointsReturnOnlyNoCod = resolveStoreTrustPoints({
    enableCod: false,
    storePolicies: [
      { id: 'return', slug: 'return', title: 'রিটার্ন নীতিমালা', content: '<p>রিটার্ন সুবিধা</p>', status: 'published', active: true, showInFooter: true, order: 1, updatedAt: '2026-01-01' },
      { id: 'exchange', slug: 'exchange', title: 'এক্সচেঞ্জ নীতিমালা', content: '<p>খসড়া</p>', status: 'draft', active: false, showInFooter: true, order: 2, updatedAt: '2026-01-01' },
    ],
  });
  assert.equal(pointsReturnOnlyNoCod.some((p) => p.key === 'cod'), false, 'COD omitted when enableCod is false');
  assert.equal(pointsReturnOnlyNoCod.find((p) => p.key === 'return_exchange')?.titleBn, 'সহজ রিটার্ন');

  // Owner-editable aboutTrustLines override works
  const pointsWithOverride = resolveStoreTrustPoints({
    aboutTrustLines: { authentic: 'প্রতিটি পণ্য যাচাইকৃত।' },
  });
  assert.equal(pointsWithOverride.find((p) => p.key === 'authentic')?.descriptionBn, 'প্রতিটি পণ্য যাচাইকৃত।');

  // AboutView contains zero fabricated facts (no 2024 / ২০২৪ / fake Dhaka studio copy)
  const aboutSource = readSrc('src/components/AboutView.tsx');
  assert.ok(!aboutSource.includes('২০২৪'), 'No invented founding year (২০২৪) in AboutView');
  assert.ok(!aboutSource.includes('2024'), 'No invented founding year (2024) in AboutView');
  assert.ok(!aboutSource.includes('ঢাকার নিজস্ব স্টুডিও'), 'No invented Dhaka studio text in AboutView');
  assert.ok(aboutSource.includes('আমাদের গল্প'), 'Our Story section heading present');
  assert.ok(aboutSource.includes('কেন '), 'Why buy section heading present');
  assert.ok(aboutSource.includes('আমরা যা বিক্রি করি'), 'What we sell section heading present');
  assert.ok(aboutSource.includes('OfficialSocialIcons'), 'OfficialSocialIcons reused in AboutView contact band');

  // AdminSettings Store Profile has "আমাদের গল্প" field and StoryRichTextEditor
  const adminSettingsSource = readSrc('src/components/admin/AdminSettings.tsx');
  assert.ok(adminSettingsSource.includes('StoryRichTextEditor'), 'StoryRichTextEditor wired into AdminSettings Store Profile');
  assert.ok(adminSettingsSource.includes('আমাদের গল্প (Our Story)'), 'Our Story label present in Store Profile');
  assert.ok(adminSettingsSource.includes('facebookUrl'), 'facebookUrl editable in Store Profile');
  assert.ok(adminSettingsSource.includes('tiktokUrl'), 'tiktokUrl editable in Store Profile');
  assert.ok(adminSettingsSource.includes('footerNote'), 'footerNote editable in Store Profile');
}

console.log('ALL FOOTER V1 & ABOUT US V1 ASSERTIONS PASSED!');
