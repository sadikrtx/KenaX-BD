import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const avatarSrc = readText('src/components/chat/CustomerAvatar.tsx');
  const cardSrc = readText('src/components/chat/ChatProductCardRow.tsx');
  const indexHtml = readText('index.html');
  const quickRepliesSrc = readText('src/lib/chatQuickReplies.ts');

  // 1. Existing fonts loaded (Hind Siliguri + Plus Jakarta Sans) — no new download added
  assert.match(indexHtml, /Hind\+Siliguri/);
  assert.match(indexHtml, /Plus\+Jakarta\+Sans/);

  // 2. Thread header: icon-only channel overlapping avatar corner, NO visible channel text word
  assert.match(panelSrc, /showChannelBadge=\{true\}/);
  assert.match(panelSrc, /badgeTestId="chat-header-channel-badge"/);
  assert.doesNotMatch(
    panelSrc,
    /<span>\{CHANNEL_META\[headerCh\]\.labelBn\}<\/span>/,
    'header must not render channel text label next to icon'
  );
  assert.match(avatarSrc, /badgeTestId/);
  assert.match(avatarSrc, /aria-label=\{CHANNEL_META\[effectiveChannel\]\.labelBn\}/);
  assert.match(avatarSrc, /w-\[20px\] h-\[20px\]/);

  // 3. Secondary quiet line: phone first (copyable, tabular-nums, shrink-0), website-only IP (truncates last)
  assert.match(panelSrc, /data-testid="chat-header-meta-line"/);
  assert.match(panelSrc, /data-testid="chat-header-copy-phone"/);
  assert.match(panelSrc, /data-testid="chat-header-copy-ip"/);
  assert.match(panelSrc, /handleCopyPhone/);
  assert.match(panelSrc, /showToast\('ok', 'কপি হয়েছে'\)/);
  assert.match(panelSrc, /headerCh === 'website'/);
  assert.match(panelSrc, /if \(!showPhone && !showIp\) return null;/);
  const phoneIdx = panelSrc.indexOf('data-testid="chat-header-copy-phone"');
  const ipIdx = panelSrc.indexOf('data-testid="chat-header-copy-ip"');
  assert.ok(phoneIdx > 0 && ipIdx > phoneIdx, 'phone must appear before IP in header meta line');

  // 4. Compact KenaX orange AI active / human takeover pill (superseded full-width slab in Prompt 123 Section D)
  assert.match(panelSrc, /data-testid="inbox-handler-banner"/);
  assert.match(panelSrc, /data-testid="inbox-handover-countdown"/);
  assert.match(panelSrc, /নিজে হ্যান্ডেল করুন/);
  assert.match(panelSrc, /AI সক্রিয়/);
  assert.match(panelSrc, /AI চালু করুন/);
  assert.match(panelSrc, /w-fit max-w-full min-h-\[36px\]/);
  assert.match(panelSrc, /bg-\[#EA580C\]/);
  assert.match(panelSrc, /animate-pulse/);

  // 5. Bangla bubble typography (Hind Siliguri, ~15-15.5px, line-height ~1.58)
  assert.match(panelSrc, /font-\['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif\] text-\[15px\] sm:text-\[15\.5px\] font-normal leading-\[1\.58\]/);

  // 6. Product card English typography (Plus Jakarta Sans) & KenaX orange gradient Order button (unified across admin + storefront per Prompt 118)
  assert.match(cardSrc, /ShoppingBag/);
  assert.match(cardSrc, /Plus_Jakarta_Sans/);
  assert.match(cardSrc, /from-\[#F97316\] via-\[#EA580C\] to-\[#D9480F\]/);
  assert.match(cardSrc, /data-testid="chat-card-order-btn"/);
  assert.match(cardSrc, /aria-disabled="true"/);
  assert.match(cardSrc, /min-h-\[42px\]/);
  assert.match(cardSrc, /অর্ডার করুন/);
  // Old flat teal storefront button superseded by unified KenaX orange gradient in Prompt 118
  assert.doesNotMatch(cardSrc, /bg-\[#0F766E\] hover:bg-\[#0D655E\]/);

  // 7. Regressions untouched (115 freshness, quick replies ৮০/১৩০)
  assert.match(panelSrc, /inbox-freshness-notice/);
  assert.match(panelSrc, /12_000/);
  assert.match(quickRepliesSrc, /৮০ টাকা/);
  assert.match(quickRepliesSrc, /১৩০ টাকা/);

  console.log('Prompt 116 inbox header, banner, font & button beauty tests PASSED');
}

run();
