import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  classifyTrafficSource,
  computeTrackingAnalyticsSummary,
  detectAnalyticsDevice,
  getEffectiveEventSource,
  isEventFromPlatformSource,
  isInternalPreviewReferrer,
  mergeAnalyticsEvents,
  recordAnalyticsEvent,
  resetTrackingAnalyticsForTests,
  sanitizeTrackingEvent,
  type AggregatedTrackingEvent,
} from '../src/utils/trackingAnalytics.ts';

function runTests() {
  resetTrackingAnalyticsForTests();

  // 1. Strict Privacy Guard: PII keys must NEVER survive sanitization
  const dirty = sanitizeTrackingEvent({
    platform: 'meta',
    eventName: 'Purchase',
    eventId: 'ORD-TEST-1',
    value: 1450,
    productIds: ['prod-1'],
    productNames: ['Smart Watch Pro'],
    phone: '01711111111',
    mobile: '01711111111',
    customerPhone: '01711111111',
    customerMobile: '01711111111',
    email: 'secret@example.com',
    customerEmail: 'secret@example.com',
    name: 'Rahim Uddin',
    customerName: 'Rahim Uddin',
    address: 'House 10, Road 5, Dhanmondi, Dhaka',
    fullAddress: 'House 10, Road 5, Dhanmondi, Dhaka',
    customerIp: '103.1.2.3',
  } as any);

  assert.ok(dirty, 'Sanitized event should exist');
  const serialized = JSON.stringify(dirty);
  for (const forbidden of [
    '01711111111',
    'secret@example.com',
    'Rahim Uddin',
    'Dhanmondi',
    '103.1.2.3',
    'customerPhone',
    'customerMobile',
    'customerEmail',
    'customerName',
    'fullAddress',
    'customerIp',
  ]) {
    assert.ok(!serialized.includes(forbidden), `Privacy leak detected: ${forbidden}`);
  }
  console.log('✓ Test 1: Privacy guard strips all phone, email, name, address, and IP fields');

  // 2. Full guest flow updates website, single product, and single landing page funnels
  const nowMs = new Date('2026-12-26T15:00:00.000Z').getTime();
  const minAgo = (m: number) => new Date(nowMs - m * 60_000).toISOString();
  const daysAgo = (d: number) => new Date(nowMs - d * 24 * 60 * 60_000).toISOString();

  const events: AggregatedTrackingEvent[] = [
    // Current day: Website + Product P1 + Landing Page lp-watch
    sanitizeTrackingEvent({
      eventId: 'pv-1',
      platform: 'meta',
      eventName: 'PageView',
      timestamp: minAgo(2),
      visitorId: 'anon_guest1',
      device: 'mobile',
      source: 'Facebook',
      landingPageSlug: 'lp-watch',
    })!,
    sanitizeTrackingEvent({
      eventId: 'pv-2',
      platform: 'meta',
      eventName: 'PageView',
      timestamp: minAgo(3),
      visitorId: 'anon_guest2',
      device: 'desktop',
      source: 'Direct',
    })!,
    sanitizeTrackingEvent({
      eventId: 'pv-old',
      platform: 'meta',
      eventName: 'PageView',
      timestamp: minAgo(18),
      visitorId: 'anon_old_visitor',
      device: 'tablet',
      source: 'Instagram',
    })!,
    sanitizeTrackingEvent({
      eventId: 'vc-1',
      platform: 'meta',
      eventName: 'ViewContent',
      timestamp: minAgo(2),
      visitorId: 'anon_guest1',
      device: 'mobile',
      source: 'Facebook',
      productId: 'p1',
      productName: 'Smart Watch Pro',
      landingPageSlug: 'lp-watch',
      value: 1500,
    })!,
    sanitizeTrackingEvent({
      eventId: 'vc-2',
      platform: 'meta',
      eventName: 'ViewContent',
      timestamp: minAgo(3),
      visitorId: 'anon_guest2',
      device: 'desktop',
      source: 'Direct',
      productId: 'p2',
      productName: 'Leather Wallet',
      value: 800,
    })!,
    sanitizeTrackingEvent({
      eventId: 'atc-1',
      platform: 'meta',
      eventName: 'AddToCart',
      timestamp: minAgo(1),
      visitorId: 'anon_guest1',
      device: 'mobile',
      source: 'Facebook',
      productId: 'p1',
      productName: 'Smart Watch Pro',
      items: [{ id: 'p1', name: 'Smart Watch Pro', quantity: 2, price: 1500 }],
      value: 3000,
      quantity: 2,
      landingPageSlug: 'lp-watch',
    })!,
    sanitizeTrackingEvent({
      eventId: 'ic-1',
      platform: 'meta',
      eventName: 'InitiateCheckout',
      timestamp: minAgo(1),
      visitorId: 'anon_guest1',
      device: 'mobile',
      source: 'Facebook',
      productIds: ['p1'],
      items: [{ id: 'p1', name: 'Smart Watch Pro', quantity: 2, price: 1500 }],
      value: 3000,
      quantity: 2,
      landingPageSlug: 'lp-watch',
    })!,
    sanitizeTrackingEvent({
      eventId: 'ord-101',
      platform: 'meta',
      eventName: 'Purchase',
      timestamp: minAgo(1),
      visitorId: 'anon_guest1',
      device: 'mobile',
      source: 'Facebook',
      productIds: ['p1'],
      items: [{ id: 'p1', name: 'Smart Watch Pro', quantity: 2, price: 1500 }],
      value: 3000,
      quantity: 2,
      landingPageSlug: 'lp-watch',
    })!,
    // Yesterday (previous period for 'today')
    sanitizeTrackingEvent({
      eventId: 'pv-yest',
      platform: 'meta',
      eventName: 'PageView',
      timestamp: daysAgo(1),
      visitorId: 'anon_yest',
      device: 'mobile',
      source: 'Facebook',
    })!,
    // Separate TikTok event (must NOT leak into Meta)
    sanitizeTrackingEvent({
      eventId: 'tt-pv-1',
      platform: 'tiktok',
      eventName: 'PageView',
      timestamp: minAgo(1),
      visitorId: 'anon_tt1',
      device: 'mobile',
      source: 'TikTok',
    })!,
  ];

  const websiteSummary = computeTrackingAnalyticsSummary(events, {
    platform: 'meta',
    scope: 'website',
    period: 'today',
    nowMs,
  });

  assert.equal(websiteSummary.funnel[0].count, 3, 'Website PageView should be 3');
  assert.equal(websiteSummary.funnel[1].count, 2, 'Website ViewContent should be 2');
  assert.equal(websiteSummary.funnel[2].count, 1, 'Website AddToCart should be 1');
  assert.equal(websiteSummary.funnel[3].count, 1, 'Website InitiateCheckout should be 1');
  assert.equal(websiteSummary.funnel[4].count, 1, 'Website Purchase should be 1');
  assert.equal(websiteSummary.totalRevenue, 3000, 'Website revenue should be 3000 BDT');
  assert.equal(websiteSummary.liveVisitors, 2, 'Live visitors in last 5 min must be 2 unique IDs');
  assert.equal(websiteSummary.funnel[0].previousCount, 1, 'Previous day PageView should be 1');
  assert.equal(websiteSummary.funnel[0].deltaPct, 200, 'Delta % vs yesterday should be +200%');
  assert.equal(websiteSummary.funnel[1].conversionFromPrevPct, 66.7, 'VC conv % should be 66.7%');
  assert.equal(websiteSummary.funnel[1].dropOffCount, 1, 'VC drop-off count should be 1');
  assert.equal(websiteSummary.funnel[1].dropOffPct, 33.3, 'VC drop-off % should be 33.3%');
  assert.equal(websiteSummary.topViewed[0].productId, 'p1', 'Top viewed product should be p1');
  assert.equal(websiteSummary.topOrdered[0].productId, 'p1', 'Top ordered product should be p1');
  assert.equal(websiteSummary.topOrdered[0].valueBdt, 3000, 'Top ordered value should be 3000');
  console.log('✓ Test 2: Full website funnel, conversion %, drop-off, period delta, live visitors & top products verified');

  // 3. Single Product scope isolates p1 only
  const productSummary = computeTrackingAnalyticsSummary(events, {
    platform: 'meta',
    scope: 'product',
    productId: 'p1',
    period: 'today',
    nowMs,
  });
  assert.equal(productSummary.funnel[1].count, 1, 'Product p1 ViewContent should be 1');
  assert.equal(productSummary.funnel[2].count, 1, 'Product p1 AddToCart should be 1');
  assert.equal(productSummary.funnel[4].count, 1, 'Product p1 Purchase should be 1');
  assert.equal(productSummary.topViewed.length, 1, 'Product p1 scope topViewed should only have p1');
  console.log('✓ Test 3: Single product scope isolates product metrics cleanly');

  // 4. Single Landing Page scope isolates lp-watch only
  const lpSummary = computeTrackingAnalyticsSummary(events, {
    platform: 'meta',
    scope: 'landing_page',
    landingPageSlug: 'lp-watch',
    period: 'today',
    nowMs,
  });
  assert.equal(lpSummary.funnel[0].count, 1, 'Landing page lp-watch PageView should be 1');
  assert.equal(lpSummary.funnel[1].count, 1, 'Landing page lp-watch ViewContent should be 1');
  assert.equal(lpSummary.funnel[4].count, 1, 'Landing page lp-watch Purchase should be 1');
  assert.equal(lpSummary.totalRevenue, 3000, 'Landing page revenue should be 3000');
  console.log('✓ Test 4: Single landing page scope isolates landing page metrics cleanly');

  // 5. Platform separation & honest empty states (Google has zero events)
  const tiktokSummary = computeTrackingAnalyticsSummary(events, {
    platform: 'tiktok',
    scope: 'website',
    period: 'today',
    nowMs,
  });
  assert.equal(tiktokSummary.funnel[0].count, 1, 'TikTok PageView should be 1');
  assert.equal(tiktokSummary.funnel[4].count, 0, 'TikTok Purchase should be 0');

  const googleSummary = computeTrackingAnalyticsSummary(events, {
    platform: 'google',
    scope: 'website',
    period: 'today',
    nowMs,
  });
  assert.equal(googleSummary.hasData, false, 'Google hasData must be false');
  assert.equal(googleSummary.hasPreviousData, false, 'Google hasPreviousData must be false');
  assert.equal(googleSummary.funnel[0].deltaPct, null, 'Empty previous period deltaPct must be null');
  assert.equal(googleSummary.overallConversionRate, null, 'Zero top baseline conversion must be null');
  console.log('✓ Test 5: Platform isolation (Meta / TikTok / Google) & honest empty states verified');

  // 6. Device & Traffic Source helpers + merge dedup
  assert.equal(detectAnalyticsDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)'), 'mobile');
  assert.equal(detectAnalyticsDevice('Mozilla/5.0 (iPad; CPU OS 17_0)'), 'tablet');
  assert.equal(detectAnalyticsDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'desktop');

  assert.equal(classifyTrafficSource({ fbclid: 'abc123' }).source, 'Facebook');
  assert.equal(classifyTrafficSource({ utmSource: 'instagram' }).source, 'Instagram');
  assert.equal(classifyTrafficSource({ ttclid: 'tt123' }).source, 'TikTok');
  assert.equal(classifyTrafficSource({ gclid: 'g123' }).source, 'Google / YouTube');
  assert.equal(classifyTrafficSource({}).source, 'Direct');

  const recorded = recordAnalyticsEvent({
    eventId: 'local-1',
    platform: 'meta',
    eventName: 'ViewContent',
    productId: 'p99',
    skipRemoteSync: true,
  });
  assert.ok(recorded);
  const merged = mergeAnalyticsEvents([recorded], [recorded]);
  assert.equal(merged.length, 1, 'mergeAnalyticsEvents must deduplicate by platform:eventName:eventId');
  console.log('✓ Test 6: Device detection, traffic source classification, and event deduplication verified');

  // 7. Integration sanity: Strict platform separation, minimal 3-tab FB Ads, integer ticks, Core Dashboard Ads Overview
  const adminFbPath = path.resolve(process.cwd(), 'src/components/admin/AdminFacebookAds.tsx');
  const adminFbSrc = fs.readFileSync(adminFbPath, 'utf-8');
  assert.ok(adminFbSrc.includes('<AdsPlatformOverviewSection'), 'AdsPlatformOverviewSection must be mounted inside AdminFacebookAds');
  assert.ok(adminFbSrc.includes('platform="meta"'), 'AdminFacebookAds must lock overview strictly to platform="meta"');
  assert.ok(!adminFbSrc.includes('platform="tiktok"') && !adminFbSrc.includes('platform="google"'), 'AdminFacebookAds must never embed TikTok or Google data');
  assert.ok(
    adminFbSrc.indexOf("{subTab === 'overview' && (") <
      adminFbSrc.indexOf("{subTab === 'setup' && (") &&
      adminFbSrc.indexOf("{subTab === 'setup' && (") <
        adminFbSrc.indexOf("{subTab === 'catalog' && ("),
    'AdminFacebookAds sub-tabs must order Overview -> Setup -> Catalog & Events'
  );
  assert.ok(adminFbSrc.includes('eventLogDrawerOpen'), 'Event log must live inside a slide-over drawer');
  assert.ok(!adminFbSrc.includes('666689477545450'), 'Legacy pixel ID must not exist');

  const adsOverviewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/ads/AdsPlatformOverviewSection.tsx'), 'utf-8');
  assert.ok(!/ফেসবুক.*TikTok|TikTok.*Google/i.test(adsOverviewSrc), 'AdsPlatformOverviewSection must never render cross-platform tabs');

  const tiktokSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/AdminTikTokAds.tsx'), 'utf-8');
  const googleSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/AdminGoogleAds.tsx'), 'utf-8');
  assert.ok(tiktokSrc.includes('platform="tiktok"'), 'AdminTikTokAds must isolate overview to platform="tiktok"');
  assert.ok(googleSrc.includes('platform="google"'), 'AdminGoogleAds must isolate overview to platform="google"');

  const overviewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/admin/AdminOverview.tsx'), 'utf-8');
  assert.ok(overviewSrc.includes('<AdminAdsChannelOverviewCard'), 'Core AdminOverview must include Ads Overview comparison section');

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf-8');
  assert.ok(serverSrc.includes('app.post("/api/analytics/events"'), 'POST /api/analytics/events must exist');
  assert.ok(serverSrc.includes('app.get("/api/analytics/events"'), 'GET /api/analytics/events must exist');
  console.log('✓ Test 7: Minimal 3-tab FB Ads, strict platform isolation & Core Dashboard Ads Overview verified');

  // 8. Task 17: Strict platform-source filtering & preview-referrer exclusion
  assert.equal(isInternalPreviewReferrer('ref_aistudio.google.com'), true);
  assert.equal(isInternalPreviewReferrer('aistudio.google.com'), true);
  assert.equal(isInternalPreviewReferrer('https://aistudio.google.com/'), false, 'Helper checks host/ref_host');
  assert.equal(isInternalPreviewReferrer('google.com'), false);
  assert.equal(
    classifyTrafficSource({ referrer: 'https://aistudio.google.com/' }).source,
    'Direct',
    'AI Studio preview referrer must map to Direct, never Google / YouTube'
  );
  assert.equal(
    getEffectiveEventSource({ source: 'Google / YouTube', sourceRaw: 'ref_aistudio.google.com' }),
    'Direct',
    'Legacy stored ref_aistudio.google.com must rewrite to Direct'
  );
  assert.equal(
    isEventFromPlatformSource({ source: 'Google / YouTube', sourceRaw: 'ref_aistudio.google.com' }, 'google'),
    false
  );
  assert.equal(
    isEventFromPlatformSource({ source: 'Google / YouTube', sourceRaw: 'gclid' }, 'google'),
    true
  );
  assert.equal(
    isEventFromPlatformSource({ source: 'Facebook', sourceRaw: 'fbclid' }, 'meta'),
    true
  );
  assert.equal(
    isEventFromPlatformSource({ source: 'Instagram', sourceRaw: 'instagram' }, 'meta'),
    true
  );
  assert.equal(
    isEventFromPlatformSource({ source: 'Google / YouTube', sourceRaw: 'google.com' }, 'meta'),
    false
  );
  assert.equal(
    isEventFromPlatformSource({ source: 'Direct', sourceRaw: 'direct' }, 'meta'),
    false
  );
  assert.equal(
    isEventFromPlatformSource({ source: 'TikTok', sourceRaw: 'ttclid' }, 'tiktok'),
    true
  );

  // Only non-Facebook traffic tagged platform:'meta' must produce an honest empty Facebook Overview
  const nonFbOnlyEvents: AggregatedTrackingEvent[] = [
    sanitizeTrackingEvent({
      eventId: 'mix-google-1',
      platform: 'meta',
      eventName: 'PageView',
      timestamp: minAgo(2),
      visitorId: 'anon_g1',
      device: 'desktop',
      source: 'Google / YouTube',
      sourceRaw: 'ref_aistudio.google.com',
    })!,
    sanitizeTrackingEvent({
      eventId: 'mix-google-real',
      platform: 'meta',
      eventName: 'ViewContent',
      timestamp: minAgo(2),
      visitorId: 'anon_g2',
      device: 'mobile',
      source: 'Google / YouTube',
      sourceRaw: 'gclid',
      productId: 'p1',
    })!,
    sanitizeTrackingEvent({
      eventId: 'mix-direct-1',
      platform: 'meta',
      eventName: 'AddToCart',
      timestamp: minAgo(2),
      visitorId: 'anon_d1',
      device: 'mobile',
      source: 'Direct',
      sourceRaw: 'direct',
      productId: 'p1',
    })!,
    sanitizeTrackingEvent({
      eventId: 'mix-tiktok-1',
      platform: 'meta',
      eventName: 'PageView',
      timestamp: minAgo(2),
      visitorId: 'anon_t1',
      device: 'mobile',
      source: 'TikTok',
      sourceRaw: 'ttclid',
    })!,
  ];

  const strictEmptyFb = computeTrackingAnalyticsSummary(nonFbOnlyEvents, {
    platform: 'meta',
    scope: 'website',
    period: '7d',
    nowMs,
    strictSourceFilter: true,
  });
  assert.equal(strictEmptyFb.hasData, false, 'Facebook Overview must be empty when no Facebook/Instagram traffic exists');
  assert.equal(strictEmptyFb.totalEvents, 0);
  assert.equal(strictEmptyFb.funnel[0].count, 0);
  assert.equal(strictEmptyFb.sources.length, 0);

  // When mixed with real Facebook + Instagram traffic, strictSourceFilter keeps ONLY Meta sources
  const mixedWithFb: AggregatedTrackingEvent[] = [
    ...nonFbOnlyEvents,
    sanitizeTrackingEvent({
      eventId: 'fb-pv-1',
      platform: 'meta',
      eventName: 'PageView',
      timestamp: minAgo(1),
      visitorId: 'anon_fb1',
      device: 'mobile',
      source: 'Facebook',
      sourceRaw: 'fbclid',
    })!,
    sanitizeTrackingEvent({
      eventId: 'ig-vc-1',
      platform: 'meta',
      eventName: 'ViewContent',
      timestamp: minAgo(1),
      visitorId: 'anon_ig1',
      device: 'mobile',
      source: 'Instagram',
      sourceRaw: 'instagram',
      productId: 'p1',
    })!,
  ];
  const strictFb = computeTrackingAnalyticsSummary(mixedWithFb, {
    platform: 'meta',
    scope: 'website',
    period: '7d',
    nowMs,
    strictSourceFilter: true,
  });
  assert.equal(strictFb.hasData, true);
  assert.equal(strictFb.totalEvents, 2);
  assert.equal(strictFb.funnel[0].count, 1);
  assert.equal(strictFb.funnel[1].count, 1);
  assert.ok(
    strictFb.sources.every((s) => s.key === 'Facebook' || s.key === 'Instagram'),
    'Strict Facebook Overview sources must contain ONLY Facebook / Instagram'
  );

  assert.ok(
    adsOverviewSrc.includes('excludeRivalPlatforms: true'),
    'AdsPlatformOverviewSection must pass excludeRivalPlatforms: true so Overview aggregates Direct + Meta without false zeros'
  );
  const overviewFb = computeTrackingAnalyticsSummary(mixedWithFb, {
    platform: 'meta',
    scope: 'website',
    period: '7d',
    nowMs,
    excludeRivalPlatforms: true,
  });
  assert.equal(overviewFb.hasData, true);
  assert.equal(overviewFb.sources.some((s) => s.key === 'Direct'), true, 'Overview keeps Direct events');
  assert.equal(
    overviewFb.sources.some((s) => s.key === 'Google / YouTube' || s.key === 'TikTok'),
    false,
    'Overview excludes rival Google/TikTok platforms'
  );
  console.log('✓ Test 8: Overview rival-exclusion + strict platform-source filtering & preview-referrer exclusion verified');

  console.log('\nALL 8 ANALYTICS & TRACKING DASHBOARD CHECKS PASSED!');
}

runTests();
