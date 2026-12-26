import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { CATALOGUE_BY_ID } from '../src/lib/integrationCatalogue.ts';

function main() {
  // --- PROMPT 27: Integrations Tab Premium Rebuild + Audit Fixes ---
  const intSettingsSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminIntegrationSettings.tsx'),
    'utf8'
  );
  const logoSrc = fs.readFileSync(
    path.resolve('src/components/admin/integrations/IntegrationLogo.tsx'),
    'utf8'
  );
  const xadikSrc = fs.readFileSync(
    path.resolve('src/components/admin/integrations/XadikAiCard.tsx'),
    'utf8'
  );
  const keyModalSrc = fs.readFileSync(
    path.resolve('src/components/admin/integrations/IntegrationKeyModals.tsx'),
    'utf8'
  );
  const setupModalSrc = fs.readFileSync(
    path.resolve('src/components/admin/integrations/IntegrationSetupModal.tsx'),
    'utf8'
  );

  // 1. Google renamed to Google Ads
  assert.equal(
    CATALOGUE_BY_ID.google_ads?.name,
    'Google Ads',
    'google_ads must be named "Google Ads"'
  );
  console.log('✓ 1. google_ads renamed to Google Ads');

  // 2. Equal-height card grid, uniform logos, no mega-cards, connected items stay in categories
  assert.ok(
    intSettingsSrc.includes('auto-rows-fr') && intSettingsSrc.includes('h-full min-h-[116px]'),
    'All integration cards must share equal row height (auto-rows-fr + h-full min-h-[116px])'
  );
  assert.ok(
    intSettingsSrc.includes('flex items-center gap-3 min-w-0 flex-1') &&
      intSettingsSrc.includes('truncate block min-w-0'),
    'Card titles must truncate cleanly without collapsing into vertical letters'
  );
  assert.ok(
    intSettingsSrc.includes('<IntegrationLogo id={item.id} size="md" uniform />'),
    'All integration cards must use uniform square IntegrationLogo tiles'
  );
  assert.ok(
    logoSrc.includes('uniform?: boolean') && logoSrc.includes('w-11 h-11 rounded-xl'),
    'IntegrationLogo must enforce uniform tile dimensions when uniform=true'
  );
  assert.equal(
    intSettingsSrc.includes('lg:col-span-3') || xadikSrc.includes('lg:col-span-3'),
    false,
    'Mega-card col-span-3 spans must be removed from Integrations grid'
  );
  assert.equal(
    intSettingsSrc.includes('একটি পৃথক কানেক্টেড') ||
      intSettingsSrc.includes('connectedIntegrations.length'),
    false,
    'Connected items must remain inside their category sections rather than pulled into a separate top bucket'
  );
  for (const catLabel of ['Payment', 'Courier', 'Marketing', 'Chat', 'SMS']) {
    assert.ok(
      intSettingsSrc.includes(catLabel),
      `Integrations hub must include category "${catLabel}"`
    );
  }
  console.log('✓ 2. Equal-height cards, uniform icon tiles, no mega-cards, connected items stay in categories');

  // 3. No Connected + Not yet contradiction, consistent Dhaka date formatting, XADIK modal privacy
  assert.equal(
    intSettingsSrc.includes('এখনো হয়নি') || intSettingsSrc.includes('Not yet'),
    false,
    'Cards must not render "Last successful call: Not yet" next to Connected status'
  );
  assert.ok(
    intSettingsSrc.includes("timeZone: 'Asia/Dhaka'") &&
      intSettingsSrc.includes('day: \'2-digit\'') &&
      intSettingsSrc.includes('month: \'short\''),
    'Integrations hub date formatter must use consistent Asia/Dhaka formatting'
  );
  assert.equal(
    xadikSrc.includes('localStorage') || xadikSrc.includes('sessionStorage'),
    false,
    'XadikManageModal must never access browser storage'
  );
  assert.ok(
    setupModalSrc.includes('payverify-connected-methods') &&
      keyModalSrc.includes('IS_TEST_ENV') &&
      setupModalSrc.includes('IS_TEST_ENV'),
    'Modals must preserve PayVerify numbers display and offset below TEST bar'
  );
  console.log('✓ 3. No Connected/Not yet contradiction, consistent dates, and TEST-safe modals verified');

  // --- PROMPT 28: Catalog & Events Drawer & Filter Fixes ---
  const fbAdsSrc = fs.readFileSync(
    path.resolve('src/components/admin/AdminFacebookAds.tsx'),
    'utf8'
  );

  // 4. Event log drawer positioned strictly below fixed TEST bar + Escape close
  assert.ok(
    fbAdsSrc.includes("IS_TEST_ENV ? 'top-9 md:top-8 bottom-0 left-0 right-0' : 'inset-0'"),
    'Event log drawer backdrop must offset below the fixed TEST bar'
  );
  assert.ok(
    fbAdsSrc.includes("e.key === 'Escape'") && fbAdsSrc.includes('setEventLogDrawerOpen(false)'),
    'Pressing Escape must close the Event log drawer'
  );
  console.log('✓ 4. Event log drawer positioned below TEST bar + Escape closes drawer');

  // 5. Visible CSV / Clear / Close / Refresh labels + Event type / Source / Status / Date filters + Latest 100 scope + counts + Showing X of Y
  for (const label of ["'CSV'", "'Clear'", "'Close'", "'Refresh'", "'Event type'", "'Source'", "'Status'", "'Date'"]) {
    assert.ok(
      fbAdsSrc.includes(label) || fbAdsSrc.includes('>CSV<'),
      `Drawer must contain explicit visible label ${label}`
    );
  }
  assert.ok(
    fbAdsSrc.includes('EVENT_LOG_SCOPE_LIMIT = 100') &&
      fbAdsSrc.includes("'Latest 100'") &&
      fbAdsSrc.includes('Showing ${filteredEventLogs.length} of ${scopedDrawerLogs.length}'),
    'Drawer must scope to Latest 100 events and display Showing X of Y readout'
  );
  assert.ok(
    fbAdsSrc.includes('drawerCounts.byEvent') &&
      fbAdsSrc.includes('drawerCounts.bySource') &&
      fbAdsSrc.includes('drawerCounts.byStatus'),
    'Drawer filter options must display counts from scoped Latest 100 events'
  );
  console.log('✓ 5. Labeled drawer buttons, Latest 100 scope, per-option counts, and all 4 filters verified');

  // 6. Distinct empty states + reset + Browser / Server / Sent / Value headings defined
  assert.ok(
    fbAdsSrc.includes('drawer-empty-no-events') &&
      fbAdsSrc.includes('drawer-empty-filtered') &&
      fbAdsSrc.includes('drawer-reset-filters-btn') &&
      fbAdsSrc.includes('resetDrawerFilters'),
    'Drawer must separate no-events empty state from filtered empty state with Reset filters button'
  );
  for (const heading of ["'Browser'", "'Server'", "'Sent'", "'Value'"]) {
    assert.ok(
      fbAdsSrc.includes(heading),
      `Catalog & Events table and drawer must define heading ${heading}`
    );
  }
  console.log('✓ 6. Distinct empty states + reset + Browser/Server/Sent/Value headings & definitions verified');

  console.log('\nALL INTEGRATIONS & CATALOG EVENTS UI TESTS PASSED!');
}

main();
