import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function run() {
  console.log('Testing Prompt 140 inbox status row, Bangla labels & memory scope...');

  const convPanel = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');
  const adminChatBot = read('src/components/admin/AdminChatBot.tsx');
  const picker = read('src/components/admin/chatbot/StaffProductCardPicker.tsx');
  const memoryPanel = read('src/components/admin/chatbot/ChatBotMemoryPanel.tsx');

  // 1. Status row wraps cleanly so AI সক্রিয় and মানুষ হ্যান্ডেল are fully visible, sort button non-overlapping
  const chipsRowMatch = convPanel.match(/data-testid="inbox-filter-chips-row"[\s\S]{0,220}className="([^"]+)"/);
  assert.ok(chipsRowMatch, 'inbox-filter-chips-row must exist');
  assert.ok(
    chipsRowMatch[1].includes('flex-wrap'),
    'inbox-filter-chips-row must use flex-wrap so no chip is clipped off right edge'
  );
  assert.ok(
    !chipsRowMatch[1].includes('overflow-x-auto'),
    'inbox-filter-chips-row must not require hidden horizontal scroll'
  );
  assert.ok(
    convPanel.includes('<InboxSortControl value={activeSort} onChange={handleSelectSort} />'),
    'InboxSortControl must remain beside chips container'
  );

  // 2. Visible Bangla labels on কমেন্ট and বট ব্যবস্থাপনা buttons
  const botBtnIdx = convPanel.indexOf('data-testid="inbox-open-bot-management-btn"');
  assert.ok(botBtnIdx > 0, 'inbox-open-bot-management-btn must exist');
  const botBtnSlice = convPanel.slice(botBtnIdx, botBtnIdx + 2000);
  assert.ok(
    botBtnSlice.includes('>বট ব্যবস্থাপনা<') || /<span[^>]*>\s*বট ব্যবস্থাপনা\s*<\/span>/.test(botBtnSlice),
    'বট ব্যবস্থাপনা button must show visible Bangla text label'
  );

  const chRowIdx = convPanel.indexOf('data-testid="chat-message-channel-row"');
  assert.ok(chRowIdx > 0, 'chat-message-channel-row must exist');
  const chRowSlice = convPanel.slice(chRowIdx, chRowIdx + 2600);
  assert.ok(
    chRowSlice.includes('isCommentBtn') && chRowSlice.includes('কমেন্ট'),
    'কমেন্ট channel button must display visible Bangla text label'
  );
  assert.ok(
    chRowSlice.includes('flex-wrap'),
    'channel row must wrap cleanly at 360px with labelled কমেন্ট button'
  );

  // 3. Picker labels pure Bangla & max ৬টি consistency
  assert.ok(picker.includes('data-no-translate="true"'), 'StaffProductCardPicker must opt out of auto-translation');
  assert.ok(picker.includes('<span>অফার</span>'), 'Picker tab must read অফার');
  assert.ok(picker.includes('বন্ধ করুন'), 'Picker must use বন্ধ করুন');
  assert.ok(picker.includes('বাতিল'), 'Picker must use বাতিল');
  assert.ok(
    picker.includes('সর্বোচ্চ {toBanglaDigits(maxSelect)}টি পণ্য'),
    'Picker must consistently show max select limit (৬টি)'
  );

  // 4. Both standalone inbox and management wrappers opt out of i18nEngine auto-translation to English
  assert.ok(
    adminChatBot.includes('<div className="space-y-2 pb-1" data-no-translate="true">'),
    'Standalone inbox wrapper must set data-no-translate="true"'
  );
  assert.ok(
    adminChatBot.includes('<div className="space-y-3 sm:space-y-4 pb-6" data-no-translate="true">'),
    'Bot management wrapper must set data-no-translate="true"'
  );

  // 5. Memory tab loads test memories in preview/TEST scope & never fakes zero on stale/error
  assert.ok(
    memoryPanel.includes('isPreviewEnvironment'),
    'ChatBotMemoryPanel must import and use isPreviewEnvironment'
  );
  assert.ok(
    memoryPanel.includes('fetchChatBotMemories(includeTest)'),
    'ChatBotMemoryPanel must pass includeTest=isPreviewEnvironment() instead of hardcoded false'
  );
  assert.ok(
    memoryPanel.includes('((isStale || Boolean(loadError)) && memories.length === 0)'),
    'ChatBotMemoryPanel must render — instead of fake ০টি when stale or errored'
  );
  assert.ok(
    memoryPanel.includes('সংযোগ না থাকায় কাস্টমার মেমরি লোড হয়নি'),
    'ChatBotMemoryPanel must explain honestly when stale/offline yields empty memory list'
  );

  console.log('✅ ALL PROMPT 140 INVARIANTS PASSED!');
}

run();
