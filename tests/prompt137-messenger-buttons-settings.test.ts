import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeMessengerButtonsConfigHash,
  DEFAULT_MESSENGER_ICE_BREAKERS,
  DEFAULT_MESSENGER_QUICK_REPLIES,
  getDefaultMessengerButtonsConfig,
  isValidMessengerMenuUrl,
  MAX_CUSTOM_QUICK_REPLIES,
  MAX_ICE_BREAKERS,
  MAX_PERSISTENT_MENU_ITEMS,
  normalizeMessengerButtonsConfig,
  resolveMessengerSyncDisplay,
  sanitizeMessengerButtonsForSave,
} from '../src/lib/messengerButtons';

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function run() {
  console.log('Testing Prompt 137 Messenger buttons settings invariants...');

  // 1. Default ice breakers: exact 4 Bangla questions, default replyMode = 'fixed' with editable reply text
  assert.equal(MAX_ICE_BREAKERS, 4);
  assert.equal(MAX_CUSTOM_QUICK_REPLIES, 6);
  assert.equal(MAX_PERSISTENT_MENU_ITEMS, 5);

  assert.deepEqual(
    DEFAULT_MESSENGER_ICE_BREAKERS.map((i) => i.question),
    [
      'ডেলিভারি চার্জ কত?',
      'অফার আছে?',
      'অর্ডার কিভাবে করবো?',
      'পেমেন্ট কিভাবে?',
    ]
  );
  for (const ib of DEFAULT_MESSENGER_ICE_BREAKERS) {
    assert.equal(ib.replyMode, 'fixed', `Default ice breaker ${ib.id} must default to fixed mode`);
    assert.ok(ib.fixedReply.trim().length > 10, `Default ice breaker ${ib.id} must have editable Bangla reply`);
    assert.equal(ib.enabled, true);
  }

  // 2. Default quick replies: exact 4 toggleable chips
  assert.deepEqual(
    DEFAULT_MESSENGER_QUICK_REPLIES.map((q) => q.label),
    [
      'জনপ্রিয় পণ্য দেখান',
      'অফার দেখান',
      'ডেলিভারি চার্জ',
      'অর্ডার করতে চাই',
    ]
  );
  for (const qr of DEFAULT_MESSENGER_QUICK_REPLIES) {
    assert.equal(qr.isDefault, true);
    assert.equal(qr.enabled, true);
  }

  // 3. Default persistent menu: ওয়েবসাইট, অফার, যোগাযোগ
  const defaults = getDefaultMessengerButtonsConfig({ websiteUrl: 'https://test.kenaxbd.com' } as any);
  assert.deepEqual(
    defaults.persistentMenu.map((m) => m.title),
    ['ওয়েবসাইট', 'অফার', 'যোগাযোগ']
  );
  assert.equal(defaults.persistentMenu[0].url, 'https://test.kenaxbd.com');
  assert.equal(defaults.persistentMenu[1].url, 'https://test.kenaxbd.com/shop?offer=1');
  assert.equal(defaults.persistentMenu[2].url, 'https://test.kenaxbd.com/contact');

  // 4. URL validation rejects unsafe schemes
  assert.equal(isValidMessengerMenuUrl('https://kenaxbd.com/shop'), true);
  assert.equal(isValidMessengerMenuUrl('http://localhost:3000/shop'), true);
  assert.equal(isValidMessengerMenuUrl('/contact'), true);
  assert.equal(isValidMessengerMenuUrl('//evil.example/x'), false);
  assert.equal(isValidMessengerMenuUrl('javascript:alert(1)'), false);
  assert.equal(isValidMessengerMenuUrl('data:text/html,<script>'), false);
  assert.equal(isValidMessengerMenuUrl(''), false);

  // 5. Normalization caps ice breakers (4), custom quick replies (6), persistent menu (5)
  const overCap = normalizeMessengerButtonsConfig({
    iceBreakers: Array.from({ length: 7 }, (_, i) => ({
      id: `ib-${i}`,
      question: `Q${i}`,
      enabled: true,
      replyMode: i % 2 === 0 ? 'fixed' : 'ai',
      fixedReply: `Reply ${i}`,
      payload: `IB_${i}`,
    })),
    quickReplies: [
      { id: 'qr-popular', label: 'জনপ্রিয় পণ্য দেখান', enabled: false, payload: 'QR_POPULAR_PRODUCTS', isDefault: true },
      ...Array.from({ length: 9 }, (_, i) => ({
        id: `qr-custom-${i}`,
        label: `কাস্টম ${i}`,
        enabled: true,
        payload: `QR_C_${i}`,
        isDefault: false,
      })),
    ],
    persistentMenu: Array.from({ length: 8 }, (_, i) => ({
      id: `pm-${i}`,
      title: `Menu ${i}`,
      url: `https://kenaxbd.com/${i}`,
      enabled: true,
    })),
  });
  assert.equal(overCap.iceBreakers.length, 4);
  assert.equal(overCap.quickReplies.find((q) => q.id === 'qr-popular')?.enabled, false);
  assert.equal(overCap.quickReplies.filter((q) => !q.isDefault).length, 6);
  assert.equal(overCap.quickReplies.filter((q) => q.isDefault).length, 4);
  assert.equal(overCap.persistentMenu.length, 5);

  // 6. Honest sync status: saving locally NEVER claims 'synced'
  const savedOnce = sanitizeMessengerButtonsForSave(defaults, null, {
    updatedBy: 'Owner',
    nowIso: '2027-01-02T03:00:00.000Z',
  });
  assert.equal(savedOnce.messengerSyncStatus, 'not_synced');
  const syncAfterSave = resolveMessengerSyncDisplay(savedOnce);
  assert.equal(syncAfterSave.status, 'not_synced');
  assert.equal(syncAfterSave.labelBn, 'Messenger-এ এখনো সেট হয়নি');

  // If Worker later sets synced with matching hash -> shows synced
  const syncedHash = computeMessengerButtonsConfigHash(savedOnce);
  const workerSynced = {
    ...savedOnce,
    messengerSyncStatus: 'synced' as const,
    messengerSyncedAt: '2027-01-02T03:05:00.000Z',
    messengerSyncedConfigHash: syncedHash,
  };
  assert.equal(resolveMessengerSyncDisplay(workerSynced).status, 'synced');
  assert.equal(resolveMessengerSyncDisplay(workerSynced).labelBn, 'Messenger-এ সেট হয়েছে');

  // Subsequent owner edit flips status honestly to out_of_sync
  const editedAfterSync = sanitizeMessengerButtonsForSave(
    {
      ...workerSynced,
      iceBreakers: workerSynced.iceBreakers.map((ib, idx) =>
        idx === 0 ? { ...ib, fixedReply: 'ঢাকায় ৮০ টাকা, বাইরে ১৪০ টাকা।' } : ib
      ),
    },
    workerSynced,
    { updatedBy: 'Owner', nowIso: '2027-01-02T03:10:00.000Z' }
  );
  assert.equal(editedAfterSync.messengerSyncStatus, 'out_of_sync');
  assert.equal(resolveMessengerSyncDisplay(editedAfterSync).status, 'out_of_sync');

  // Worker sync error shows error honestly
  const errored = {
    ...savedOnce,
    messengerSyncStatus: 'error' as const,
    messengerSyncError: 'Graph API token expired',
  };
  assert.equal(resolveMessengerSyncDisplay(errored).status, 'error');
  assert.equal(resolveMessengerSyncDisplay(errored).detailBn, 'Graph API token expired');

  // 7. Static source & wiring checks
  const sectionSrc = read('src/components/admin/chatbot/MessengerButtonsSection.tsx');
  assert.ok(sectionSrc.includes('Messenger বাটন'), 'Section title missing');
  assert.ok(sectionSrc.includes('শুরুর প্রশ্ন'), 'Ice breakers label missing');
  assert.ok(sectionSrc.includes('উত্তরের বাটন'), 'Quick replies label missing');
  assert.ok(sectionSrc.includes('স্থায়ী মেনু'), 'Persistent menu label missing');
  assert.ok(sectionSrc.includes('নিজের সেট করা উত্তর'), 'Fixed reply field label missing');
  assert.ok(sectionSrc.includes('সেট করা উত্তর যাবে'), 'Fixed reply mode button missing');
  assert.ok(sectionSrc.includes('AI উত্তর দেবে'), 'AI reply mode button missing');
  assert.ok(sectionSrc.includes('messenger-phone-preview'), 'Phone preview missing');
  assert.ok(sectionSrc.includes('messenger-buttons-save-status'), 'Separate save status missing');
  assert.ok(sectionSrc.includes('messenger-buttons-sync-status'), 'Separate Messenger sync status missing');

  const settingsSrc = read('src/components/admin/chatbot/ChatBotSettingsPanel.tsx');
  assert.ok(settingsSrc.includes('<MessengerButtonsSection'), 'MessengerButtonsSection not mounted');

  const adminSrc = read('src/components/admin/AdminChatBot.tsx');
  assert.ok(adminSrc.includes('handleSaveMessengerButtons'), 'handleSaveMessengerButtons missing');
  assert.ok(adminSrc.includes('messengerButtons: sanitized'), 'messengerButtons not persisted');

  const serverSrc = read('src/server/chatBotRoutes.ts');
  assert.ok(serverSrc.includes('body.messengerButtons'), 'Server route must sanitize messengerButtons');

  console.log('PASS prompt137-messenger-buttons-settings');
  process.exit(0);
}

run();
