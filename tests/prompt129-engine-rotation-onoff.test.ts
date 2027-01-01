import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  canToggleEngineEnabled,
  DEFAULT_ENGINE_ENABLED,
  formatCooldownRemainingBn,
  getRotationKeyForEngine,
  isEngineTruthfullyConnected,
  LAST_ENGINE_GUARD_MESSAGE_BN,
  normalizeEngineEnabled,
  QUOTA_ROTATION_HELPER_BN,
  resolveEffectiveActiveEngineKey,
  resolveEngineCooldownRemainingMs,
  ROTATION_ENGINE_ORDER,
} from '../src/lib/aiEngineRotation.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { ChatBotServerStore } from '../src/db/chatBotStore.ts';
import { mountChatBotAndAiBrainRoutes } from '../src/server/chatBotRoutes.ts';

async function run() {
  console.log('1. Testing quota rotation order & normalization...');
  assert.deepEqual(ROTATION_ENGINE_ORDER, ['xadik', 'gemini', 'builtin']);
  assert.deepEqual(DEFAULT_ENGINE_ENABLED, { xadik: true, gemini: true, builtin: true });
  assert.deepEqual(normalizeEngineEnabled(undefined), { xadik: true, gemini: true, builtin: true });
  assert.deepEqual(normalizeEngineEnabled({ xadik: false, gemini: true }), {
    xadik: false,
    gemini: true,
    builtin: true,
  });

  assert.equal(getRotationKeyForEngine('xadik_ai'), 'xadik');
  assert.equal(getRotationKeyForEngine('brain-xadik-ai'), 'xadik');
  assert.equal(getRotationKeyForEngine('gemini'), 'gemini');
  assert.equal(getRotationKeyForEngine('brain-gemini'), 'gemini');
  assert.equal(getRotationKeyForEngine('kenax'), 'builtin');
  assert.equal(getRotationKeyForEngine('brain-kenax-default'), 'builtin');
  assert.equal(getRotationKeyForEngine('openai'), null);
  assert.equal(getRotationKeyForEngine('off'), null);

  console.log('2. Testing truthful connection state (no fake connected without key/connection)...');
  assert.equal(
    isEngineTruthfullyConnected('xadik_ai', { brain: { isConnected: false }, xadikSnapConnected: false }),
    false
  );
  assert.equal(
    isEngineTruthfullyConnected('xadik_ai', { brain: { isConnected: true } }),
    true
  );
  assert.equal(
    isEngineTruthfullyConnected('gemini', { brain: { hasKey: false }, keyStatus: { configured: false } }),
    false
  );
  assert.equal(
    isEngineTruthfullyConnected('gemini', { keyStatus: { configured: true, hasKey: true, maskedKey: 'AIza••••1234' } }),
    true
  );
  // Placeholder 'Built-in KenaX engine' without real key MUST NOT report connected
  assert.equal(
    isEngineTruthfullyConnected('kenax', {
      brain: { isBuiltIn: true, isConnected: true, hasKey: false, maskedKey: 'Built-in KenaX engine' },
      keyStatus: { configured: false, hasKey: false, maskedKey: '' },
    }),
    false
  );
  assert.equal(
    isEngineTruthfullyConnected('kenax', {
      keyStatus: { configured: true, hasKey: true, maskedKey: 'AIza••••9999' },
    }),
    true
  );

  console.log('3. Testing separate "সক্রিয়" badge & quota rotation resolution...');
  const allThreeConnected = [
    { registryKey: 'xadik_ai', brainId: 'brain-xadik-ai', isConnected: true, cooldownRemainingMs: 0 },
    { registryKey: 'gemini', brainId: 'brain-gemini', isConnected: true, cooldownRemainingMs: 0 },
    { registryKey: 'kenax', brainId: 'brain-kenax-default', isConnected: true, cooldownRemainingMs: 0 },
    { registryKey: 'openai', brainId: 'brain-openai', isConnected: false, cooldownRemainingMs: 0 },
  ];

  // All 3 connected & ON -> XADIK AI is first in rotation
  assert.equal(
    resolveEffectiveActiveEngineKey({
      engines: allThreeConnected,
      engineEnabled: { xadik: true, gemini: true, builtin: true },
    }),
    'xadik_ai'
  );

  // Turn OFF XADIK AI -> active moves immediately to Google Gemini
  assert.equal(
    resolveEffectiveActiveEngineKey({
      engines: allThreeConnected,
      engineEnabled: { xadik: false, gemini: true, builtin: true },
    }),
    'gemini'
  );

  // Turn OFF XADIK + Gemini -> active moves to KenaX Built-in
  assert.equal(
    resolveEffectiveActiveEngineKey({
      engines: allThreeConnected,
      engineEnabled: { xadik: false, gemini: false, builtin: true },
    }),
    'kenax'
  );

  // Quota cooldown on XADIK -> shifts to Gemini; once cooldown passes -> returns to XADIK
  const withCooldown = [
    { registryKey: 'xadik_ai', brainId: 'brain-xadik-ai', isConnected: true, cooldownRemainingMs: 420_000 },
    { registryKey: 'gemini', brainId: 'brain-gemini', isConnected: true, cooldownRemainingMs: 0 },
    { registryKey: 'kenax', brainId: 'brain-kenax-default', isConnected: true, cooldownRemainingMs: 0 },
  ];
  assert.equal(
    resolveEffectiveActiveEngineKey({
      engines: withCooldown,
      engineEnabled: { xadik: true, gemini: true, builtin: true },
    }),
    'gemini'
  );
  assert.equal(formatCooldownRemainingBn(420_000), '৭ মিনিট');

  // Cooldown timestamp helper
  const now = Date.now();
  assert.ok(
    resolveEngineCooldownRemainingMs('xadik_ai', {
      cooldownsMap: { xadik_ai: now + 5 * 60_000 },
      nowMs: now,
    }) > 290_000
  );
  assert.equal(
    resolveEngineCooldownRemainingMs('gemini', {
      cooldownsMap: { xadik_ai: now + 5 * 60_000 },
      nowMs: now,
    }),
    0
  );

  // Global OFF mode
  assert.equal(
    resolveEffectiveActiveEngineKey({
      engines: allThreeConnected,
      engineEnabled: { xadik: true, gemini: true, builtin: true },
      isGlobalOffMode: true,
    }),
    'off'
  );

  // Non-rotation engine explicitly active & connected
  assert.equal(
    resolveEffectiveActiveEngineKey({
      engines: [
        ...allThreeConnected.slice(0, 3),
        { registryKey: 'openai', brainId: 'brain-openai', isConnected: true, cooldownRemainingMs: 0 },
      ],
      engineEnabled: { xadik: true, gemini: true, builtin: true },
      preferredActiveKey: 'openai',
    }),
    'openai'
  );

  console.log('4. Testing Last-ON guard ("কমপক্ষে একটি ইঞ্জিন চালু রাখুন")...');
  // Can turn off 1
  assert.equal(
    canToggleEngineEnabled({ xadik: true, gemini: true, builtin: true }, 'xadik', false).allowed,
    true
  );
  // Can turn off 2
  assert.equal(
    canToggleEngineEnabled({ xadik: false, gemini: true, builtin: true }, 'gemini', false).allowed,
    true
  );
  // Cannot turn off the last remaining ON engine
  const blockedLast = canToggleEngineEnabled(
    { xadik: false, gemini: false, builtin: true },
    'builtin',
    false
  );
  assert.equal(blockedLast.allowed, false);
  assert.equal(blockedLast.message, LAST_ENGINE_GUARD_MESSAGE_BN);

  // Turning ON is always allowed
  assert.equal(
    canToggleEngineEnabled({ xadik: false, gemini: false, builtin: true }, 'xadik', true).allowed,
    true
  );
  // Allowed if global OFF mode is active
  assert.equal(
    canToggleEngineEnabled({ xadik: false, gemini: false, builtin: true }, 'builtin', false, {
      isGlobalOffMode: true,
    }).allowed,
    true
  );

  console.log('5. Testing SiteSettings sanitization preserves engineEnabled...');
  const sanitized = sanitizeSiteSettings({
    siteName: 'KenaX BD',
    engineEnabled: { xadik: false, gemini: true, builtin: true },
  });
  assert.deepEqual(sanitized.engineEnabled, { xadik: false, gemini: true, builtin: true });

  console.log('6. Testing Express dev key-status truth + DELETE key + settings persistence...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-p129-'));
  const store = new ChatBotServerStore(tmpDir);
  const app = express();
  app.use(express.json());
  const mockAuth: express.RequestHandler = (req, _res, next) => {
    (req as any).verifiedStaff = { staffId: 's1', name: 'Owner', email: 'owner@test.bd', role: 'super_admin' };
    next();
  };
  mountChatBotAndAiBrainRoutes({
    app,
    requireAuthenticatedStaff: mockAuth,
    requireSuperAdminStaff: mockAuth,
    checkIsEnvPreview: () => true,
    getLiveProducts: async () => [],
    getBlockedIpsSet: () => new Set(),
    recordServerActivityLog: () => {},
    deleteTestOrdersOnServer: () => 0,
    store,
  });
  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const prevEnvGemini = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    // Initially without saved key or env key -> both gemini & kenax_default are NOT configured
    const ksInitial = await (await fetch(`${baseUrl}/api/admin/ai-assistant/key-status`)).json();
    assert.equal(ksInitial.providers.gemini.configured, false);
    assert.equal(ksInitial.providers.kenax_default.configured, false);

    // Save a Gemini key -> kenax_default inherits or gemini shows configured=true
    const saveRes = await fetch(`${baseUrl}/api/admin/ai-assistant/save-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'gemini', model: 'gemini-helium', apiKey: 'AIzaTestKey1234567890' }),
    });
    assert.equal(saveRes.status, 200);

    const ksAfterSave = await (await fetch(`${baseUrl}/api/admin/ai-assistant/key-status`)).json();
    assert.equal(ksAfterSave.providers.gemini.configured, true);
    assert.equal(ksAfterSave.providers.gemini.hasKey, true);
    assert.equal(ksAfterSave.providers.kenax_default.configured, true);

    // Delete Gemini key explicitly
    const delRes = await fetch(`${baseUrl}/api/admin/ai-assistant/key/gemini`, { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    const delData = await delRes.json();
    assert.equal(delData.ok, true);

    const ksAfterDelete = await (await fetch(`${baseUrl}/api/admin/ai-assistant/key-status`)).json();
    assert.equal(ksAfterDelete.providers.gemini.configured, false);
    assert.equal(ksAfterDelete.providers.gemini.hasKey, false);

    // PUT chatbot/settings preserves engineEnabled
    const putRes = await fetch(`${baseUrl}/api/admin/chatbot/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engineEnabled: { xadik: true, gemini: false, builtin: true } }),
    });
    const putData = await putRes.json();
    assert.deepEqual(putData.settings.engineEnabled, { xadik: true, gemini: false, builtin: true });
  } finally {
    if (prevEnvGemini !== undefined) {
      process.env.GEMINI_API_KEY = prevEnvGemini;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('7. Testing ChatBotSettingsPanel & AdminChatBot UI invariants...');
  const panelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/chatbot/ChatBotSettingsPanel.tsx'),
    'utf8'
  );
  const adminSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminChatBot.tsx'),
    'utf8'
  );

  // Required Prompt 129 labels & copy
  for (const requiredText of [
    'কোটা রোটেশন',
    'QUOTA_ROTATION_HELPER_BN',
    'সংযুক্ত',
    'সংযুক্ত নয়',
    'সক্রিয়',
    'বন্ধ',
    'চালু',
    'সংযোগ মুছুন',
    'সেভ করুন',
    'এই ইঞ্জিন সক্রিয় করুন',
    'কানেকশন টেস্ট',
    'ইন্টিগ্রেশন',
    'কাস্টম Endpoint',
    'শব্দ ও AI হ্যান্ডওভার',
    'দোকানের তথ্য',
    'টেস্ট ডেটা মুছুন',
  ]) {
    assert.ok(panelSrc.includes(requiredText), `ChatBotSettingsPanel.tsx missing "${requiredText}"`);
  }
  assert.ok(
    QUOTA_ROTATION_HELPER_BN.includes('একটির কোটা শেষ হলে পরের চালু ইঞ্জিন উত্তর দেবে'),
    'Quota helper copy must match Bangla spec'
  );

  // Anti-slop: NO beige/cream boxes, NO border-l-4 / border-l-[3px]
  for (const banned of ['#FAF8F4', '#FAF6ED', '#E7E2D9', '#DDD6C9', '#F3F0EA', 'border-l-4', 'border-l-[3px]']) {
    assert.ok(!panelSrc.includes(banned), `ChatBotSettingsPanel.tsx must not contain ${banned}`);
  }

  // Lazy code-splitting preserved
  assert.ok(
    adminSrc.includes("lazyWithRetry(() =>\n  import('./chatbot/ChatBotSettingsPanel')"),
    'AdminChatBot must keep ChatBotSettingsPanel lazy-loaded'
  );

  console.log('✅ ALL PROMPT 129 TESTS PASSED!');
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Test failed:', err);
    process.exit(1);
  });
