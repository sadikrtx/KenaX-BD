import assert from 'node:assert/strict';
import {
  AUTHORIZED_STORE_PROFILE_DEFAULTS,
  sanitizeAuthorizedStoreIdentity,
  validateStoreBDPhone,
  buildStoreWaMeLink,
  validateStoreEmail,
  normalizeAndValidateSocialLink,
  evaluateAnnouncementBar,
  DEFAULT_WEEKLY_HOURS,
  evaluateStoreOpenStatus,
  computeStoreProfileMissingFields,
  composeStoreInfoCopyText,
  generateContactQrMatrix,
} from '../src/utils/storeProfileEngine';
import { INITIAL_WEBSITE_SETTINGS } from '../src/data/initialSettings';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings';
import { getStoreContactInfo } from '../src/utils/storefrontHelpers';
import { extractStoreProfileFacts } from '../src/lib/storeProfileAboutHelpers';
import { getStoreBranding } from '../src/utils/orderPrintLayouts';

console.log('Running Store Profile Rebuild (Prompt C v4 + Addendums W, X, Y) verification suite...');

// 1. §3 THE IDENTITY FIX — Authorized real KenaX BD values and fake template scrub
{
  assert.equal(INITIAL_WEBSITE_SETTINGS.phone, '+880 1887-713212');
  assert.equal(INITIAL_WEBSITE_SETTINGS.email, 'kenaxbd@gmail.com');
  assert.equal(INITIAL_WEBSITE_SETTINGS.address, 'Tangail, Bangladesh');
  assert.equal(INITIAL_WEBSITE_SETTINGS.whatsappNumber, '01887713212');
  assert.ok(
    INITIAL_WEBSITE_SETTINGS.announcementBarText.includes('+880 1887-713212'),
    'Announcement bar text must align hotline to +880 1887-713212'
  );

  // Legacy fake values in stored records must be automatically upgraded
  const legacyDirty = sanitizeAuthorizedStoreIdentity({
    phone: '+880 1700-123456',
    secondaryPhone: '+880 1911-987654',
    whatsappNumber: '+880 1700-000000',
    email: 'support@kenaxbd.com',
    address: 'House 45, Road 27, Dhanmondi, Dhaka',
    helplines: ['+880 1700-123456', '+880 1911-987654'],
    officialEmails: ['support@kenaxbd.com', 'sales@kenaxbd.com'],
    announcementBarText: 'সাপোর্ট: +880 1700-123456 | House 12, Road 27, Dhanmondi',
  });

  assert.equal(legacyDirty.phone, '+880 1887-713212');
  assert.equal(legacyDirty.secondaryPhone, '');
  assert.equal(legacyDirty.whatsappNumber, '01887713212');
  assert.equal(legacyDirty.email, 'kenaxbd@gmail.com');
  assert.equal(legacyDirty.address, 'Tangail, Bangladesh');
  assert.deepEqual(legacyDirty.helplines, ['+880 1887-713212']);
  assert.deepEqual(legacyDirty.officialEmails, ['kenaxbd@gmail.com']);
  assert.ok(!legacyDirty.announcementBarText?.includes('1700-123456'));
  assert.ok(!legacyDirty.announcementBarText?.includes('Road 27, Dhanmondi'));
  console.log('✓ §3 Identity Fix & legacy template scrubbing passed');
}

// 2. §2 & W4 — Bangladeshi phone validation, wa.me live link, and email validation
{
  const validLocal = validateStoreBDPhone('01887713212', true);
  assert.equal(validLocal.valid, true);
  assert.equal(validLocal.localDigits, '01887713212');
  assert.equal(validLocal.formattedDisplay, '+880 1887-713212');

  const validIntl = validateStoreBDPhone('+880 1712-345678', true);
  assert.equal(validIntl.valid, true);
  assert.equal(validIntl.localDigits, '01712345678');

  const invalidPrefix = validateStoreBDPhone('01112345678', true);
  assert.equal(invalidPrefix.valid, false);
  assert.ok((invalidPrefix.errorBn || '').length > 0);

  const invalidLength = validateStoreBDPhone('0188771', true);
  assert.equal(invalidLength.valid, false);
  assert.ok((invalidLength.errorBn || '').length > 0);

  assert.equal(buildStoreWaMeLink('01887713212'), 'https://wa.me/8801887713212');
  assert.equal(buildStoreWaMeLink('+880 1887-713212'), 'https://wa.me/8801887713212');
  assert.equal(buildStoreWaMeLink('invalid'), '');

  assert.equal(validateStoreEmail('kenaxbd@gmail.com', true).valid, true);
  assert.equal(validateStoreEmail('not-an-email', true).valid, false);
  console.log('✓ §2 & W4 Phone, WhatsApp wa.me link, and Email validation passed');
}

// 3. Addendum Y4 — Social link auto-fix and validation
{
  // Empty social field hides icon (valid: true, normalizedUrl: '')
  const emptyFb = normalizeAndValidateSocialLink('facebook', '');
  assert.equal(emptyFb.valid, true);
  assert.equal(emptyFb.normalizedUrl, '');

  // Partial handle / page name -> full canonical URL
  const fbHandle = normalizeAndValidateSocialLink('facebook', '@kenaxbd');
  assert.equal(fbHandle.valid, true);
  assert.equal(fbHandle.normalizedUrl, 'https://www.facebook.com/kenaxbd');
  assert.equal(fbHandle.wasAutoFixed, true);

  const msgPage = normalizeAndValidateSocialLink('messenger', 'kenaxbd');
  assert.equal(msgPage.valid, true);
  assert.equal(msgPage.normalizedUrl, 'https://m.me/kenaxbd');
  assert.equal(msgPage.wasAutoFixed, true);

  const ytHandle = normalizeAndValidateSocialLink('youtube', '@kenaxbd');
  assert.equal(ytHandle.valid, true);
  assert.equal(ytHandle.normalizedUrl, 'https://www.youtube.com/@kenaxbd');
  assert.equal(ytHandle.wasAutoFixed, true);

  const ttHandle = normalizeAndValidateSocialLink('tiktok', 'kenaxbd');
  assert.equal(ttHandle.valid, true);
  assert.equal(ttHandle.normalizedUrl, 'https://www.tiktok.com/@kenaxbd');
  assert.equal(ttHandle.wasAutoFixed, true);

  const igNoProto = normalizeAndValidateSocialLink('instagram', 'instagram.com/kenaxbd');
  assert.equal(igNoProto.valid, true);
  assert.equal(igNoProto.normalizedUrl, 'https://instagram.com/kenaxbd');
  assert.equal(igNoProto.wasAutoFixed, true);

  // Wrong domain or broken value flagged in Bangla
  const wrongDomain = normalizeAndValidateSocialLink('facebook', 'https://example.com/page');
  assert.equal(wrongDomain.valid, false);
  assert.ok((wrongDomain.errorBn || '').includes('Facebook'));
  console.log('✓ Addendum Y4 Social Auto-Fix & validation passed');
}

// 4. Addendum Y2 & W2 — Announcement bar style (সাধারণ vs জরুরি) and optional schedule
{
  const normalBar = evaluateAnnouncementBar({
    announcementBarText: 'ঈদ সেল চলছে!',
    announcementBarEnabled: true,
    announcementBarStyle: 'normal',
  });
  assert.equal(normalBar.visible, true);
  assert.equal(normalBar.style, 'normal');

  const urgentBar = evaluateAnnouncementBar({
    announcementBarText: 'জরুরি নোটিশ: আজ কুরিয়ার বন্ধ থাকবে',
    announcementBarEnabled: true,
    announcementBarStyle: 'urgent',
  });
  assert.equal(urgentBar.visible, true);
  assert.equal(urgentBar.style, 'urgent');

  const futureTime = new Date(Date.now() + 3600_000).toISOString();
  const scheduledFuture = evaluateAnnouncementBar({
    announcementBarText: 'আগামীকাল শুরু',
    announcementBarEnabled: true,
    announcementStartAt: futureTime,
  });
  assert.equal(scheduledFuture.visible, false);
  console.log('✓ Addendum Y2 Announcement bar style & schedule passed');
}

// 5. Addendum X1 — Opening hours live "এখন খোলা আছে" / "এখন বন্ধ" calculation
{
  // Test at 14:00 (2:00 PM) -> inside default 09:00-22:00
  const openAt2pm = new Date('2026-11-25T14:00:00');
  const openRes = evaluateStoreOpenStatus(DEFAULT_WEEKLY_HOURS, openAt2pm);
  assert.equal(openRes.isOpenNow, true);
  assert.equal(openRes.statusLabelBn, 'এখন খোলা আছে');

  // Test at 23:30 (11:30 PM) -> outside default 09:00-22:00
  const closedAt1130pm = new Date('2026-11-25T23:30:00');
  const closedRes = evaluateStoreOpenStatus(DEFAULT_WEEKLY_HOURS, closedAt1130pm);
  assert.equal(closedRes.isOpenNow, false);
  assert.equal(closedRes.statusLabelBn, 'এখন বন্ধ');
  console.log('✓ Addendum X1 Opening hours live status calculation passed');
}

// 6. Addendum X2 — Named-missing completeness line (NO percentage figure)
{
  const partialMissing = computeStoreProfileMissingFields({
    ...AUTHORIZED_STORE_PROFILE_DEFAULTS,
    customLogo: '',
    youtubeUrl: '',
    tiktokUrl: '',
  });
  assert.ok(partialMissing.missingLabelsBn.includes('লোগো'));
  assert.ok(partialMissing.missingLabelsBn.includes('YouTube লিংক'));
  assert.ok(partialMissing.summaryLineBn.startsWith('বাকি আছে:'));
  assert.ok(!partialMissing.summaryLineBn.includes('%'), 'Completeness line must NEVER contain a percentage figure');

  const allComplete = computeStoreProfileMissingFields({
    ...AUTHORIZED_STORE_PROFILE_DEFAULTS,
    customLogo: 'https://kenaxbd.com/logo.png',
    facebookUrl: 'https://www.facebook.com/kenaxbd',
    messengerLink: 'https://m.me/kenaxbd',
    youtubeUrl: 'https://www.youtube.com/@kenaxbd',
    tiktokUrl: 'https://www.tiktok.com/@kenaxbd',
    instagramUrl: 'https://www.instagram.com/kenaxbd',
  });
  assert.equal(allComplete.missingLabelsBn.length, 0);
  assert.equal(allComplete.summaryLineBn, 'সব তথ্য পূরণ করা হয়েছে');
  console.log('✓ Addendum X2 Named-missing completeness line passed');
}

// 7. Addendum Y3 — One-tap copy of store info & Addendum X1 QR Contact Card
{
  const copyText = composeStoreInfoCopyText({
    ...AUTHORIZED_STORE_PROFILE_DEFAULTS,
    secondaryPhone: '+880 1712-345678',
    secondaryPhoneLabel: 'whatsapp',
  });
  assert.ok(copyText.includes('কেনা এক্স বিডি (KenaX BD)'));
  assert.ok(copyText.includes('+880 1887-713212'));
  assert.ok(copyText.includes('+880 1712-345678'));
  assert.ok(copyText.includes('https://wa.me/8801887713212'));
  assert.ok(copyText.includes('kenaxbd@gmail.com'));
  assert.ok(copyText.includes('Tangail, Bangladesh'));

  const qrResult = generateContactQrMatrix(AUTHORIZED_STORE_PROFILE_DEFAULTS);
  assert.equal(qrResult.matrix.length, 21);
  assert.equal(qrResult.matrix[0].length, 21);
  assert.ok(qrResult.vCardPayload.includes('+880 1887-713212'));
  assert.ok(qrResult.vCardPayload.includes('kenaxbd@gmail.com'));
  console.log('✓ Addendum Y3 One-Tap Copy & Addendum X1 QR Contact Card passed');
}

// 8. §4 & Addendum Y1 — Single Source of Truth across Header/Footer/Contact/About/Invoices/SEO Share Image
{
  const customSettings = sanitizeSiteSettings({
    siteNameBn: 'কেনাক্স প্রিমিয়াম',
    siteNameEn: 'KenaX Premium',
    siteName: 'KenaX Premium',
    tagline: 'বাংলাদেশের বিশ্বস্ত শপ',
    customLogo: 'https://kenaxbd.com/custom-logo.png',
    shareImageUrl: '',
    phone: '+880 1887-713212',
    secondaryPhone: '+880 1712-345678',
    primaryPhoneLabel: 'কল',
    secondaryPhoneLabel: 'WhatsApp',
    whatsappNumber: '01887713212',
    email: 'kenaxbd@gmail.com',
    address: 'Tangail, Bangladesh',
    tradeLicenceNumber: 'TRAD/TNG/2026/9988',
    showQrContactCard: true,
    footerShowBkash: true,
    footerShowNagad: true,
    footerShowCod: false,
  });

  // Addendum Y1: When shareImageUrl is blank, customLogo is used as ogImage fallback
  assert.equal(customSettings.seoSettings?.ogImage, 'https://kenaxbd.com/custom-logo.png');

  // Storefront contact info
  const contactInfo = getStoreContactInfo(customSettings);
  assert.equal(contactInfo.phone, '+880 1887-713212');
  assert.equal(contactInfo.secondaryPhone, '+880 1712-345678');
  assert.equal(contactInfo.whatsappHref, 'https://wa.me/8801887713212');
  assert.equal(contactInfo.email, 'kenaxbd@gmail.com');
  assert.equal(contactInfo.address, 'Tangail, Bangladesh');

  // About Us facts
  const aboutFacts = extractStoreProfileFacts(customSettings);
  assert.equal(aboutFacts.siteNameBn, 'কেনাক্স প্রিমিয়াম');
  assert.equal(aboutFacts.siteNameEn, 'KenaX Premium');
  assert.equal(aboutFacts.tradeLicenceNumber, 'TRAD/TNG/2026/9988');
  assert.equal(aboutFacts.showQrContactCard, true);
  assert.equal(aboutFacts.footerShowCod, false);

  // Order invoice print branding
  const printBrand = getStoreBranding(customSettings);
  assert.equal(printBrand.storeName, 'KenaX Premium');
  assert.equal(printBrand.storePhone, '+880 1887-713212');
  assert.equal(printBrand.storeEmail, 'kenaxbd@gmail.com');
  assert.equal(printBrand.storeAddress, 'Tangail, Bangladesh');
  console.log('✓ §4 Single Source of Truth & Addendum Y1 Share Image fallback passed');
}

console.log('ALL STORE PROFILE REBUILD TESTS PASSED!');
