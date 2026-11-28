import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildLandingPagePreviewDeviceKey,
  buildUserViewModeKey,
  loadLandingPagePreviewDevice,
  loadUserViewMode,
  saveLandingPagePreviewDevice,
  saveUserViewMode,
} from '../src/utils/viewModePreference.ts';
import {
  getDefaultLandingPageDraft,
  sanitizeLandingPageSlugTyping,
  validateLandingPageSlug,
} from '../src/lib/landingPageHelpers.ts';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function runTests() {
  console.log('=== LANDING PAGES TABLE VIEW + EDITOR FIXES TESTS ===');

  // 1. View mode toggle defaults to 'card' and remembers choice per user
  const mem = new MemoryStorage();
  assert.equal(
    loadUserViewMode('landing-pages', 'owner@kenaxbd.com', mem),
    'card',
    'First visit must default to card view'
  );
  saveUserViewMode('landing-pages', 'table', 'owner@kenaxbd.com', mem);
  assert.equal(
    loadUserViewMode('landing-pages', 'owner@kenaxbd.com', mem),
    'table',
    'Chosen table view must be remembered per user'
  );
  assert.equal(
    loadUserViewMode('landing-pages', 'staff_other', mem),
    'card',
    'Another user still defaults to card view independently'
  );
  assert.ok(buildUserViewModeKey('landing-pages', 'owner').includes('landing-pages'));
  console.log('PASS 1: [কার্ড | টেবিল] view preference defaults to card and persists per user');

  // 2. Preview device mode defaults to 'mobile' and remembers choice per user
  assert.equal(
    loadLandingPagePreviewDevice('owner@kenaxbd.com', mem),
    'mobile',
    'Preview mode defaults to mobile on first visit'
  );
  saveLandingPagePreviewDevice('desktop', 'owner@kenaxbd.com', mem);
  assert.equal(
    loadLandingPagePreviewDevice('owner@kenaxbd.com', mem),
    'desktop',
    'Desktop preview mode must be remembered across visits'
  );
  assert.equal(
    loadLandingPagePreviewDevice('staff_other', mem),
    'mobile',
    'Preview mode is scoped per user'
  );
  assert.ok(buildLandingPagePreviewDeviceKey('owner').includes('owner'));
  console.log('PASS 2: Preview device preference (মোবাইল/ডেস্কটপ) persists per user');

  // 3. Slug typing sanitizer + uniqueness block naming the conflict
  assert.equal(sanitizeLandingPageSlugTyping('Eid-Offer-'), 'eid-offer-');
  const pageA = getDefaultLandingPageDraft({
    name: 'স্মার্ট ওয়াচ ডিল',
    slug: 'smart-watch-deal',
    productSource: 'standalone',
  });
  pageA.id = 'lp_a';
  const pageB = getDefaultLandingPageDraft({
    name: 'এয়ারবাড প্রো',
    slug: 'earbud-pro',
    productSource: 'standalone',
  });
  pageB.id = 'lp_b';

  const conflict = validateLandingPageSlug('Smart-Watch-Deal', [pageA, pageB], pageB.id);
  assert.equal(conflict.valid, false, 'Conflicting slug must block save');
  assert.equal(conflict.conflictingPageId, pageA.id);
  assert.equal(conflict.conflictingPageName, pageA.name);
  assert.ok(
    conflict.errorBn?.includes(pageA.name) && conflict.errorBn?.includes('smart-watch-deal'),
    'Conflict message must clearly name the conflicting page and slug in Bangla'
  );

  const blankCheck = validateLandingPageSlug('  ', [pageA, pageB], pageB.id);
  assert.equal(blankCheck.valid, false, 'Blank slug must not silently pass');

  const ownSave = validateLandingPageSlug('earbud-pro', [pageA, pageB], pageB.id);
  assert.equal(ownSave.valid, true, 'Saving own unchanged slug must pass');
  console.log('PASS 3: Slug uniqueness validation blocks conflicts and names conflicting page');

  // 4. Verify AdminLandingPages.tsx UI & structural contracts
  const lpSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminLandingPages.tsx'),
    'utf8'
  );

  // Header toggle
  assert.ok(lpSrc.includes("loadUserViewMode('landing-pages'"));
  assert.ok(lpSrc.includes("saveUserViewMode('landing-pages'"));
  assert.ok(lpSrc.includes('<span>কার্ড</span>') && lpSrc.includes('<span>টেবিল</span>'));

  // All 10 table columns
  for (const col of [
    'থাম্বনেইল',
    'পেজের নাম',
    'পাবলিক লিংক',
    'পণ্য',
    'অবস্থা',
    'ভিজিট',
    'অর্ডার',
    'কনভার্সন',
    'শেষ আপডেট',
    'অ্যাকশন',
  ]) {
    assert.ok(lpSrc.includes(col), `Table column "${col}" must be present`);
  }
  assert.ok(lpSrc.includes('?lp={lp.slug}'), 'Table must render ?lp= slug');
  assert.ok(lpSrc.includes('text-[13px]'), 'Table must use compact ~13px typography');
  assert.ok(lpSrc.includes('overflow-x-auto'), 'Table must scroll horizontally inside its card on 360px');

  // Table action icon tooltips
  for (const tooltip of ['সম্পাদনা', 'প্রিভিউ', 'ডুপ্লিকেট', 'মুছুন', 'লিংক কপি করুন']) {
    assert.ok(lpSrc.includes(`title="${tooltip}"`), `Icon button tooltip "${tooltip}" must exist`);
  }

  // Card clarity: date line, সর্বমোট lifetime label, ডুপ্লিকেট rename, URL-box keeps কপি
  assert.ok(lpSrc.includes('শেষ আপডেট: {cardUpdatedText}'), 'Card view must display last-updated date');
  assert.ok(lpSrc.includes('>সর্বমোট<'), 'Card lifetime stats strip must be labeled সর্বমোট');
  assert.ok(
    lpSrc.includes('ডুপ্লিকেট') && lpSrc.includes('<span>কপি</span>'),
    'Action button renamed to ডুপ্লিকেট while URL-box keeps কপি'
  );

  // Editor fixes: Incomplete লিড tab label + badge, ScaledLivePreviewFrame + persisted mode, inline slug error
  assert.ok(
    lpSrc.includes("label: 'Incomplete লিড'"),
    'Incomplete leads editor tab must be labeled "Incomplete লিড"'
  );
  assert.ok(
    lpSrc.includes('ScaledLivePreviewFrame') &&
      lpSrc.includes('loadLandingPagePreviewDevice') &&
      lpSrc.includes('saveLandingPagePreviewDevice'),
    'Live preview must fit column cleanly via ScaledLivePreviewFrame and persist preview device'
  );
  assert.ok(
    lpSrc.includes('designSlugError') && lpSrc.includes('activeSlugError'),
    'Editor must surface inline slug conflict message and block duplicate save'
  );

  // Permission gating preserved
  assert.ok(lpSrc.includes("'landing_pages.view'"), 'Permission gating must stay intact');

  console.log('PASS 4: All AdminLandingPages list/table/editor invariants verified');
  console.log('\nALL LANDING PAGES TABLE VIEW + EDITOR FIXES TESTS PASSED.');
}

runTests();
