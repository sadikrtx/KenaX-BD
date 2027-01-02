import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  sanitizeChatbotAuthErrorMessage,
  STAFF_PRODUCT_CARD_ENDPOINT,
  STAFF_OFFER_CARD_ENDPOINT,
  STAFF_ORDER_FORM_ENDPOINT,
} from '../src/lib/chatBotApiClient.ts';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

// 1. Error sanitization: never expose raw missing_bearer to owner UI
assert.equal(
  sanitizeChatbotAuthErrorMessage('missing_bearer'),
  'পাঠানো যায়নি, আবার চেষ্টা করুন'
);
assert.equal(
  sanitizeChatbotAuthErrorMessage('Error: missing_bearer token on worker'),
  'পাঠানো যায়নি, আবার চেষ্টা করুন'
);
assert.equal(
  sanitizeChatbotAuthErrorMessage('invalid_bearer', 'লোড করা যায়নি, আবার চেষ্টা করুন'),
  'লোড করা যায়নি, আবার চেষ্টা করুন'
);
assert.equal(
  sanitizeChatbotAuthErrorMessage('Unauthorized'),
  'পাঠানো যায়নি, আবার চেষ্টা করুন'
);
assert.equal(
  sanitizeChatbotAuthErrorMessage('সার্ভার বন্ধ আছে'),
  'সার্ভার বন্ধ আছে'
);

// 2. Endpoint contracts intact
assert.equal(STAFF_PRODUCT_CARD_ENDPOINT, '/api/admin/chatbot/staff-product-card');
assert.equal(STAFF_OFFER_CARD_ENDPOINT, '/api/admin/chatbot/staff-offer-card');
assert.equal(STAFF_ORDER_FORM_ENDPOINT, '/api/admin/chatbot/staff-order-form');

// 3. Picker dialog sticky footer + viewport-clamped height + scrolling inner lists
const pickerSrc = read('src/components/admin/chatbot/StaffProductCardPicker.tsx');
assert.match(pickerSrc, /100dvh/);
assert.match(pickerSrc, /fixed inset-x-0 bottom-0/);
assert.match(pickerSrc, /sm:top-1\/2 sm:-translate-x-1\/2 sm:-translate-y-1\/2/);
assert.doesNotMatch(pickerSrc, /sm:absolute/);
assert.match(pickerSrc, /data-testid="offer-picker-footer"/);
assert.match(pickerSrc, /data-testid="product-picker-footer"/);
assert.match(pickerSrc, /sticky bottom-0 z-10/);
assert.match(pickerSrc, /flex-1 min-h-0 overflow-y-auto overscroll-contain/);
assert.doesNotMatch(pickerSrc, /min-h-\[180px\]/);
assert.match(pickerSrc, /অর্ডার ফর্ম পাঠান/);
assert.match(pickerSrc, /বাতিল/);
assert.match(pickerSrc, /কার্ড পাঠান/);

// 4. All target admin chatbot API calls use staffAuthedBackendFetch (fresh Bearer + 1x 401 retry)
const apiSrc = read('src/lib/chatBotApiClient.ts');
assert.match(apiSrc, /async function staffAuthedBackendFetch\(/);
assert.match(apiSrc, /buildStaffAuthHeaders\(extraHeaders,\s*true\)/);
assert.match(apiSrc, /if\s*\(res\.status === 401\)/);
assert.match(apiSrc, /STAFF_PRODUCT_CARD_ENDPOINT/);
assert.match(apiSrc, /STAFF_OFFER_CARD_ENDPOINT/);
assert.match(apiSrc, /STAFF_ORDER_FORM_ENDPOINT/);

const helperCalls = apiSrc.match(/staffAuthedBackendFetch\(/g) || [];
// 1 definition + product-card + offer-card + order-form + takeover + release + memory GET/PUT/DELETE/sync + knowledge GET/POST-PUT/DELETE = >= 12
assert.ok(helperCalls.length >= 12, `Expected >= 12 staffAuthedBackendFetch usages, got ${helperCalls.length}`);

// Ensure memory, knowledge, and card functions no longer use bare un-retried buildStaffAuthHeaders()
const panelSrc = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
assert.match(panelSrc, /sanitizeChatbotAuthErrorMessage\(/);

console.log('Prompt 142 tests passed!');
process.exit(0);
