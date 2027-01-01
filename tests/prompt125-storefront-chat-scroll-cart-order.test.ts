import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Product } from '../src/types';
import { resolveSingleUnambiguousVariant } from '../src/components/chat/ChatVariantPickerSheet';

function read(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
}

const chatSrc = read('src/components/CustomerFloatingChat.tsx');
const cardSrc = read('src/components/chat/ChatProductCardRow.tsx');
const pickerSrc = read('src/components/chat/ChatVariantPickerSheet.tsx');
const appSrc = read('src/App.tsx');

// 1. Scroll-to-bottom before paint + smart auto-scroll + new-message pill
assert.ok(chatSrc.includes('useLayoutEffect'), 'Must pin scroll to bottom before paint via useLayoutEffect');
assert.ok(chatSrc.includes('pinAiScrollToBottom'), 'Must define pinAiScrollToBottom helper');
assert.ok(!chatSrc.includes('latestBotMsgRef.current.offsetTop - 12'), 'Must NOT scroll to top of bot reply');
assert.ok(chatSrc.includes('data-testid="chat-new-message-pill"'), 'Must render floating নতুন মেসেজ pill when scrolled up');
assert.ok(chatSrc.includes('নতুন মেসেজ'), 'Floating pill must have Bangla label');
assert.ok(chatSrc.includes('ResizeObserver'), 'Must re-pin to bottom when late images/cards settle');
assert.ok(chatSrc.includes('visualViewport'), 'Must handle mobile keyboard viewport resize');
assert.ok(chatSrc.includes('onScroll={handleAiScroll}'), 'Must track user scroll position');

// 2. Add-to-cart icon: NEVER navigates to product page, keeps chat open, real cart + badge
const addCardStart = chatSrc.indexOf('const handleAddCardToCart = useCallback(');
const addCardEnd = chatSrc.indexOf('const handleConfirmPendingCartVariant = useCallback(');
assert.ok(addCardStart > 0 && addCardEnd > addCardStart, 'Must locate handleAddCardToCart');
const addCardBody = chatSrc.slice(addCardStart, addCardEnd);
assert.ok(
  !addCardBody.includes('handleGoToProductPage'),
  'handleAddCardToCart must NEVER call handleGoToProductPage'
);
assert.ok(
  addCardBody.includes('openDrawer: false'),
  'handleAddCardToCart must pass openDrawer: false so chat stays open'
);
assert.ok(
  addCardBody.includes("emitStorefrontToast('কার্টে যোগ হয়েছে')"),
  'handleAddCardToCart must emit Bangla toast কার্টে যোগ হয়েছে'
);
assert.ok(
  addCardBody.includes('setPendingCartVariant'),
  'Multi-variant product must open inline chat variant picker instead of navigating'
);

assert.ok(chatSrc.includes('<ChatVariantPickerSheet'), 'Must mount inline ChatVariantPickerSheet inside chat modal');
assert.ok(pickerSrc.includes('data-testid="chat-variant-picker-sheet"'));
assert.ok(pickerSrc.includes('data-testid="chat-variant-picker-confirm"'));

// Cart badge wired directly to live cart state in App.tsx
assert.ok(appSrc.includes('cartCount={cart.reduce((sum, item) => sum + item.quantity, 0)}'));
assert.ok(appSrc.includes('onAddToCart={handleAddToCart}'));

// Event isolation in ChatProductCardRow + memoization
assert.ok(cardSrc.includes('React.memo(ChatProductCardRowInner)'), 'ChatProductCardRow must be memoized');
assert.ok(cardSrc.includes('data-testid="chat-card-add-to-cart-btn"'));
assert.ok(cardSrc.includes('e.preventDefault();'), 'Buttons must call preventDefault');
assert.ok(cardSrc.includes('e.stopPropagation();'), 'Buttons must call stopPropagation');
assert.ok(cardSrc.includes('onPointerDown={(e) => e.stopPropagation()}'), 'Buttons must isolate pointerDown from swipe/card handlers');

// 3. Single unambiguous variant resolver logic
{
  const singleVarProd: Product = {
    id: 'p-single',
    name: 'Single Color Watch',
    category: 'Watch',
    price: 900,
    stock: 5,
    images: ['https://example.com/watch.jpg'],
    description: 'desc',
    variationAxes: [
      {
        typeId: 'color',
        typeName: 'Color',
        kind: 'color',
        values: [{ label: 'Black', colorHex: '#000000' }],
      },
    ],
  };
  const resolved = resolveSingleUnambiguousVariant(singleVarProd);
  assert.ok(resolved, 'Single unambiguous in-stock variant should resolve cleanly');
  assert.equal(resolved?.variant, 'Black');
  assert.equal(resolved?.variantMeta?.selectedColor, 'Black');

  const multiVarProd: Product = {
    ...singleVarProd,
    id: 'p-multi',
    variationAxes: [
      {
        typeId: 'color',
        typeName: 'Color',
        kind: 'color',
        values: [
          { label: 'Black', colorHex: '#000000' },
          { label: 'Silver', colorHex: '#CCCCCC' },
        ],
      },
    ],
  };
  assert.equal(
    resolveSingleUnambiguousVariant(multiVarProd),
    null,
    'Multi-variant product must return null so inline picker opens instead of guessing'
  );
}

// 4. অর্ডার করুন instant feedback, re-entry guard & lag removal
assert.ok(chatSrc.includes('orderingGuardRef'), 'Must guard against rapid double-tap on অর্ডার করুন');
assert.ok(chatSrc.includes('setOrderingCardId(pId)'), 'Must paint loading feedback immediately on tap');
assert.ok(chatSrc.includes('startTransition('), 'Must defer non-critical transcript updates via startTransition');
assert.ok(chatSrc.includes('enrichedCardsByMsgId'), 'Must memoize card snapshot enrichment instead of scanning catalog per render');
assert.ok(chatSrc.includes("window.setTimeout(persist, 250)"), 'Must debounce sessionStorage serialization so click frame never stalls');
assert.ok(cardSrc.includes('Loader2'), 'Order button must show instant spinner feedback');
assert.ok(cardSrc.includes('খুলছে...'), 'Order button must display loading text while opening');

// 5. Preserve Prompt 119 & 120 rules on ChatProductCardRow
assert.ok(!cardSrc.includes('৳'), 'Card must stay price-free (Prompt 119)');
assert.ok(cardSrc.includes('ইন স্টক'), 'Card must keep ইন স্টক label (Prompt 119)');
assert.ok(
  cardSrc.includes("const isStorefront = mode === 'storefront';") &&
    cardSrc.includes('{isStorefront ? (') &&
    cardSrc.includes('{onAddToCart && (() => {'),
  'Admin card must never show add-to-cart icon (Prompt 120)'
);

console.log('prompt125-storefront-chat-scroll-cart-order.test.ts PASSED');
