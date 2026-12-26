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

  // 3. Mobile-first above-the-fold: editorial photo hidden on mobile, visible on desktop split layout
  assert.ok(page.includes('hidden lg:block lg:col-span-5'), 'Editorial photo should hide on narrow mobile so form sits above the fold');
  assert.ok(page.includes('kenax_auth_lifestyle_1798301661653.jpg'), 'AuthPageView must use the generated KenaX editorial brand visual');

  // 4. Task 15 premium rebuild checks: smooth tab switch animation, logo, marigold accent, trust row, guest order password link
  assert.ok(page.includes('layoutId="auth-page-active-tab"'), 'AuthPageView must animate tab switch with layoutId');
  assert.ok(modal.includes('layoutId="auth-modal-active-tab"'), 'CustomerAuthModal must animate tab switch with layoutId');
  for (const [label, src] of [
    ['CustomerAuthModal', modal],
    ['AuthPageView', page],
  ] as const) {
    assert.ok(src.includes('AnimatePresence'), `${label} must use AnimatePresence for smooth tab/view transitions`);
    assert.ok(src.includes('KenaXLogo'), `${label} must display KenaXLogo`);
    assert.ok(src.includes('#F2A007'), `${label} must use KenaX marigold accent (#F2A007)`);
    assert.ok(src.includes('ক্যাশ অন ডেলিভারি'), `${label} must include COD trust item`);
    assert.ok(src.includes('সহজ রিটার্ন'), `${label} must include easy return trust item`);
    assert.ok(src.includes('নিরাপদ তথ্য'), `${label} must include secure data trust item`);
    assert.ok(src.includes('claimGuestAccountViaServer'), `${label} must include guest order password setup flow`);
  }

  // 5. Session bug fix checks in App.tsx: logged-in customer sees account, never login form
  const app = read('src/App.tsx');
  assert.ok(
    app.includes("localStorage.getItem(getEnvStorageKey('kenax_current_customer'))") &&
      app.includes('parsed.mobile'),
    'App.tsx must restore customer session from env-namespaced storage key and accept mobile-only customers'
  );
  assert.ok(
    app.includes("localStorage.removeItem(getEnvStorageKey('kenax_current_customer'))"),
    'App.tsx must clear env-namespaced customer session key on logout'
  );
  assert.ok(
    app.includes("navigateStorefront('customer-dashboard', { replace: true })"),
    'App.tsx must redirect logged-in customers away from auth/login/register to customer-dashboard'
  );
  assert.ok(
    /\(currentView === 'auth' \|\| currentView === 'login' \|\| currentView === 'register'\)\s*&&\s*\(\s*currentCustomer\s*\?\s*\(\s*<CustomerDashboard/.test(
      app
    ),
    'App.tsx must render CustomerDashboard immediately when a logged-in user hits auth/login/register'
  );
  assert.ok(
    app.includes('{isCustomerAuthOpen && !currentCustomer && ('),
    'App.tsx must not open CustomerAuthModal for an already logged-in customer'
  );

  console.log('✓ ALL CUSTOMER AUTH PREMIUM UI & SESSION FIX CHECKS PASSED');
}

runChecks();
