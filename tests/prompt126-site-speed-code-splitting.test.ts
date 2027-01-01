import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

// 1. Rollup tree-shaking must be enabled (no treeshake: false shipping React dev build)
const viteConfig = read('vite.config.ts');
assert.ok(
  !/treeshake\s*:\s*false/.test(viteConfig),
  'vite.config.ts must NOT disable Rollup tree-shaking'
);

// 2. AdminChatBot must lazy-load all 8 heavy sub-panels via lazyWithRetry + Suspense
const adminChatBot = read('src/components/admin/AdminChatBot.tsx');
const subPanels = [
  'ChatBotSettingsPanel',
  'ChatBotRuleMatrixPanel',
  'ChatBotConversationsPanel',
  'ChatBotMemoryPanel',
  'ChatBotKnowledgePanel',
  'ChatBotUnansweredPanel',
  'ChatBotOrdersAnalyticsPanel',
  'ChatBotNegotiationPanel',
];
for (const panel of subPanels) {
  assert.ok(
    adminChatBot.includes(`const ${panel} = lazyWithRetry(`),
    `AdminChatBot.tsx must lazy-load ${panel} via lazyWithRetry`
  );
}
assert.ok(
  adminChatBot.includes('<Suspense fallback={<AdminSectionSkeleton />}>'),
  'AdminChatBot.tsx must wrap lazy sub-panels in Suspense'
);

// 3. App.tsx must not statically import chatBotApiClient or staffPresenceService
const appTsx = read('src/App.tsx');
assert.ok(
  !/^import\s+.*from\s+['"]\.\/lib\/chatBotApiClient['"]/m.test(appTsx),
  'App.tsx must not statically import chatBotApiClient'
);
assert.ok(
  !/^import\s+.*from\s+['"]\.\/lib\/staffPresenceService['"]/m.test(appTsx),
  'App.tsx must not statically import staffPresenceService'
);

// 4. index.html must load max 2 non-blocking font families (Hind Siliguri + Plus Jakarta Sans) with display=swap
const indexHtml = read('index.html');
const fontMatches = indexHtml.match(/fonts\.googleapis\.com\/css2\?family=[^"']+/g) || [];
assert.ok(fontMatches.length > 0, 'index.html should keep storefront Google Fonts link');
for (const href of fontMatches) {
  const families = href.match(/family=/g) || [];
  assert.ok(
    families.length <= 2,
    `Storefront font URL must have <=2 families, found ${families.length}: ${href}`
  );
  assert.ok(href.includes('display=swap'), 'Storefront font URL must use display=swap');
  assert.ok(!href.includes('Noto+Sans+Bengali'), 'Admin font Noto Sans Bengali must load lazily');
  assert.ok(!href.includes('Playfair+Display'), 'Softvally font Playfair Display must load lazily');
}
assert.ok(
  indexHtml.includes('media="print" onload="this.media=\'all\'"'),
  'Storefront font stylesheet must be non-render-blocking'
);

// 5. GTM, gtag, and Meta Pixel external scripts must be deferred after load/idle while queueing PageView once
assert.ok(
  !/<script\s+async\s+src="https:\/\/www\.googletagmanager\.com\/gtag\/js/.test(indexHtml),
  'gtag.js must not load eagerly in head'
);
assert.ok(
  indexHtml.includes("var PIXEL_ID = '1860090335274653';") &&
    indexHtml.includes("window.fbq('init', PIXEL_ID);") &&
    indexHtml.includes("window.fbq('track', 'PageView', {}, pvOpts);"),
  'Meta Pixel must keep synchronous stub queueing init + PageView once'
);
assert.ok(
  indexHtml.includes('requestIdleCallback') && indexHtml.includes("window.addEventListener('load'"),
  'Third-party trackers must defer script downloads until after window load / idle'
);

// 6. Stale-chunk auto-reload-once guard preserved in lazyWithRetry.ts
const lazyWithRetrySrc = read('src/utils/lazyWithRetry.ts');
assert.ok(
  lazyWithRetrySrc.includes('kenax_chunk_reload_') &&
    lazyWithRetrySrc.includes('window.location.reload()'),
  'lazyWithRetry.ts must keep stale-chunk auto-reload-once recovery'
);

// 7. Admin-only CSS extracted and lazy Google Fonts wired in AdminPortal + SoftvallyHome
assert.ok(fs.existsSync(path.join(root, 'src/styles/admin-only.css')), 'admin-only.css must exist');
assert.ok(
  read('src/components/AdminPortal.tsx').includes("import '../styles/admin-only.css'"),
  'AdminPortal.tsx must import admin-only.css'
);
assert.ok(
  read('src/components/AdminPortal.tsx').includes('loadAdminScopedFonts()'),
  'AdminPortal.tsx must lazily load admin-scoped fonts'
);
assert.ok(
  read('src/components/templates/softvally/SoftvallyHome.tsx').includes('loadSoftvallyDisplayFonts()'),
  'SoftvallyHome.tsx must lazily load Softvally display fonts'
);

// 8. Runtime lag guards present: deferred search + capped threads + paginated catalog
assert.ok(
  read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx').includes('useDeferredValue(search)') &&
    read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx').includes('আগের মেসেজ দেখুন'),
  'ChatBotConversationsPanel must defer search and cap long threads'
);
assert.ok(
  read('src/components/CustomerFloatingChat.tsx').includes('আগের মেসেজ দেখুন'),
  'CustomerFloatingChat must cap long threads with load-more'
);
assert.ok(
  read('src/components/ShopCatalogView.tsx').includes('visibleProductCount') &&
    read('src/components/ShopCatalogView.tsx').includes('আরও পণ্য দেখুন'),
  'ShopCatalogView must paginate initial catalog product rendering'
);
assert.ok(
  read('src/components/admin/AdminOrders.tsx').includes('useDeferredValue(searchQuery)'),
  'AdminOrders must defer order search filtering'
);

console.log('✅ All Prompt 126 speed, code-splitting, font/tracker deferral & runtime-lag assertions passed.');
