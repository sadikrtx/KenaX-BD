import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => store.set(k, String(v)),
  removeItem: (k: string) => store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => Array.from(store.keys())[i] ?? null,
  get length() {
    return store.size;
  },
};
(globalThis as any).window = {
  localStorage: (globalThis as any).localStorage,
  location: { origin: 'https://test.kenaxbd.com', hostname: 'test.kenaxbd.com', protocol: 'https:' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  removeEventListener: () => {},
  CustomEvent: class CustomEvent {
    type: string;
    detail?: any;
    constructor(type: string, init?: any) {
      this.type = type;
      this.detail = init?.detail;
    }
  },
};
(globalThis as any).CustomEvent = (globalThis as any).window.CustomEvent;

const root = process.cwd();
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

async function run() {
  const {
    PHOTO_VISION_KEY_SLOT,
    deleteAiEngineConnection,
    saveAiAssistantProviderKey,
    testAiAssistantConnection,
  } = await import('../src/lib/chatBotApiClient');

  // 1. Distinct slot name
  assert.equal(PHOTO_VISION_KEY_SLOT, 'photoVision');

  const origFetch = globalThis.fetch;
  let lastUrl = '';
  let lastMethod = '';
  let lastBody: any = null;

  // 2. Save goes to existing /api/admin/ai-assistant/save-key with provider: 'photoVision'
  globalThis.fetch = (async (input: any, init: any) => {
    lastUrl = String(input);
    lastMethod = String(init?.method || 'GET');
    lastBody = init?.body ? JSON.parse(String(init.body)) : null;
    return new Response(
      JSON.stringify({
        ok: true,
        provider: 'photoVision',
        configured: true,
        maskedKey: 'AIza••••9876',
        updatedAt: '2027-01-02T01:45:00.000Z',
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as any;

  const saveRes = await saveAiAssistantProviderKey({
    provider: PHOTO_VISION_KEY_SLOT,
    model: 'gemini-4-hydrogen',
    apiKey: 'AIzaFakeTestKey9876',
  });
  assert.ok(lastUrl.endsWith('/api/admin/ai-assistant/save-key'));
  assert.equal(lastMethod, 'POST');
  assert.equal(lastBody.provider, 'photoVision');
  assert.equal(lastBody.model, 'gemini-4-hydrogen');
  assert.equal(lastBody.apiKey, 'AIzaFakeTestKey9876');
  assert.equal(saveRes.ok, true);
  assert.equal(saveRes.configured, true);
  assert.equal(saveRes.maskedKey, 'AIza••••9876');
  // Never store key in localStorage
  for (const [, val] of store.entries()) {
    assert.ok(!val.includes('AIzaFakeTestKey9876'), 'Raw API key leaked to localStorage!');
  }

  // 3. Honest failure when server rejects save (e.g. Worker route not yet supporting photoVision)
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ ok: false, error: 'Invalid provider' }), {
      status: 400,
      headers: { 'content-type': 'application/json' },
    })) as any;
  const failSave = await saveAiAssistantProviderKey({
    provider: PHOTO_VISION_KEY_SLOT,
    model: 'gemini-4-hydrogen',
    apiKey: 'AIzaFakeTestKey9876',
  });
  assert.equal(failSave.ok, false);
  assert.equal(failSave.configured, false);
  assert.equal(failSave.error, 'Invalid provider');

  // 4. Connection test calls /api/admin/ai-assistant/test-connection with provider: 'photoVision'
  globalThis.fetch = (async (input: any, init: any) => {
    lastUrl = String(input);
    lastBody = init?.body ? JSON.parse(String(init.body)) : null;
    return new Response(
      JSON.stringify({ ok: false, message: 'ছবি চেনার কী দেওয়া হয়নি' }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as any;
  const testRes = await testAiAssistantConnection({
    provider: PHOTO_VISION_KEY_SLOT,
    model: 'gemini-4-hydrogen',
  });
  assert.ok(lastUrl.endsWith('/api/admin/ai-assistant/test-connection'));
  assert.equal(lastBody.provider, 'photoVision');
  assert.equal(testRes.ok, false);
  assert.equal(testRes.message, 'ছবি চেনার কী দেওয়া হয়নি');

  // 5. Delete calls DELETE /api/admin/ai-assistant/key/photoVision
  globalThis.fetch = (async (input: any, init: any) => {
    lastUrl = String(input);
    lastMethod = String(init?.method || 'GET');
    return new Response(
      JSON.stringify({ ok: true, provider: 'photoVision', message: 'মুছে ফেলা হয়েছে' }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    );
  }) as any;
  const delRes = await deleteAiEngineConnection(PHOTO_VISION_KEY_SLOT);
  assert.ok(lastUrl.endsWith('/api/admin/ai-assistant/key/photoVision'));
  assert.equal(lastMethod, 'DELETE');
  assert.equal(delRes.ok, true);

  globalThis.fetch = origFetch;

  // 6. Server isolation invariants (Express routes)
  const serverRoutes = read('src/server/chatBotRoutes.ts');
  assert.ok(serverRoutes.includes("photoVision: {"), 'photoVision slot missing in PROVIDER_BRAIN_IDS');
  assert.ok(serverRoutes.includes("id: 'ai-setup-photo-vision'"), 'photoVision brain id missing');
  assert.ok(
    serverRoutes.includes("b.id !== 'ai-setup-photo-vision'"),
    'photoVision must be excluded from listBrains engine routes'
  );
  assert.ok(
    serverRoutes.includes('b.id !== PHOTO_VISION_BRAIN_ID'),
    'photoVision must be excluded from kenax_default gemini fallback'
  );
  assert.ok(
    serverRoutes.includes("providerKey !== PHOTO_VISION_SLOT && meta.envKey"),
    'photoVision test-connection must never fall back to GEMINI_API_KEY env'
  );
  assert.ok(
    serverRoutes.includes("if (providerKey === PHOTO_VISION_SLOT)"),
    'photoVision must be blocked in simulate route'
  );

  // 7. UI invariants
  const sectionSrc = read('src/components/admin/chatbot/PhotoVisionKeySection.tsx');
  assert.ok(sectionSrc.includes('ছবি চেনার কী'), 'Section title missing');
  assert.ok(
    sectionSrc.includes('শুধু customer ছবি পাঠালে product চিনতে ব্যবহার হবে, reply-তে না'),
    'Helper text missing'
  );
  assert.ok(sectionSrc.includes('ছবি চেনার কী দেওয়া হয়নি'), 'Honest empty state missing');
  assert.ok(sectionSrc.includes('সংরক্ষিত'), 'Saved state label missing');
  assert.ok(sectionSrc.includes('type={showKey ? \'text\' : \'password\'}'), 'Masked eye toggle missing');
  assert.ok(sectionSrc.includes('photo-vision-confirm-'), 'Replace/delete confirm modal missing');
  assert.ok(sectionSrc.includes('সংযোগ পরীক্ষা'), 'Connection test button missing');
  assert.ok(!sectionSrc.includes('localStorage'), 'Component must never store key in localStorage');
  assert.ok(!sectionSrc.includes('console.log'), 'Component must never log key');
  assert.ok(!sectionSrc.includes('firestore'), 'Component must never write key to plain Firestore');

  const settingsSrc = read('src/components/admin/chatbot/ChatBotSettingsPanel.tsx');
  assert.ok(settingsSrc.includes('<PhotoVisionKeySection'), 'PhotoVisionKeySection not mounted');
  assert.ok(
    settingsSrc.includes('aiKeyStatuses[PHOTO_VISION_KEY_SLOT]'),
    'Must read isolated photoVision key status'
  );

  console.log('PASS prompt132-photo-vision-key-slot');
  process.exit(0);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
