import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  const cardSrc = readText('src/components/chat/ChatProductCardRow.tsx');
  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const customerChatSrc = readText('src/components/CustomerFloatingChat.tsx');
  const indexHtml = readText('index.html');
  const quickRepliesSrc = readText('src/lib/chatQuickReplies.ts');

  // 1. Both admin inbox and storefront customer chat share the single ChatProductCardRow component
  assert.match(panelSrc, /<ChatProductCardRow[\s\S]*mode="admin"/);
  assert.match(customerChatSrc, /<ChatProductCardRow[\s\S]*mode="storefront"/);

  // 2. Unified card family: rounded-2xl, square aspect ratio, shimmer placeholder, "ছবি নেই" fallback
  // (discount badge removed per Prompt 119)
  assert.match(cardSrc, /rounded-2xl/);
  assert.match(cardSrc, /aspect-square/);
  assert.match(cardSrc, /object-cover object-center/);
  assert.match(cardSrc, /animate-pulse/);
  assert.match(cardSrc, /data-testid="chat-card-image-placeholder"/);
  assert.match(cardSrc, /ছবি নেই/);
  assert.doesNotMatch(cardSrc, /chat-card-discount-badge/);

  // 3. Typography: already-loaded Plus Jakarta Sans + Hind Siliguri only, no new font added
  assert.match(indexHtml, /Plus\+Jakarta\+Sans/);
  assert.match(indexHtml, /Hind\+Siliguri/);
  assert.match(cardSrc, /font-\['Plus_Jakarta_Sans','Hind_Siliguri',system-ui,sans-serif\]/);
  assert.match(cardSrc, /font-\['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif\]/);
  assert.match(cardSrc, /text-\[15px\] sm:text-\[15\.5px\] font-semibold/);
  assert.match(cardSrc, /line-clamp-2/);

  // 4. Honest stock status & no price on chat cards (price row removed per Prompt 119)
  assert.doesNotMatch(cardSrc, /chat-card-price-row/);
  assert.doesNotMatch(cardSrc, /formatBanglaTaka/);
  assert.doesNotMatch(cardSrc, /৳/);
  assert.match(cardSrc, /ইন স্টক/);
  assert.match(cardSrc, /স্টক শেষ/);
  assert.doesNotMatch(cardSrc, /স্টক আউট/);
  assert.doesNotMatch(cardSrc, /মাত্র\s*.*বাকি/);
  assert.match(cardSrc, /bg-emerald-500/);

  // 5. Carousel: horizontal snap, equal heights, mobile next-card peek (74%), desktop 248px, single-card natural width, desktop prev/next arrows (>=36px)
  assert.match(cardSrc, /snap-x snap-mandatory/);
  assert.match(cardSrc, /items-stretch/);
  assert.match(cardSrc, /w-\[74%\] max-w-\[260px\] sm:w-\[248px\]/);
  assert.match(cardSrc, /w-\[248px\] max-w-full/);
  assert.match(cardSrc, /\{isMulti && \(/);
  assert.match(cardSrc, /data-testid="chat-card-carousel-prev"/);
  assert.match(cardSrc, /data-testid="chat-card-carousel-next"/);
  assert.match(cardSrc, /hidden sm:flex items-center justify-center w-9 h-9/);
  assert.match(cardSrc, /\[scrollbar-width:none\] \[&::-webkit-scrollbar\]:hidden/);

  // 6. Unified KenaX orange gradient Order button across both admin and storefront (>=42px, ShoppingBag icon, storefront check feedback preserved)
  assert.match(cardSrc, /min-h-\[42px\]/);
  assert.match(cardSrc, /from-\[#F97316\] via-\[#EA580C\] to-\[#D9480F\]/);
  assert.doesNotMatch(cardSrc, /bg-\[#0F766E\]/);
  assert.match(cardSrc, /ShoppingBag/);
  assert.match(cardSrc, /অর্ডার করুন/);
  assert.match(cardSrc, /যোগ হয়েছে/);
  assert.match(cardSrc, /aria-disabled="true"/);

  // 7. Regressions untouched
  assert.match(panelSrc, /inbox-freshness-notice/);
  assert.match(panelSrc, /inbox-handler-banner/);
  assert.match(panelSrc, /ChatVoiceMessagePlayer/);
  assert.match(panelSrc, /ChatPhotoAttachmentGrid/);
  assert.match(quickRepliesSrc, /৮০ টাকা/);
  assert.match(quickRepliesSrc, /১৩০ টাকা/);

  console.log('Prompt 118 unified product card beauty tests PASSED');
}

run();
