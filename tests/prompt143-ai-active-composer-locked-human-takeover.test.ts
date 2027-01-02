import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

const panelSrc = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');

// 1. Exact locked placeholder & state synchronization with banner
assert.match(
  panelSrc,
  /AI উত্তর দিচ্ছে — লিখতে নিজে হ্যান্ডেল করুন চাপুন/,
  'Missing exact Prompt 143 locked composer placeholder'
);
assert.match(
  panelSrc,
  /const isActiveConvHumanMode = Boolean\(\s*activeConv && activeConv\.humanTakeover && !activeConvCountdown\?\.expired\s*\);/,
  'Human mode derivation must match InboxThreadHandlerBanner countdown expiry logic'
);
assert.match(
  panelSrc,
  /const isAiActiveLocked = Boolean\(activeConv && !isActiveConvHumanMode\);/,
  'isAiActiveLocked must lock composer whenever conversation is in AI mode'
);
assert.match(
  panelSrc,
  /const isComposerLocked = isWhatsAppBlockedByUnverified \|\| isAiActiveLocked;/,
  'isComposerLocked must combine WhatsApp unverified and AI active lock states'
);

// 2. Prominent takeover bar inside locked composer
assert.match(panelSrc, /data-testid="composer-ai-locked-bar"/);
assert.match(panelSrc, /data-testid="composer-takeover-btn"/);
assert.match(panelSrc, /নিজে হ্যান্ডেল করুন/);
assert.match(panelSrc, /AI চালু করুন/);

// 3. Textarea + all composer toolbar buttons disabled when locked
assert.match(panelSrc, /data-testid="chat-composer-input"[\s\S]{0,180}disabled=\{isComposerLocked\}/);
assert.match(panelSrc, /data-testid="chat-composer-input"[\s\S]{0,220}readOnly=\{isAiActiveLocked\}/);
assert.match(panelSrc, /data-testid="chat-composer-product-btn"[\s\S]{0,120}disabled=\{isComposerLocked\}/);
assert.match(panelSrc, /data-testid="chat-quick-reply-settings-btn"[\s\S]{0,120}disabled=\{isComposerLocked\}/);
assert.match(panelSrc, /onClick=\{\(\) => fileInputRef\.current\?\.click\(\)\}/);
assert.match(panelSrc, /disabled=\{isComposerLocked\}[\s\S]{0,120}onClick=\{\(\) => fileInputRef\.current\?\.click\(\)\}/);
assert.match(panelSrc, /disabled=\{isComposerLocked\}[\s\S]{0,120}onClick=\{\(\) => setShowEmojiPicker/);
assert.match(panelSrc, /open=\{showProductPicker && !isAiActiveLocked\}/);
assert.match(panelSrc, /showEmojiPicker && !isComposerLocked/);

// 4. Hard handler guards prevent typing/sending while AI active
assert.match(panelSrc, /const handleComposerTextChange = \(val: string\) => \{\s*if \(isComposerLocked\) return;/);
assert.match(panelSrc, /const handleComposerKeyDown = \(e: React\.KeyboardEvent<HTMLTextAreaElement>\) => \{\s*if \(isComposerLocked\) \{\s*e\.preventDefault\(\);\s*return;\s*\}/);
assert.match(panelSrc, /const submitComposerReply = async \(\) => \{[\s\S]{0,160}if \(isAiActiveLocked\)/);
assert.match(panelSrc, /const handleToggleProductPicker = \(\) => \{[\s\S]{0,120}if \(isAiActiveLocked\)/);
assert.match(panelSrc, /const isSlashPickerOpen =[\s\S]{0,160}!isComposerLocked;/);
assert.match(panelSrc, /const canSend =[\s\S]{0,180}!isComposerLocked;/);

// 5. Draft preservation across toggles and conversation switches + wa- persistence across reload
assert.match(panelSrc, /draftsByConvIdRef/);
assert.match(panelSrc, /kenax_wa_thread_overrides/);

console.log('Prompt 143 tests passed!');
process.exit(0);
