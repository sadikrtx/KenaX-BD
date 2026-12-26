import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf-8');
}

function runChecks() {
  const modal = read('src/components/CustomerAuthModal.tsx');
  const page = read('src/components/AuthPageView.tsx');

  // 1. NO customer Google login anywhere in customer auth UI
  for (const [label, src] of [
    ['CustomerAuthModal', modal],
    ['AuthPageView', page],
  ] as const) {
    assert.ok(!/GoogleAuthProvider|signInWithPopup|গুগল দিয়ে লগইন|Continue with Google|Login with Google/i.test(src), `${label} must NOT contain customer Google login`);
    assert.ok(src.includes('noValidate'), `${label} must use noValidate for clear Bangla inline errors`);
    assert.ok(src.includes('showPassword'), `${label} must support show/hide password toggle`);
    assert.ok(src.includes('পাসওয়ার্ড দেখুন') && src.includes('পাসওয়ার্ড লুকান'), `${label} must provide Bangla aria-labels for show/hide password`);
    assert.ok(src.includes('#0F766E'), `${label} must use KenaX teal primary (#0F766E)`);
    assert.ok(src.includes('#FAF8F4'), `${label} must use warm ivory canvas (#FAF8F4)`);
    assert.ok(src.includes('h-12') && src.includes('h-[52px]'), `${label} must have mobile-first large touch targets (48px inputs / 52px CTAs)`);
    assert.ok(src.includes('w-11 h-11'), `${label} must have 44x44px hitbox on show/hide password button`);
    assert.ok(src.includes('useState(false)') && src.includes('acceptedTerms'), `${label} terms checkbox must start unchecked`);
    assert.ok(src.includes('loginCustomerViaServer') && src.includes('registerCustomerViaServer'), `${label} must keep real server auth calls`);
    assert.ok(src.includes('role="alert"'), `${label} must expose accessible alert banner for errors`);
    assert.ok(src.includes('পাসওয়ার্ড ভুল হয়েছে'), `${label} must show clear Bangla wrong-password message`);
    assert.ok(src.includes('অ্যাকাউন্ট পাওয়া যায়নি'), `${label} must show clear Bangla account-not-found message`);
    assert.ok(src.includes('আগেই অ্যাকাউন্ট খোলা আছে'), `${label} must show clear Bangla duplicate-account message`);
  }

  // 2. AuthPageView extra modals also have show/hide password and Bangla errors
  assert.ok(page.includes('showForgotPassword'), 'Forgot password modal must support show/hide password');
  assert.ok(page.includes('showClaimPassword'), 'Claim guest modal must support show/hide password');
  assert.ok(page.includes('claimGuestAccountViaServer'), 'Guest claim flow preserved');
  assert.ok(page.includes('resetCustomerPasswordViaServer'), 'Password reset flow preserved');

  // 3. Mobile-first above-the-fold: editorial photo hidden on mobile
  assert.ok(page.includes('hidden lg:block lg:col-span-5'), 'Editorial photo should hide on narrow mobile so form sits above the fold');

  console.log('✓ ALL CUSTOMER AUTH SIMPLE UI CHECKS PASSED');
}

runChecks();
