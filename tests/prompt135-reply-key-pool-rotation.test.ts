import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  allocateNextReplyPoolSlot,
  computeReplyKeyPoolStatuses,
  EXTRA_REPLY_KEY_POOL_SLOTS,
  movePoolEntry,
  normalizeReplyKeyPool,
  REPLY_KEY_POOL_NOTE_BN,
  resolveReplyKeyPool,
} from '../src/lib/replyKeyPool';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  console.log('Testing Prompt 135 reply key pool rotation invariants...');

  // 1. Existing Gemini + Built-in auto-seed; photoVision and xadik_ai strictly excluded
  const initialStatuses = {
    gemini: { provider: 'gemini', configured: true, hasKey: true, maskedKey: 'AIza••••1111' },
    kenax_default: { provider: 'kenax_default', configured: true, hasKey: true, maskedKey: 'AIza••••2222' },
    photoVision: { provider: 'photoVision', configured: true, hasKey: true, maskedKey: 'AIza••••9999' },
    xadik_ai: { provider: 'xadik_ai', configured: true, hasKey: true, maskedKey: 'XDK••••8888' },
  };
  const seeded = resolveReplyKeyPool(undefined, initialStatuses);
  assert.deepEqual(
    seeded.map((e) => e.slot),
    ['gemini', 'kenax_default'],
    'Existing Gemini + Built-in must appear first without re-entering; photoVision & xadik_ai excluded'
  );

  // 2. Adding 3rd key allocates replyPool1 (never collides with existing keys)
  const slot3 = allocateNextReplyPoolSlot(seeded, initialStatuses);
  assert.equal(slot3, 'replyPool1');
  const poolWith3 = [
    ...seeded,
    { id: 'replyPool1', slot: 'replyPool1' as const, label: 'Key 3', enabled: true },
  ];
  assert.equal(poolWith3.length, 3);

  // Allocation skips slots that already have a server key
  const nextSkip = allocateNextReplyPoolSlot(poolWith3, {
    ...initialStatuses,
    replyPool2: { provider: 'replyPool2', configured: true, hasKey: true, maskedKey: 'AIza••••4444' },
  });
  assert.equal(nextSkip, 'replyPool3');

  // 3. Reorder (up/down)
  const reordered = movePoolEntry(poolWith3, 2, 0);
  assert.deepEqual(
    reordered.map((e) => e.slot),
    ['replyPool1', 'gemini', 'kenax_default']
  );

  // 4. Normalization strips forbidden slots and raw secret fields
  const normalized = normalizeReplyKeyPool([
    { slot: 'photoVision', label: 'Bad', enabled: true },
    { slot: 'xadik_ai', label: 'Bad2', enabled: true },
    { slot: 'replyPool1', label: 'Key 3', enabled: true, apiKey: 'SECRET_MUST_DROP' },
    { slot: 'gemini', label: 'Gemini Primary', enabled: false },
  ]);
  assert.deepEqual(
    normalized.map((e) => e.slot),
    ['replyPool1', 'gemini']
  );
  assert.equal('apiKey' in (normalized[0] as any), false, 'Raw API key must never stay in metadata');

  // 5. Truthful status computation (active / waiting / quota_exhausted / off / missing)
  const now = Date.now();
  const statuses = computeReplyKeyPoolStatuses(
    [
      { id: 'gemini', slot: 'gemini', label: 'K1', enabled: false },
      { id: 'kenax_default', slot: 'kenax_default', label: 'K2', enabled: true },
      { id: 'replyPool1', slot: 'replyPool1', label: 'K3', enabled: true },
      { id: 'replyPool2', slot: 'replyPool2', label: 'K4', enabled: true },
      { id: 'replyPool3', slot: 'replyPool3', label: 'K5', enabled: true },
    ],
    {
      gemini: { provider: 'gemini', configured: true, hasKey: true, maskedKey: '••••1' },
      kenax_default: { provider: 'kenax_default', configured: true, hasKey: true, maskedKey: '••••2' },
      replyPool1: { provider: 'replyPool1', configured: true, hasKey: true, maskedKey: '••••3' },
      replyPool2: { provider: 'replyPool2', configured: true, hasKey: true, maskedKey: '••••4' },
    },
    { kenax_default: now + 60_000 },
    now
  );
  assert.equal(statuses.gemini.status, 'off');
  assert.equal(statuses.gemini.labelBn, 'বন্ধ');
  assert.equal(statuses.kenax_default.status, 'quota_exhausted');
  assert.equal(statuses.kenax_default.labelBn, 'কোটা শেষ');
  assert.equal(statuses.replyPool1.status, 'active');
  assert.equal(statuses.replyPool1.labelBn, 'সক্রিয়');
  assert.equal(statuses.replyPool2.status, 'waiting');
  assert.equal(statuses.replyPool2.labelBn, 'অপেক্ষমাণ');
  assert.equal(statuses.replyPool3.status, 'missing');

  // 6. Server slots & API client casing preservation
  const serverSrc = read('src/server/chatBotRoutes.ts');
  const apiSrc = read('src/lib/chatBotApiClient.ts');
  const uiSrc = read('src/components/admin/chatbot/ReplyKeyPoolSection.tsx');
  const settingsSrc = read('src/components/admin/chatbot/ChatBotSettingsPanel.tsx');

  assert.equal(EXTRA_REPLY_KEY_POOL_SLOTS.length, 10);
  assert.ok(serverSrc.includes('ai-setup-reply-pool-'), 'Server must isolate reply pool brain IDs');
  assert.ok(
    serverSrc.includes('!isReplyPoolSlot(providerKey) && providerKey !== PHOTO_VISION_SLOT && meta.envKey'),
    'Reply pool extra slots must have NO envKey fallback'
  );
  assert.ok(
    serverSrc.includes('replyKeyPool: body.replyKeyPool'),
    'Server PUT /api/admin/chatbot/settings must persist sanitized replyKeyPool metadata'
  );
  assert.ok(
    apiSrc.includes('const replyPoolMatch = /^replypool(10|[1-9])$/.exec(lowerKey);'),
    'deleteAiEngineConnection must preserve canonical replyPoolN casing'
  );

  // 7. Required UI elements & exact note text
  assert.ok(
    uiSrc.includes('রিপ্লাই কী পুল') &&
      uiSrc.includes('নতুন কী যোগ করুন') &&
      uiSrc.includes('পুলে কোনো রিপ্লাই কী নেই') &&
      uiSrc.includes('reply-key-pool-confirm-delete') &&
      uiSrc.includes('reply-key-pool-new-key-eye-toggle'),
    'ReplyKeyPoolSection missing required UI controls or empty/confirm states'
  );
  assert.equal(
    REPLY_KEY_POOL_NOTE_BN,
    'একই Google project-এর সব key একই কোটা ভাগ করে — আলাদা project/account-এর key দিলে আলাদা কোটা পাবেন। কোটা প্রতিদিন দুপুর ২টায় (শীতে) / ১টায় (গরমে) reset হয়।'
  );
  assert.ok(
    settingsSrc.includes('<ReplyKeyPoolSection'),
    'ChatBotSettingsPanel must mount ReplyKeyPoolSection'
  );
  assert.ok(
    !settingsSrc.includes('কোটা রোটেশন</h'),
    'Must not duplicate কোটা রোটেশন heading in ChatBotSettingsPanel'
  );

  console.log('PASS prompt135-reply-key-pool-rotation');
  process.exit(0);
}

run();
