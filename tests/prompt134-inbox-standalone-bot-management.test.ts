import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildAdminUrlWithDestination,
  parseAdminTabFromLocation,
  resolveAdminTabAlias,
} from '../src/utils/adminRoutingGuard';

function read(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

function run() {
  console.log('Testing Prompt 134 standalone inbox & bot management separation...');

  const sidebarSrc = read('src/components/admin/AdminSidebar.tsx');
  const headerSrc = read('src/components/admin/AdminHeader.tsx');
  const catalogSrc = read('src/utils/adminTabCatalog.ts');
  const portalSrc = read('src/components/AdminPortal.tsx');
  const adminChatBotSrc = read('src/components/admin/AdminChatBot.tsx');
  const inboxPanelSrc = read('src/components/admin/chatbot/ChatBotConversationsPanel.tsx');

  // 1. Route & sidebar separation
  assert.equal(resolveAdminTabAlias('chat-bot-management'), 'chat-bot-management');
  assert.equal(resolveAdminTabAlias('bot-management'), 'chat-bot-management');
  assert.equal(resolveAdminTabAlias('chat-bot'), 'chat-bot');
  assert.equal(
    parseAdminTabFromLocation('/admin/chat-bot-management', ''),
    'chat-bot-management'
  );
  assert.equal(parseAdminTabFromLocation('/admin/chat-bot', ''), 'chat-bot');
  assert.equal(
    buildAdminUrlWithDestination('https://test.kenax.local/admin/chat-bot', {
      tab: 'chat-bot-management',
    }),
    '/admin/chat-bot-management'
  );

  assert.ok(sidebarSrc.includes("'chat-bot-management'"), 'AdminSidebar must include chat-bot-management');
  assert.ok(
    headerSrc.includes("case 'chat-bot': return isBn ? 'ইনবক্স' : 'Inbox';"),
    'AdminHeader must title chat-bot as ইনবক্স'
  );
  assert.ok(
    headerSrc.includes("case 'chat-bot-management': return isBn ? 'বট ব্যবস্থাপনা' : 'Bot Management';"),
    'AdminHeader must title chat-bot-management as বট ব্যবস্থাপনা'
  );
  assert.ok(
    catalogSrc.includes("id: 'chat-bot'") && catalogSrc.includes("labelBn: 'ইনবক্স'"),
    'Sidebar catalog must label chat-bot as ইনবক্স'
  );
  assert.ok(
    catalogSrc.includes("id: 'chat-bot-management'") &&
      catalogSrc.includes("labelBn: 'বট ব্যবস্থাপনা'"),
    'Sidebar catalog must have separate বট ব্যবস্থাপনা menu item'
  );
  assert.ok(
    portalSrc.includes("'chat-bot-management': 'chatbot.ai'"),
    'AdminPortal must protect chat-bot-management with chatbot.ai permission'
  );
  assert.ok(
    portalSrc.includes("mode={currentTab === 'chat-bot-management' ? 'management' : 'inbox'}"),
    'AdminPortal must route chat-bot to inbox mode and chat-bot-management to management mode'
  );

  // 2. Standalone Inbox: NO tab bar, full height, single gear button with unanswered badge
  const inboxBranchMatch = adminChatBotSrc.match(/if \(mode === 'inbox'\) \{([\s\S]*?)return \(\s*<div className="space-y-3/);
  assert.ok(inboxBranchMatch, 'AdminChatBot must have an explicit standalone mode === inbox branch');
  const inboxBranch = inboxBranchMatch[1];
  assert.ok(!inboxBranch.includes('<nav'), 'Standalone inbox branch must NOT render a tab bar');
  assert.ok(
    inboxBranch.includes('fullHeightMode'),
    'Standalone inbox branch must pass fullHeightMode to ChatBotConversationsPanel'
  );
  assert.ok(
    inboxBranch.includes('onOpenBotManagement='),
    'Standalone inbox branch must wire onOpenBotManagement link'
  );
  assert.ok(
    inboxBranch.includes('unansweredTruthCount={unansweredTruthCount}'),
    'Standalone inbox branch must pass unansweredTruthCount to show badge'
  );

  assert.ok(
    inboxPanelSrc.includes('data-testid="inbox-open-bot-management-btn"'),
    'Inbox Row 1 header must render bot management gear button'
  );
  assert.ok(
    inboxPanelSrc.includes('data-testid="inbox-bot-management-badge"'),
    'Inbox bot management button must render unanswered badge when count > 0'
  );
  assert.ok(
    inboxPanelSrc.includes("h-[calc(100dvh-146px)] md:h-[calc(100dvh-104px)] lg:h-[calc(100dvh-96px)] min-h-[520px] max-h-none"),
    'Inbox fullHeightMode must expand inbox height'
  );

  // 3. Management page: exact 5 sub-tab order, back link, nested দরদাম & রুল ও টেস্টার inside সেটিংস ও বট
  const ordersIdx = adminChatBotSrc.indexOf("{ key: 'orders', label: 'বটের অর্ডার'");
  const unansweredIdx = adminChatBotSrc.indexOf("label: 'উত্তর হয়নি'");
  const knowledgeIdx = adminChatBotSrc.indexOf("{ key: 'knowledge', label: 'জ্ঞান ভান্ডার'");
  const memoryIdx = adminChatBotSrc.indexOf("{ key: 'memory', label: 'মেমরি'");
  const settingsIdx = adminChatBotSrc.indexOf("{ key: 'settings', label: 'সেটিংস ও বট'");
  assert.ok(
    ordersIdx > 0 &&
      ordersIdx < unansweredIdx &&
      unansweredIdx < knowledgeIdx &&
      knowledgeIdx < memoryIdx &&
      memoryIdx < settingsIdx,
    'Management sub-tabs must appear in exact order: বটের অর্ডার, উত্তর হয়নি, জ্ঞান ভান্ডার, মেমরি, সেটিংস ও বট'
  );

  assert.ok(
    adminChatBotSrc.includes('ইনবক্সে ফিরুন') &&
      adminChatBotSrc.includes('data-testid="bot-management-back-to-inbox-btn"'),
    'Bot management page must have clear ইনবক্সে ফিরুন back link'
  );

  const settingsBlockMatch = adminChatBotSrc.match(
    /\{activeSubTab === 'settings' && \(([\s\S]*?)\{\(activeSubTab === 'memory'/
  );
  assert.ok(settingsBlockMatch, 'Settings sub-tab block must exist');
  const settingsBlock = settingsBlockMatch[1];
  assert.ok(
    settingsBlock.includes('<ChatBotSettingsPanel') &&
      settingsBlock.includes('<ChatBotNegotiationPanel') &&
      settingsBlock.includes('<ChatBotRuleMatrixPanel'),
    'সেটিংস ও বট must contain বট ও ইঞ্জিন, দরদাম, and রুল ও টেস্টার panels'
  );
  assert.ok(
    adminChatBotSrc.includes("{ key: 'negotiation', label: 'দরদাম'") &&
      adminChatBotSrc.includes("{ key: 'rules', label: 'রুল ও টেস্টার'"),
    'Nested settings sub-sections must be labeled দরদাম and রুল ও টেস্টার'
  );

  // Quick reply settings jump from inbox navigates straight to management -> settings -> rules -> quickReplies
  assert.ok(
    adminChatBotSrc.includes("rulesSection: 'quickReplies'") &&
      adminChatBotSrc.includes("settingsSection: 'rules'"),
    'Quick reply settings button must deep-link to management -> settings -> rules -> quickReplies'
  );

  console.log('✅ ALL PROMPT 134 STANDALONE INBOX & BOT MANAGEMENT INVARIANTS PASSED!');
  process.exit(0);
}

run();
