import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function run() {
  console.log('Testing Prompt 130 Settings & Bot premium rebuild invariants...');

  const adminSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminChatBot.tsx'),
    'utf8'
  );
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/chatbot/ChatBotSettingsPanel.tsx'),
    'utf8'
  );

  // 1. Desktop width & distributed tab bar
  assert.ok(
    adminSrc.includes('lg:flex-1 lg:justify-center') && adminSrc.includes('lg:w-full'),
    'AdminChatBot sub-tabs must distribute across desktop width with no empty right gutter'
  );
  assert.ok(
    adminSrc.includes("activeSubTab === 'settings'") &&
      !adminSrc.includes("activeSubTab === 'settings' ||\n            activeSubTab === 'memory'"),
    'Settings tab must render full-width rather than constrained inside max-w-[960px]'
  );
  assert.ok(
    !adminSrc.includes('from-[#FFF9EC]'),
    'Tab bar mobile fade must match clean slate admin canvas rather than cream #FFF9EC'
  );

  // 2. Two-column desktop layout >= 1100px with mobile summary-first order
  assert.ok(
    panelSrc.includes('min-[1100px]:grid-cols-[minmax(0,1.62fr)_minmax(340px,1fr)]'),
    'ChatBotSettingsPanel must use 62%/38% two-column grid at >=1100px'
  );
  assert.ok(
    panelSrc.includes('order-1 min-[1100px]:order-2 min-[1100px]:sticky'),
    'Right summary column must be sticky on desktop and appear first on mobile'
  );
  assert.ok(
    panelSrc.includes('order-2 min-[1100px]:order-1'),
    'Left main column must appear second on mobile and first on desktop'
  );

  // 3. ONE status header & rotation strip (duplicate কোটা রোটেশন card removed)
  const quotaCount = (panelSrc.match(/কোটা রোটেশন/g) || []).length;
  assert.equal(quotaCount, 1, 'কোটা রোটেশন should appear exactly once (inside unified status summary)');
  assert.ok(panelSrc.includes('KenaX AI Bot'), 'Unified status header must show KenaX AI Bot');
  assert.ok(
    !panelSrc.includes('কোটা রোটেশনে অংশগ্রহণ'),
    'Duplicate inner rotation switch inside expanded card must be removed'
  );

  // 4. Primary vs Other engines split + Bangla labels
  assert.ok(panelSrc.includes('প্রধান ইঞ্জিন'), 'Primary engines heading missing');
  assert.ok(panelSrc.includes('অন্যান্য ইঞ্জিন'), 'Other engines heading missing');
  assert.ok(!panelSrc.includes('label="Pending"'), 'Raw English "Pending" switch label must be replaced');
  assert.ok(
    panelSrc.includes('চ্যাটে পেন্ডিং অর্ডার নেবে'),
    'Bangla pending-order switch label missing'
  );
  assert.ok(!panelSrc.includes('XADIK Dashboard'), 'Use Bangla "XADIK ড্যাশবোর্ড"');
  assert.ok(panelSrc.includes('XADIK ড্যাশবোর্ড'), 'Bangla XADIK ড্যাশবোর্ড link missing');
  assert.ok(panelSrc.includes('XADIK থেকে বদলান'), 'Locked bot name explanation missing');
  assert.ok(panelSrc.includes("'ইংরেজি'"), 'Language selector must use Bangla label ইংরেজি');

  // 5. Collapsed-by-default Advanced group + char count + separated danger zone
  assert.ok(panelSrc.includes('অ্যাডভান্সড'), 'Advanced collapsible group missing');
  assert.ok(panelSrc.includes('অক্ষর'), 'Character count in Bangla missing');
  assert.ok(panelSrc.includes('সংযোগ বিচ্ছিন্ন করুন'), 'Separated danger zone heading missing');

  // 6. Anti-slop cleanliness preserved
  for (const banned of [
    '#FAF8F4',
    '#FAF6ED',
    '#E7E2D9',
    '#DDD6C9',
    '#F3F0EA',
    'border-l-4',
    'border-l-[3px]',
    'bg-teal-50/40',
  ]) {
    assert.ok(!panelSrc.includes(banned), `ChatBotSettingsPanel must not contain ${banned}`);
  }

  console.log('✅ ALL PROMPT 130 REBUILD INVARIANTS PASSED!');
}

run();
