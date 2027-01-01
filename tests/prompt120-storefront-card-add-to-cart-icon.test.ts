import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function readText(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  const cardSrc = readText('src/components/chat/ChatProductCardRow.tsx');
  const customerChatSrc = readText('src/components/CustomerFloatingChat.tsx');
  const launcherSrc = readText('src/components/StorefrontChatLauncher.tsx');
  const appSrc = readText('src/App.tsx');
  const panelSrc = readText('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const productCardSrc = readText('src/components/ProductCard.tsx');
  const productPageSrc = readText('src/components/ProductPageView.tsx');
  const quickRepliesSrc = readText('src/lib/chatQuickReplies.ts');

  // 1. Storefront-only compact square cart icon button beside "অর্ডার করুন"
  assert.match(cardSrc, /ShoppingCart/);
  assert.match(cardSrc, /aria-label="কার্টে যোগ করুন"/);
  assert.match(cardSrc, /title="কার্টে যোগ করুন"/);
  assert.match(cardSrc, /data-testid="chat-card-add-to-cart-btn"/);
  assert.match(cardSrc, /w-\[42px\] h-\[42px\] shrink-0 rounded-xl/);
  assert.match(cardSrc, /flex items-stretch gap-2/);
  assert.match(cardSrc, /flex-1 min-w-0 whitespace-nowrap/);
  assert.match(cardSrc, /1200/);
  assert.match(cardSrc, /e\.stopPropagation\(\)/);

  // 2. Scoped strictly to storefront; admin inbox card NEVER renders cart icon
  assert.match(cardSrc, /\{isStorefront \? \([\s\S]*onAddToCart &&/);
  assert.doesNotMatch(panelSrc, /onAddToCart/);
  assert.doesNotMatch(panelSrc, /chat-card-add-to-cart-btn/);
  assert.match(panelSrc, /<ChatProductCardRow[\s\S]*mode="admin"/);

  // 3. Wired to the real header cart state/handler without opening drawer or closing chat
  assert.match(appSrc, /options\?: \{ openDrawer\?: boolean \}/);
  assert.match(appSrc, /if \(options\?\.openDrawer !== false\) \{\s*setIsCartOpen\(true\);\s*\}/);
  assert.match(appSrc, /<StorefrontChatLauncher[\s\S]*onAddToCart=\{handleAddToCart\}/);
  assert.match(launcherSrc, /onAddToCart\?:/);
  assert.match(customerChatSrc, /openDrawer: false/);
  assert.match(customerChatSrc, /onAddToCart=\{onAddToCart \? handleAddCardToCart : undefined\}/);

  // 4. Existing storefront toast ("কার্টে যোগ হয়েছে") & existing variant rule reused
  assert.match(customerChatSrc, /import \{ emitStorefrontToast \} from '\.\/ProductCard'/);
  assert.match(customerChatSrc, /emitStorefrontToast\('কার্টে যোগ হয়েছে'\)/);
  assert.match(customerChatSrc, /doesProductHaveVariants\(liveProduct\)/);
  // Prompt 125 supersedes navigating away on variant-required cart taps: inline picker keeps chat open.
  assert.match(customerChatSrc, /ChatVariantPickerSheet/);
  assert.match(customerChatSrc, /setPendingCartVariant/);
  assert.match(appSrc, /2600/);

  // 5. Out-of-stock disables BOTH buttons, no toast
  assert.match(cardSrc, /disabled=\{isOutOfStock\}/);
  assert.match(cardSrc, /aria-disabled=\{isOutOfStock \? 'true' : undefined\}/);
  assert.match(customerChatSrc, /if \(isOutOfStock\) return false;/);

  // 6. Prompt 119 no-price & "ইন স্টক" intact; non-chat storefront prices intact
  assert.doesNotMatch(cardSrc, /card\.price/);
  assert.doesNotMatch(cardSrc, /card\.originalPrice/);
  assert.doesNotMatch(cardSrc, /formatBanglaTaka/);
  assert.doesNotMatch(cardSrc, /chat-card-discount-badge/);
  assert.doesNotMatch(cardSrc, /৳/);
  assert.match(cardSrc, /ইন স্টক/);
  assert.match(cardSrc, /স্টক শেষ/);
  assert.match(productCardSrc, /price/);
  assert.match(productPageSrc, /price/);

  // 7. Regressions untouched (115–119, quick replies)
  assert.match(panelSrc, /inbox-freshness-notice/);
  assert.match(panelSrc, /inbox-handler-banner/);
  assert.match(panelSrc, /ChatVoiceMessagePlayer/);
  assert.match(panelSrc, /ChatPhotoAttachmentGrid/);
  assert.match(quickRepliesSrc, /৮০ টাকা/);
  assert.match(quickRepliesSrc, /১৩০ টাকা/);

  console.log('Prompt 120 storefront card add-to-cart icon tests PASSED');
}

run();
