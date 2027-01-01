import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  const cardSrc = readText('src/components/chat/ChatProductCardRow.tsx');
  const cardHelperSrc = readText('src/lib/chatBotProductCards.ts');
  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const customerChatSrc = readText('src/components/CustomerFloatingChat.tsx');
  const productCardSrc = readText('src/components/ProductCard.tsx');
  const productPageSrc = readText('src/components/ProductPageView.tsx');
  const quickRepliesSrc = readText('src/lib/chatQuickReplies.ts');

  // 1. Both chat surfaces share the single ChatProductCardRow component
  assert.match(panelSrc, /<ChatProductCardRow[\s\S]*mode="admin"/);
  assert.match(customerChatSrc, /<ChatProductCardRow[\s\S]*mode="storefront"/);

  // 2. Price COMPLETELY removed from chat product card (UI, tooltip, title, aria-label, alt, discount badge)
  assert.doesNotMatch(cardSrc, /card\.price/);
  assert.doesNotMatch(cardSrc, /card\.originalPrice/);
  assert.doesNotMatch(cardSrc, /formatBanglaTaka/);
  assert.doesNotMatch(cardSrc, /toBanglaDigits/);
  assert.doesNotMatch(cardSrc, /chat-card-price-row/);
  assert.doesNotMatch(cardSrc, /chat-card-discount-badge/);
  assert.doesNotMatch(cardSrc, /line-through/);
  assert.doesNotMatch(cardSrc, /৳/);
  assert.doesNotMatch(cardSrc, /আগের দাম/);
  assert.doesNotMatch(cardSrc, /discountPct/);
  assert.doesNotMatch(cardSrc, /title=\{[^}]*price/i);
  assert.doesNotMatch(cardSrc, /aria-label=\{[^}]*price/i);
  assert.doesNotMatch(cardSrc, /alt=\{[^}]*price/i);

  // 3. "ইন স্টক" with green dot stays; out-of-stock muted "স্টক শেষ" + disabled button; no raw stock numbers/urgency
  assert.match(cardSrc, /data-testid="chat-card-stock-line"/);
  assert.match(cardSrc, /bg-emerald-500/);
  assert.match(cardSrc, /ইন স্টক/);
  assert.match(cardSrc, /স্টক শেষ/);
  assert.doesNotMatch(cardSrc, /স্টক আউট/);
  assert.doesNotMatch(cardSrc, /মাত্র\s*.*বাকি/);

  // 4. Prompt 118 beauty intact (square image, shimmer, "ছবি নেই", fonts, clamp, carousel peek/arrows, orange >=42px button)
  assert.match(cardSrc, /rounded-2xl/);
  assert.match(cardSrc, /aspect-square/);
  assert.match(cardSrc, /object-cover object-center/);
  assert.match(cardSrc, /animate-pulse/);
  assert.match(cardSrc, /ছবি নেই/);
  assert.match(cardSrc, /font-\['Plus_Jakarta_Sans','Hind_Siliguri',system-ui,sans-serif\]/);
  assert.match(cardSrc, /font-\['Hind_Siliguri','Plus_Jakarta_Sans',system-ui,sans-serif\]/);
  assert.match(cardSrc, /text-\[15px\] sm:text-\[15\.5px\] font-semibold/);
  assert.match(cardSrc, /line-clamp-2/);
  assert.match(cardSrc, /snap-x snap-mandatory/);
  assert.match(cardSrc, /items-stretch/);
  assert.match(cardSrc, /w-\[74%\] max-w-\[260px\] sm:w-\[248px\]/);
  assert.match(cardSrc, /chat-card-carousel-prev/);
  assert.match(cardSrc, /chat-card-carousel-next/);
  assert.match(cardSrc, /min-h-\[42px\]/);
  assert.match(cardSrc, /from-\[#F97316\] via-\[#EA580C\] to-\[#D9480F\]/);
  assert.match(cardSrc, /ShoppingBag/);
  assert.match(cardSrc, /অর্ডার করুন/);
  assert.match(cardSrc, /যোগ হয়েছে/);
  assert.match(cardSrc, /aria-disabled="true"/);

  // 5. Data/logic & non-chat storefront prices completely untouched
  assert.match(cardHelperSrc, /export function formatBanglaTaka/);
  assert.match(cardHelperSrc, /price,/);
  assert.match(cardHelperSrc, /originalPrice/);
  assert.match(productCardSrc, /price/);
  assert.match(productPageSrc, /price/);
  assert.match(customerChatSrc, /formatBanglaTaka\(cUnitPrice\)/);
  assert.match(customerChatSrc, /formatBanglaTaka\(grandTotal\)/);

  // 6. Regressions untouched (115 freshness, 116 header/banner, 117 media, quick replies)
  assert.match(panelSrc, /inbox-freshness-notice/);
  assert.match(panelSrc, /inbox-handler-banner/);
  assert.match(panelSrc, /ChatVoiceMessagePlayer/);
  assert.match(panelSrc, /ChatPhotoAttachmentGrid/);
  assert.match(quickRepliesSrc, /৮০ টাকা/);
  assert.match(quickRepliesSrc, /১৩০ টাকা/);

  console.log('Prompt 119 no-price ইন স্টক chat product card tests PASSED');
}

run();
