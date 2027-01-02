import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  addEngineToChannelPool,
  AI_ROUTING_CHANNELS,
  assignSingleEngineToChannel,
  buildUnifiedEnginesList,
  createCustomEngineId,
  maskApiKeyLast4Only,
  moveOrderItem,
  normalizeAiChannelRouting,
  normalizeCustomAiEngines,
  removeEngineFromChannelPool,
  removeEngineFromRouting,
  reorderChannelPoolEngine,
  setChannelAssignmentMode,
  switchGlobalRoutingMode,
  validateChannelEngineRouting,
} from '../src/lib/channelEngineRouting.ts';
import { sanitizeSiteSettings } from '../src/utils/sanitizeSiteSettings.ts';
import { ChatBotServerStore } from '../src/db/chatBotStore.ts';
import { mountChatBotAndAiBrainRoutes } from '../src/server/chatBotRoutes.ts';

async function run() {
  console.log('1. Testing strict last-4 API key masking (no prefix / full key leaked)...');
  assert.equal(maskApiKeyLast4Only('AIzaSyD-SecretPrefix-9876'), '••••9876');
  assert.equal(maskApiKeyLast4Only('sk-proj-abc123XYZ456'), '••••Z456');
  assert.equal(maskApiKeyLast4Only('AIza••••1234'), '••••1234');
  assert.equal(maskApiKeyLast4Only('Built-in KenaX engine'), '');
  assert.equal(maskApiKeyLast4Only(''), '');

  console.log('2. Testing unlimited named custom engines (3+ added alongside core 3)...');
  const id1 = createCustomEngineId('Messenger Gemini 1');
  const id2 = createCustomEngineId('OpenAI Sales');
  const id3 = createCustomEngineId('Grok Fast');
  const id4 = createCustomEngineId('Claude VIP');
  assert.ok(new Set([id1, id2, id3, id4]).size === 4);

  const normalizedEngines = normalizeCustomAiEngines([
    {
      id: id1,
      name: 'মেসেঞ্জার জেমিনি',
      providerType: 'gemini',
      model: 'gemini-helium',
      enabled: true,
      hasKey: true,
      maskedKey: 'AIza••••4321',
      apiKey: 'AIzaSySecretThatMustBeStripped4321',
    },
    {
      id: id2,
      name: 'সেলস OpenAI',
      providerType: 'openai',
      model: 'gpt-4o-mini',
      enabled: true,
      hasKey: true,
      maskedKey: '••••7788',
    },
    {
      id: id3,
      name: 'কমেন্ট Grok',
      providerType: 'grok',
      model: 'grok-4.7',
      enabled: true,
      hasKey: true,
      maskedKey: '••••9900',
    },
    {
      id: id4,
      name: 'ভিআইপি Claude',
      providerType: 'claude',
      model: 'claude-sonnet-5-6',
      enabled: false,
      hasKey: true,
      maskedKey: '••••5566',
    },
  ]);

  assert.equal(normalizedEngines.length, 4);
  assert.equal(normalizedEngines[0].maskedKey, '••••4321', 'Must keep only last 4 chars');
  assert.equal(
    'apiKey' in (normalizedEngines[0] as any),
    false,
    'Raw apiKey must NEVER survive normalization'
  );

  console.log('3. Testing Global / Per-channel Single / Per-channel Pool / Mixed routing modes...');
  const baseEngines = [{ id: 'xadik_ai' }, { id: 'gemini' }, { id: 'kenax' }, ...normalizedEngines];
  let routing = normalizeAiChannelRouting(undefined, baseEngines);
  assert.equal(routing.mode, 'global');
  assert.equal(routing.globalOrder.length, 7);

  // Reorder global list
  const movedOrder = moveOrderItem(routing.globalOrder, 3, 0);
  assert.equal(movedOrder[0], id1);
  routing = { ...routing, globalOrder: movedOrder };

  // Switch to Per-channel single (Storefront=xadik_ai, Messenger=gemini, Comments=id3, WhatsApp=id2)
  routing = switchGlobalRoutingMode(routing, 'per_channel_single');
  assert.equal(routing.mode, 'per_channel_single');
  routing = assignSingleEngineToChannel(routing, 'storefront', 'xadik_ai');
  routing = assignSingleEngineToChannel(routing, 'messenger', 'gemini');
  routing = assignSingleEngineToChannel(routing, 'comments', id3);
  routing = assignSingleEngineToChannel(routing, 'whatsapp', id2);
  routing = assignSingleEngineToChannel(routing, 'instagram', 'kenax');
  assert.equal(routing.channels.storefront.engineIds[0], 'xadik_ai');
  assert.equal(routing.channels.messenger.engineIds[0], 'gemini');
  assert.equal(routing.channels.comments.engineIds[0], id3);
  assert.equal(routing.channels.whatsapp.engineIds[0], id2);

  // Mix: make Messenger a 2-engine pool (id1 -> id2) while Storefront stays single (xadik_ai)!
  routing = setChannelAssignmentMode(routing, 'messenger', 'pool');
  routing = assignSingleEngineToChannel(routing, 'storefront', 'xadik_ai');
  routing = removeEngineFromChannelPool(routing, 'messenger', 'gemini');
  routing = addEngineToChannelPool(routing, 'messenger', id1);
  routing = addEngineToChannelPool(routing, 'messenger', id2);
  // Reorder Messenger pool
  const mPoolIdx1 = routing.channels.messenger.engineIds.indexOf(id2);
  routing = reorderChannelPoolEngine(routing, 'messenger', mPoolIdx1, 0);
  assert.equal(routing.channels.messenger.mode, 'pool');
  assert.equal(routing.channels.messenger.engineIds[0], id2);
  assert.equal(routing.channels.storefront.mode, 'single');
  assert.equal(routing.channels.storefront.engineIds[0], 'xadik_ai');

  // Switch back to Global and then back to Per-channel pool — channel selections must remain!
  routing = switchGlobalRoutingMode(routing, 'global');
  assert.equal(routing.mode, 'global');
  assert.equal(routing.channels.comments.engineIds[0], id3);

  console.log('4. Testing validation when a channel has NO ON engine...');
  const unified = buildUnifiedEnginesList({
    brains: [
      {
        id: 'brain-xadik-ai',
        name: 'XADIK AI',
        provider: 'xadik_ai',
        connectionMethod: 'widget',
        model: 'xadik-bot-v2',
        isConnected: true,
        hasKey: false,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'brain-gemini',
        name: 'Google Gemini',
        provider: 'gemini',
        connectionMethod: 'api_key',
        model: 'gemini-helium',
        isConnected: true,
        hasKey: true,
        maskedKey: 'AIza••••1111',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'brain-kenax-default',
        name: 'KenaX Built-in',
        provider: 'kenax',
        connectionMethod: 'api_key',
        model: 'gemini-helium',
        isConnected: true,
        hasKey: true,
        maskedKey: 'AIza••••2222',
        createdAt: '',
        updatedAt: '',
      },
    ],
    engineEnabled: { xadik: true, gemini: true, builtin: true },
    customAiEngines: normalizedEngines,
    globalOrder: routing.globalOrder,
    xadikSnapConnected: true,
  });

  // Assign OFF custom engine (id4) ONLY to Instagram in single mode -> validation must flag Instagram!
  let testOffRouting = switchGlobalRoutingMode(routing, 'per_channel_single');
  testOffRouting = assignSingleEngineToChannel(testOffRouting, 'instagram', id4);
  const valRes = validateChannelEngineRouting(testOffRouting, unified);
  assert.equal(valRes.hasErrors, true);
  assert.equal(valRes.byChannel.instagram?.severity, 'error');
  assert.ok(valRes.byChannel.instagram?.messageBn.includes('কোনো চালু (ON) ইঞ্জিন নেই'));

  // Deleting custom engine cleans globalOrder and channel pools
  const cleanedRouting = removeEngineFromRouting(testOffRouting, id4);
  assert.equal(cleanedRouting.globalOrder.includes(id4), false);
  assert.equal(cleanedRouting.channels.instagram.engineIds.includes(id4), false);

  console.log('5. Testing SiteSettings sanitization & reload preservation...');
  const sanitizedSettings = sanitizeSiteSettings({
    siteName: 'KenaX BD',
    customAiEngines: normalizedEngines,
    aiChannelRouting: routing,
  });
  assert.equal(sanitizedSettings.customAiEngines?.length, 4);
  assert.equal(sanitizedSettings.aiChannelRouting?.channels.comments.engineIds[0], id3);
  assert.equal(sanitizedSettings.customAiEngines?.[0].maskedKey, '••••4321');
  assert.equal(AI_ROUTING_CHANNELS.length, 5);

  console.log('6. Testing Express customEngine_* vault (last-4 mask only) & settings persistence...');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kenax-p148-'));
  const store = new ChatBotServerStore(tmpDir);
  const app = express();
  app.use(express.json());
  const mockAuth: express.RequestHandler = (req, _res, next) => {
    (req as any).verifiedStaff = {
      staffId: 's1',
      name: 'Owner',
      email: 'owner@test.bd',
      role: 'super_admin',
    };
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
  try {
    const rawSecret = 'sk-super-secret-value-5678';
    const saveRes = await fetch(`${baseUrl}/api/admin/ai-assistant/save-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: id2,
        providerType: 'openai',
        engineName: 'সেলস OpenAI',
        model: 'gpt-4o-mini',
        apiKey: rawSecret,
      }),
    });
    assert.equal(saveRes.status, 200);
    const saveJson: any = await saveRes.json();
    assert.equal(saveJson.ok, true);
    assert.equal(saveJson.maskedKey, '••••5678', 'Server save-key must return ONLY last 4 chars');
    assert.equal(JSON.stringify(saveJson).includes(rawSecret), false);

    const statusJson: any = await (await fetch(`${baseUrl}/api/admin/ai-assistant/key-status`)).json();
    assert.equal(statusJson.providers[id2].configured, true);
    assert.equal(statusJson.providers[id2].maskedKey, '••••5678');
    assert.equal(JSON.stringify(statusJson).includes(rawSecret), false);

    // Settings PUT sanitizes customAiEngines & preserves aiChannelRouting
    const putJson: any = await (
      await fetch(`${baseUrl}/api/admin/chatbot/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customAiEngines: [
            {
              id: id2,
              name: 'সেলস OpenAI',
              providerType: 'openai',
              model: 'gpt-4o-mini',
              enabled: true,
              hasKey: true,
              maskedKey: 'sk-proj••••5678',
            },
          ],
          aiChannelRouting: routing,
        }),
      })
    ).json();
    assert.equal(putJson.ok, true);
    assert.equal(putJson.settings.customAiEngines[0].maskedKey, '••••5678');
    assert.equal(putJson.settings.aiChannelRouting.channels.whatsapp.engineIds[0], id2);

    // Delete custom engine key cleanly
    const delJson: any = await (
      await fetch(`${baseUrl}/api/admin/ai-assistant/key/${encodeURIComponent(id2)}`, {
        method: 'DELETE',
      })
    ).json();
    assert.equal(delJson.ok, true);
    const statusAfterDel: any = await (await fetch(`${baseUrl}/api/admin/ai-assistant/key-status`)).json();
    assert.equal(statusAfterDel.providers[id2].configured, false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('7. Testing UI component & wiring invariants...');
  const studioSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/chatbot/EngineRoutingStudioSection.tsx'),
    'utf8'
  );
  const modalSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/chatbot/AddEditCustomEngineModal.tsx'),
    'utf8'
  );
  const settingsPanelSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/chatbot/ChatBotSettingsPanel.tsx'),
    'utf8'
  );
  const adminSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/admin/AdminChatBot.tsx'),
    'utf8'
  );

  for (const token of [
    'add-custom-engine-btn',
    'routing-mode-selector',
    'unified-engines-list',
    'channel-cards-grid',
    'confirm-delete-custom-engine-dialog',
    'backdrop-blur',
    'draggable',
    'গ্লোবাল রোটেশন',
    'প্রতি চ্যানেলে ১টি',
    'প্রতি চ্যানেলে পুল',
  ]) {
    assert.ok(studioSrc.includes(token), `EngineRoutingStudioSection missing "${token}"`);
  }
  assert.ok(modalSrc.includes('maskApiKeyLast4Only'));
  assert.ok(modalSrc.includes('custom-engine-test-btn'));
  assert.ok(settingsPanelSrc.includes('<EngineRoutingStudioSection'));
  assert.ok(adminSrc.includes('customAiEngines') && adminSrc.includes('aiChannelRouting'));

  for (const banned of ['border-l-4', 'border-l-[3px]', '#FAF8F4', '#FAF6ED']) {
    assert.ok(!studioSrc.includes(banned), `EngineRoutingStudioSection must not contain ${banned}`);
    assert.ok(!modalSrc.includes(banned), `AddEditCustomEngineModal must not contain ${banned}`);
  }

  console.log('✅ ALL PROMPT 148 TESTS PASSED!');
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ Test failed:', err);
    process.exit(1);
  });
