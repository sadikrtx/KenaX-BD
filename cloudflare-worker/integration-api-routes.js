// Integration API (TEST only, native Worker implementation).
//
// Root cause of the 404s: the integration API only ever existed as the
// Firebase function museIntegrationApi (functions/index.js), which is not
// deployed and cannot deploy on the TEST project's Spark plan. It was
// never part of this Worker, so /api/integration/* hit the 404 handler.
//
// This module implements the same contract natively in the Worker:
//   /api/integration/*            -> TEST (legacy unprefixed)
//   /test/api/integration/*       -> TEST
//   /production/api/integration/* -> 503 not configured (TEST-only)
// Auth: X-API-Key header, sha256 hex compared with
// integration_secrets/muse_connector.apiKeyHash (same as functions/index.js).
// Firestore access uses the Worker secret FIREBASE_SERVICE_ACCOUNT_JSON_TEST
// (service-account JSON for the TEST project only). Without it, routes
// return an honest 503 instead of 404.

import {
  readXadikHandshakeState,
  revokeXadikStoredKey,
  verifyIncomingXadikApiKey,
  writeXadikHandshakeState,
} from './xadik-handshake.js';
import {
  appendChatExchange,
  deleteCustomerMemory,
  findOwnCustomerMemoryByPhone,
  loadBotOrdersStore,
  loadChatbotRulesStore,
  loadChatbotSettingsStore,
  loadKnowledgeStore,
  loadMemoryStore,
  normalizeBdPhone11,
  readActiveEngine,
  recordBotOrderInStore,
  deleteKnowledgeItem,
  saveChatbotRulesStore,
  saveChatbotSettingsStore,
  upsertCustomerMemory,
  upsertKnowledgeItem,
} from './chatbot-stores.js';

const TEST_PROJECT_ID = 'gen-lang-client-0077501500';
let cachedToken = null;

function jsonResponse(request, status, payload) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers':
      'Content-Type, Authorization, Accept, X-API-Key, X-Store-API-Key, X-Xadik-Handshake-Secret',
    'Access-Control-Max-Age': '86400',
  };
  const origin = request.headers.get('Origin');
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToDer(pem) {
  const body = pem.replace(/-----BEGIN PRIVATE KEY-----/, '').replace(/-----END PRIVATE KEY-----/, '').replace(/\s+/g, '');
  const bin = atob(body);
  const der = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) der[i] = bin.charCodeAt(i);
  return der.buffer;
}

async function getAccessToken(sa) {
  if (cachedToken && cachedToken.exp > Date.now() + 60000) return cachedToken.token;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const claim = b64url(new TextEncoder().encode(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })));
  const key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(header + '.' + claim));
  const jwt = header + '.' + claim + '.' + b64url(sig);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + encodeURIComponent(jwt),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error('oauth_token_failed');
  cachedToken = { token: data.access_token, exp: Date.now() + (data.expires_in || 3600) * 1000 };
  return cachedToken.token;
}

function decodeValue(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return null;
}

function decodeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}

function decodeDoc(doc) {
  const id = String(doc.name || '').split('/').pop();
  return { id, ...decodeFields(doc.fields || {}) };
}

async function firestoreGet(token, path) {
  const res = await fetch('https://firestore.googleapis.com/v1/projects/' + TEST_PROJECT_ID + '/databases/(default)/documents/' + path, {
    headers: { Authorization: 'Bearer ' + token },
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function listCollection(token, collection, limit) {
  const { status, data } = await firestoreGet(token, collection + '?pageSize=' + limit);
  if (status !== 200) throw new Error('firestore_' + collection + '_' + status);
  return (data.documents || []).map(decodeDoc);
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text || '').trim()));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parseLimit(url, fallback, max) {
  const n = Number(url.searchParams.get('limit'));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}

function sortByDateDesc(items) {
  const ts = (x) => Date.parse(x.createdAt || x.timestamp || x.updatedAt || x.date || '') || 0;
  return items.sort((a, b) => ts(b) - ts(a));
}

export async function handleIntegrationApiRequest(request, env = {}, fetchImpl = fetch) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  let route = null;
  if (pathname.startsWith('/api/integration/')) route = pathname.slice('/api/integration'.length);
  else if (pathname.startsWith('/test/api/integration/')) route = pathname.slice('/test/api/integration'.length);
  else if (pathname.startsWith('/production/api/integration/') || pathname === '/production/api/integration') {
    return jsonResponse(request, 503, { ok: false, error: 'integration_api_production_not_configured', message: 'Production integration API is not configured on this Worker yet.' });
  } else return null;

  if (request.method === 'OPTIONS') {
    return jsonResponse(request, 200, { ok: true, connected: false, botOnline: false, error: null });
  }

  const xadikPostOnlyRoutes = new Set([
    '/xadik/confirm',
    '/xadik/disconnect',
    '/xadik/sync-message',
  ]);
  const xadikGetOrPostRoutes = new Set([
    '/xadik/sync-settings',
    '/xadik/sync-templates',
    '/xadik/sync-memory',
    '/xadik/sync-knowledge',
    '/xadik/sync-order',
  ]);
  if (xadikPostOnlyRoutes.has(route)) {
    if (request.method !== 'POST') return jsonResponse(request, 405, { ok: false, connected: false, botOnline: false, error: 'method_not_allowed' });
  } else if (xadikGetOrPostRoutes.has(route)) {
    if (request.method !== 'GET' && request.method !== 'POST') {
      return jsonResponse(request, 405, { ok: false, connected: false, botOnline: false, error: 'method_not_allowed' });
    }
  } else if (request.method !== 'GET') {
    return jsonResponse(request, 405, { ok: false, connected: false, botOnline: false, error: 'method_not_allowed' });
  }

  const provided = request.headers.get('x-api-key') || request.headers.get('x-store-api-key') || '';
  const xadikKeyValid = provided ? await verifyIncomingXadikApiKey(env, 'test', provided, fetchImpl) : false;

  const rawSecret = env.FIREBASE_SERVICE_ACCOUNT_JSON_TEST;
  let sa = null;
  if (rawSecret) {
    try { sa = JSON.parse(rawSecret); } catch { sa = null; }
  }
  const hasValidTestSa = Boolean(sa && sa.project_id === TEST_PROJECT_ID && sa.client_email && sa.private_key);

  if (!xadikKeyValid && !hasValidTestSa) {
    if (!rawSecret) {
      return jsonResponse(request, 503, { ok: false, error: 'integration_secret_not_configured', message: 'Worker secret FIREBASE_SERVICE_ACCOUNT_JSON_TEST is not set yet.' });
    }
    if (!sa) {
      return jsonResponse(request, 503, { ok: false, error: 'integration_secret_invalid' });
    }
    return jsonResponse(request, 503, { ok: false, error: 'integration_secret_project_mismatch', message: 'Secret must be a service-account JSON for the TEST project.' });
  }

  try {
    let token = null;
    if (hasValidTestSa) {
      token = await getAccessToken(sa);
    }

    if (!xadikKeyValid) {
      const secretDoc = await firestoreGet(token, 'integration_secrets/muse_connector');
      let expectedHash = secretDoc.status === 200 ? String(decodeFields(secretDoc.data.fields || {}).apiKeyHash || '').toLowerCase() : '';
      if (!expectedHash && env.INTEGRATION_API_KEY_TEST) expectedHash = await sha256Hex(env.INTEGRATION_API_KEY_TEST);
      if (!expectedHash) return jsonResponse(request, 503, { ok: false, error: 'integration_connector_not_configured' });
      if (!provided || !timingSafeEqual(expectedHash, await sha256Hex(provided))) {
        return jsonResponse(request, 401, { ok: false, error: 'unauthorized' });
      }
    }

    if (route === '/health') {
      return jsonResponse(request, 200, { ok: true, status: 'ok', service: 'kenax-integration', environment: 'test', project: TEST_PROJECT_ID, timestamp: new Date().toISOString() });
    }

    if (route === '/permissions') {
      let permissions = {};
      if (token) {
        const permDoc = await firestoreGet(token, 'settings/musePermissions');
        if (permDoc.status === 200) {
          const decoded = decodeFields(permDoc.data.fields || {});
          for (const [k, v] of Object.entries(decoded)) {
            if (typeof v === 'boolean') permissions[k] = v;
          }
        }
      }
      const xadikState = await readXadikHandshakeState(env, 'test', fetchImpl);
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        project: TEST_PROJECT_ID,
        permissions,
        storeConnectEnabled: true,
        xadikConfirmed: xadikState.xadikConfirmed,
        timestamp: new Date().toISOString(),
      });
    }

    if (route === '/xadik/confirm') {
      const body = await request.json().catch(() => ({}));
      const current = await readXadikHandshakeState(env, 'test', fetchImpl);
      const bodyWidgetId = String(body.widgetId || body.storeId || current.widgetId || '').trim();
      if (!bodyWidgetId || (current.widgetId && bodyWidgetId !== current.widgetId)) {
        return jsonResponse(request, 400, { ok: false, connected: false, botOnline: false, error: 'widget_id_mismatch' });
      }
      const nowIso = new Date().toISOString();
      const nextBotOnline = body.botOnline !== false;
      const incomingBotName = String(body.botName || body.assistantName || body.displayName || '').trim().slice(0, 80);
      const incomingLogo = String(body.botLogoUrl || body.logoUrl || body.avatarUrl || '').trim();
      const safeLogo = /^https:\/\//i.test(incomingLogo) ? incomingLogo.slice(0, 400) : current.botLogoUrl || '';
      const saved = await writeXadikHandshakeState(
        env,
        'test',
        {
          ...current,
          widgetId: bodyWidgetId,
          widgetEnabled: true,
          xadikConfirmed: true,
          stickyConnected: true,
          manuallyDisconnected: false,
          stale: false,
          botOnline: nextBotOnline,
          botName: incomingBotName || current.botName || '',
          botLogoUrl: safeLogo,
          productsSynced: Number.isFinite(Number(body.productsSynced)) ? Number(body.productsSynced) : current.productsSynced,
          healthScore: body.healthScore ? String(body.healthScore).slice(0, 32) : current.healthScore,
          remoteStatus: 'connected',
          healthChecked: Boolean(body.healthChecked ?? true),
          permissionsChecked: Boolean(body.permissionsChecked ?? true),
          lastCheckedAt: nowIso,
          lastSyncedAt: nowIso,
          lastActivityAt: body.lastActivityAt ? String(body.lastActivityAt) : nowIso,
          lastConnectedAt: nowIso,
          lastError: '',
          lastErrorCode: '',
        },
        fetchImpl
      );
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        connected: saved.state.xadikConfirmed,
        botOnline: saved.state.botOnline,
        botName: saved.state.botName || '',
        botLogoUrl: saved.state.botLogoUrl || '',
        error: null,
        status: saved.state.status,
        widgetId: saved.state.widgetId,
        confirmedAt: nowIso,
      });
    }

    if (route === '/xadik/disconnect') {
      const current = await readXadikHandshakeState(env, 'test', fetchImpl);
      await revokeXadikStoredKey(env, 'test', fetchImpl);
      const nowIso = new Date().toISOString();
      await writeXadikHandshakeState(
        env,
        'test',
        {
          ...current,
          widgetEnabled: false,
          xadikConfirmed: false,
          stickyConnected: false,
          manuallyDisconnected: true,
          stale: false,
          botOnline: false,
          remoteStatus: 'disconnected',
          apiKeyConfigured: false,
          apiKeyLast4: '',
          healthChecked: false,
          permissionsChecked: false,
          lastCheckedAt: nowIso,
          lastSyncedAt: nowIso,
          lastDisconnectedAt: nowIso,
          lastError: 'Disconnected from XADIK AI dashboard.',
          lastErrorCode: 'remote_disconnected',
        },
        fetchImpl
      );
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        connected: false,
        botOnline: false,
        error: null,
        status: 'disconnected',
        disconnectedAt: nowIso,
      });
    }

    // ── Two-Way Per-Store Sync Routes (TEST only, idempotent, deduplicated) ──
    if (route === '/xadik/sync-message' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const xadikState = await readXadikHandshakeState(env, 'test', fetchImpl);
      const bodyWidgetId = String(body.widgetId || body.storeId || xadikState.widgetId || '').trim();
      if (xadikState.widgetId && bodyWidgetId && bodyWidgetId !== xadikState.widgetId) {
        return jsonResponse(request, 400, { ok: false, error: 'widget_id_mismatch' });
      }
      const sender = String(body.sender || 'customer').trim().toLowerCase();
      const text = String(body.text || body.message || '').trim();
      const extId = String(body.externalMessageId || body.messageId || '').trim();
      if (!text && !body.customerText && !body.botReplyText && !body.staffReplyText) {
        return jsonResponse(request, 400, { ok: false, error: 'empty_message' });
      }
      const conv = await appendChatExchange(
        env,
        'test',
        {
          conversationId: body.conversationId || body.threadId || (bodyWidgetId ? `xadik-${bodyWidgetId}-${body.customerPhone || 'visitor'}` : undefined),
          customerText: body.customerText ?? (sender === 'customer' ? text : ''),
          botReplyText: body.botReplyText ?? (sender === 'bot' || sender === 'ai' ? text : ''),
          staffReplyText: body.staffReplyText ?? (sender === 'staff' || sender === 'human' || sender === 'agent' ? text : ''),
          staffName: body.staffName || (sender === 'human' || sender === 'staff' ? 'XADIK Human Agent' : undefined),
          customerExternalMessageId: sender === 'customer' ? extId : body.customerExternalMessageId,
          botExternalMessageId: sender === 'bot' || sender === 'ai' ? extId : body.botExternalMessageId,
          staffExternalMessageId: sender === 'staff' || sender === 'human' || sender === 'agent' ? extId : body.staffExternalMessageId,
          customerName: body.customerName,
          customerPhone: body.customerPhone,
          sourceBot: sender === 'human' || sender === 'staff' || sender === 'agent' ? 'human' : 'xadik_ai',
          sourceBotLabel: sender === 'human' || sender === 'staff' || sender === 'agent' ? 'Human' : 'XADIK',
          botId: 'brain-xadik-ai',
          botName: 'XADIK AI',
          forceBotMessage: sender === 'bot' || sender === 'ai',
          syncStatus: 'synced',
          timestamp: body.timestamp,
          isTest: true,
        },
        request,
        fetchImpl
      );
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        synced: true,
        conversationId: conv.id,
        messageCount: conv.messageCount,
        sourceBot: conv.sourceBot,
        sourceBotLabel: conv.sourceBotLabel,
      });
    }

    if (route === '/xadik/sync-settings') {
      if (request.method === 'GET') {
        const [settings, activeEngine, xadikState] = await Promise.all([
          loadChatbotSettingsStore(env, 'test', fetchImpl),
          readActiveEngine(env, 'test', fetchImpl),
          readXadikHandshakeState(env, 'test', fetchImpl),
        ]);
        return jsonResponse(request, 200, {
          ok: true,
          environment: 'test',
          settings,
          activeEngine,
          botName: xadikState.botName || '',
          botLogoUrl: xadikState.botLogoUrl || '',
        });
      }
      const body = await request.json().catch(() => ({}));
      const incoming = body.settings && typeof body.settings === 'object' ? body.settings : body;
      const result = await saveChatbotSettingsStore(
        env,
        'test',
        { ...incoming, updatedBy: 'xadik', respectLww: Boolean(body.respectLww ?? true) },
        fetchImpl
      );
      // Mirror merchant botName & HTTPS botLogoUrl straight into handshake state so storefront & Settings update in one refresh
      const nextBotName = String(incoming.botName ?? body.botName ?? '').trim().slice(0, 80);
      const rawLogo = String(incoming.botLogoUrl ?? body.botLogoUrl ?? '').trim();
      const safeLogo = rawLogo && /^https:\/\//i.test(rawLogo) && rawLogo.length <= 500 ? rawLogo : '';
      if (nextBotName || safeLogo || incoming.botName === '' || incoming.botLogoUrl === '') {
        const curState = await readXadikHandshakeState(env, 'test', fetchImpl);
        await writeXadikHandshakeState(
          env,
          'test',
          {
            ...curState,
            ...(nextBotName ? { botName: nextBotName } : {}),
            ...(rawLogo ? { botLogoUrl: safeLogo } : {}),
            lastSyncedAt: new Date().toISOString(),
          },
          fetchImpl
        );
      }
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        applied: result.applied,
        settings: result.settings,
        ...(nextBotName ? { botName: nextBotName } : {}),
        ...(safeLogo ? { botLogoUrl: safeLogo } : {}),
      });
    }

    if (route === '/xadik/sync-templates') {
      if (request.method === 'GET') {
        const rules = await loadChatbotRulesStore(env, 'test', fetchImpl);
        return jsonResponse(request, 200, { ok: true, environment: 'test', ...rules });
      }
      const body = await request.json().catch(() => ({}));
      const saved = await saveChatbotRulesStore(
        env,
        'test',
        {
          rules: body.rules || body.templates,
          guardrails: body.guardrails,
          orderFlow: body.orderFlow,
          fallbackMessage: body.fallbackMessage,
          mergeById: body.mergeById !== false,
          updatedBy: 'xadik',
        },
        fetchImpl
      );
      return jsonResponse(request, 200, { ok: true, environment: 'test', synced: true, ...saved });
    }

    if (route === '/xadik/sync-memory') {
      if (request.method === 'GET') {
        const mem = await loadMemoryStore(env, 'test', fetchImpl);
        return jsonResponse(request, 200, {
          ok: true,
          environment: 'test',
          count: mem.items.length,
          backfilledAt: mem.backfilledAt || null,
          lastBackfillCount: Number(mem.lastBackfillCount || 0),
          items: mem.items,
        });
      }
      const body = await request.json().catch(() => ({}));
      const action = String(body.action || '').trim().toLowerCase();
      if (action === 'delete' || body.deleted === true) {
        const rawPhones = Array.isArray(body.phones)
          ? body.phones
          : body.phone || body.customerPhone
            ? [body.phone || body.customerPhone]
            : [];
        let deletedCount = 0;
        for (const p of rawPhones) {
          deletedCount += await deleteCustomerMemory(env, 'test', p, fetchImpl);
        }
        return jsonResponse(request, 200, {
          ok: true,
          environment: 'test',
          synced: true,
          action: 'delete',
          deletedCount,
        });
      }
      const list = Array.isArray(body.items) ? body.items : Array.isArray(body.memories) ? body.memories : [body];
      let syncedCount = 0;
      let deletedCount = 0;
      const syncedItems = [];
      for (const entry of list.slice(0, 100)) {
        if (!entry) continue;
        const phoneKey = normalizeBdPhone11(entry.phone || entry.customerPhone || entry.customerMobile);
        if (!phoneKey) continue;
        if (entry.deleted === true || entry.action === 'delete') {
          deletedCount += await deleteCustomerMemory(env, 'test', phoneKey, fetchImpl);
          continue;
        }
        const existing = await findOwnCustomerMemoryByPhone(env, 'test', phoneKey, fetchImpl);
        if (
          existing?.updatedAt &&
          entry.updatedAt &&
          String(entry.updatedAt) < String(existing.updatedAt) &&
          body.respectLww !== false
        ) {
          syncedItems.push(existing);
          continue;
        }
        const saved = await upsertCustomerMemory(
          env,
          'test',
          {
            ...entry,
            phone: phoneKey,
            source: 'xadik',
            engineKey: 'xadik_ai',
            sourceBot: 'xadik_ai',
            syncStatus: 'synced',
            isTest: true,
          },
          fetchImpl
        );
        if (saved) {
          syncedCount += 1;
          syncedItems.push(saved);
        }
      }
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        synced: true,
        syncedCount,
        deletedCount,
        items: syncedItems,
      });
    }

    if (route === '/xadik/sync-knowledge') {
      if (request.method === 'GET') {
        const kn = await loadKnowledgeStore(env, 'test', fetchImpl);
        return jsonResponse(request, 200, {
          ok: true,
          environment: 'test',
          count: kn.items.length,
          items: kn.items,
        });
      }
      const body = await request.json().catch(() => ({}));
      const action = String(body.action || '').trim().toLowerCase();
      if (action === 'delete' || body.deleted === true) {
        const ids = Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [];
        let deletedCount = 0;
        for (const id of ids) {
          deletedCount += await deleteKnowledgeItem(env, 'test', id, fetchImpl);
        }
        return jsonResponse(request, 200, { ok: true, environment: 'test', synced: true, action: 'delete', deletedCount });
      }
      const list = Array.isArray(body.items) ? body.items : Array.isArray(body.entries) ? body.entries : [body];
      let syncedCount = 0;
      let deletedCount = 0;
      const syncedItems = [];
      for (const entry of list.slice(0, 100)) {
        if (!entry) continue;
        if (entry.deleted === true || entry.action === 'delete') {
          if (entry.id) deletedCount += await deleteKnowledgeItem(env, 'test', entry.id, fetchImpl);
          continue;
        }
        const saved = await upsertKnowledgeItem(
          env,
          'test',
          {
            ...entry,
            source: 'xadik',
            engineKey: 'xadik_ai',
            syncStatus: 'synced',
            isTest: true,
          },
          fetchImpl
        );
        if (saved.ok && saved.item) {
          syncedCount += 1;
          syncedItems.push(saved.item);
        }
      }
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        synced: true,
        syncedCount,
        deletedCount,
        items: syncedItems,
      });
    }

    if (route === '/xadik/sync-order') {
      if (request.method === 'GET') {
        const store = await loadBotOrdersStore(env, 'test', fetchImpl);
        return jsonResponse(request, 200, { ok: true, environment: 'test', count: store.items.length, orders: store.items });
      }
      const body = await request.json().catch(() => ({}));
      const res = await recordBotOrderInStore(
        env,
        'test',
        {
          ...body,
          orderId: body.orderId || body.id,
          sourceBot: 'xadik_ai',
          sourceBotLabel: 'XADIK',
          botId: 'brain-xadik-ai',
          botName: 'XADIK AI',
          syncStatus: 'synced',
          isTest: true,
        },
        fetchImpl
      );
      if (!res.ok) return jsonResponse(request, 400, { ok: false, error: res.error });
      if (body.conversationId) {
        await appendChatExchange(
          env,
          'test',
          {
            conversationId: body.conversationId,
            customerName: res.order.customerName,
            customerPhone: res.order.customerPhone,
            orderId: res.order.orderId,
            outcome: 'ordered',
            sourceBot: 'xadik_ai',
            sourceBotLabel: 'XADIK',
            syncStatus: 'synced',
            isTest: true,
          },
          request,
          fetchImpl
        );
      }
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        synced: true,
        duplicate: res.duplicate,
        order: res.order,
      });
    }

    if (!token) {
      return jsonResponse(request, 503, { ok: false, error: 'integration_secret_not_configured', message: 'Worker secret FIREBASE_SERVICE_ACCOUNT_JSON_TEST is not set yet.' });
    }
    if (route === '/orders') {
      const orders = sortByDateDesc(await listCollection(token, 'orders', parseLimit(url, 50, 200)));
      return jsonResponse(request, 200, { ok: true, environment: 'test', count: orders.length, orders });
    }
    if (route.startsWith('/orders/')) {
      const id = decodeURIComponent(route.slice('/orders/'.length));
      const { status, data } = await firestoreGet(token, 'orders/' + encodeURIComponent(id));
      if (status === 404) return jsonResponse(request, 404, { ok: false, error: 'order_not_found' });
      if (status !== 200) throw new Error('firestore_orders_' + status);
      return jsonResponse(request, 200, { ok: true, environment: 'test', order: decodeDoc(data) });
    }
    if (route === '/products' || route === '/inventory') {
      const products = await listCollection(token, 'products', parseLimit(url, 200, 500));
      let draftCount = 0;
      let archivedCount = 0;
      let inactiveCount = 0;
      for (const p of products) {
        const st = String(p?.status || '').toLowerCase();
        if (st === 'draft') draftCount += 1;
        else if (st === 'archived' || st === 'deleted') archivedCount += 1;
        else if (p?.isActive === false || p?.published === false) inactiveCount += 1;
      }
      const excludedCount = draftCount + archivedCount + inactiveCount;
      const activeCount = Math.max(0, products.length - excludedCount);
      return jsonResponse(request, 200, {
        ok: true,
        environment: 'test',
        count: products.length,
        totalCount: products.length,
        activeCount,
        sellableCount: activeCount,
        draftCount,
        archivedCount,
        inactiveCount,
        excludedCount,
        exclusionSummary: excludedCount > 0 ? { draft: draftCount, archived: archivedCount, inactive: inactiveCount } : null,
        products,
      });
    }
    if (route === '/activity') {
      const activity = sortByDateDesc(await listCollection(token, 'activityLogs', parseLimit(url, 50, 200)));
      return jsonResponse(request, 200, { ok: true, environment: 'test', count: activity.length, activity });
    }
    if (route === '/sales-summary' || route === '/summary') {
      const orders = await listCollection(token, 'orders', 500);
      const total = (x) => Number(x.totalAmount ?? x.total ?? x.grandTotal ?? 0) || 0;
      const byStatus = {};
      let revenue = 0;
      for (const o of orders) { const s = String(o.status || 'unknown'); byStatus[s] = (byStatus[s] || 0) + 1; revenue += total(o); }
      return jsonResponse(request, 200, { ok: true, environment: 'test', orderCount: orders.length, totalRevenue: revenue, byStatus });
    }
    return jsonResponse(request, 404, { ok: false, error: 'integration_route_not_found', route });
  } catch (err) {
    return jsonResponse(request, 502, { ok: false, error: 'integration_upstream_error', message: (err && err.message) || 'Integration error.' });
  }
}
