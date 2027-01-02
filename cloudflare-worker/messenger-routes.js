/**
 * KenaX BD — Facebook Messenger unified-inbox routes (step 1).
 * Config (Page ID + Page Access Token + Verify Token) is saved from
 * Integrations -> Facebook Messenger, encrypted in INTEGRATIONS_KV under
 * `<env>:messenger_secret` / `<env>:messenger_meta` (test/production separate).
 * Webhook: GET/POST /api/messenger/webhook (TEST) and
 * /production/api/messenger/webhook (production, only when configured there).
 * Incoming messages land in the same chatbot_conversations inbox with
 * channel:'messenger'. Staff replies go back through the Graph Send API.
 * Same webhook also receives Page feed comments (field:'feed') -> inbox
 * channel:'comment' label 'কমেন্ট', AI/staff reply via Graph comment reply.
 */
import { appendChatExchange, loadConversationsStore, saveConversationsStore } from './chatbot-stores.js';
import { writeTestProductImageMedia, writeTestChatMedia, readTestChatMedia, updateTestProductImages } from './firestore-store.js';

const ENC_PREFIX = 'enc:v1:';
const GRAPH = 'https://graph.facebook.com/v20.0';
const COMMENT_RETRY_VERSION = 'comment-retry-v70-order-form-always-rebuild-20270102';
// v52: NEVER store inlineData (photo base64) in conversations store — it
// bloated the store doc, save failed silently, admin showed photo
// unavailable. inlineData is vision-only, in-memory.
const cleanAtts = (atts) => (Array.isArray(atts) ? atts : []).map((a) => ({ type: a.type, url: a.url, ...(a.originalUrl ? { originalUrl: a.originalUrl } : {}), ...(a.persisted ? { persisted: true } : {}) }));

const _seenMidsMemory = new Set(); // v31 same-isolate webhook retry guard
// v38 debounce/batch (TEST only): customer often sends one thought broken
// into several quick messages ("ভাঙ্গিয়া ভাঙ্গিয়া"); each webhook used to
// run AI separately -> two replies. Now every part is stored first, then
// waits a quiet period; only the LAST part (leader) runs AI once with all
// unanswered parts combined. Earlier parts defer (stored + tagged, no AI).
const DEBOUNCE_WAIT_MS = 4500;
const _batchLatestMemory = new Map(); // convId -> { mid, at } same-isolate
// v55 photo+text pairing order: Messenger delivers a photo and its caption
// text as SEPARATE webhook events, seconds apart, in either order. The text
// part pre-processes fast and used to finish its 4.5s debounce and reply
// BEFORE the photo part (slow: download+persist+vision) even registered as
// a batch part -> generic/wrong reply first, photo processed after (Sadik:
// "product age message er reply diche, product image geche pore"). Fix:
// register every part the moment its webhook arrives (before persist /
// vision), and a would-be leader waits while a sibling part is still
// arriving/processing, then ONE combined reply (photo description + text).
const _batchPartsMemory = new Map(); // convId -> [{mid,at,arrivedAt,stage,hasImage}]
export function registerBatchArrival(convId, mid, tsMs, hasImage) {
  if (!convId || !mid) return;
  const now = Date.now();
  const list = (_batchPartsMemory.get(convId) || []).filter((x) => now - x.arrivedAt < 120000);
  const ex = list.find((x) => x.mid === String(mid));
  if (ex) { ex.hasImage = ex.hasImage || Boolean(hasImage); }
  else list.push({ mid: String(mid), at: Number(tsMs) || now, arrivedAt: now, stage: 'arrived', hasImage: Boolean(hasImage) });
  _batchPartsMemory.set(convId, list);
  if (_batchPartsMemory.size > 500) _batchPartsMemory.clear();
  const prev = _batchLatestMemory.get(convId);
  const at = Number(tsMs) || now;
  if (!prev || at >= prev.at) _batchLatestMemory.set(convId, { mid: String(mid), at });
}
function markBatchStage(convId, mid, stage) {
  const list = _batchPartsMemory.get(convId) || [];
  const ex = list.find((x) => x.mid === String(mid || ''));
  if (ex) ex.stage = stage;
  return ex || null;
}
// v46 one-reply claim (TEST only): Meta retries the webhook while the first
// attempt is still inside debounce+AI generation (seconds). KV mid claim is
// eventually consistent and the store had no bot reply yet, so each retry
// re-ran AI and sent a DIFFERENT reply (Sadik: তিনবার তিন রকম reply).
// Durable in-flight claim in the conversations store BEFORE AI: first
// handler owns the mid for 5 min; any retry of the same mid is skipped
// whole. Owner token + re-read verify makes the loser of a simultaneous
// claim race stand down, so exactly one reply is generated and sent.
const _replyClaimMemory = new Map(); // claimKey -> at (same isolate, instant)
export async function claimReplyOnce({ env, targetEnv, fetchImpl, convId, claimKey }) {
  if (targetEnv === 'production' || !claimKey) return true;
  const key = `${convId}:${claimKey}`;
  const memAt = _replyClaimMemory.get(key) || 0;
  if (Date.now() - memAt < 5 * 60 * 1000) return false;
  _replyClaimMemory.set(key, Date.now());
  if (_replyClaimMemory.size > 500) _replyClaimMemory.clear();
  const owner = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try {
    const store = await loadConversationsStore(env, targetEnv, fetchImpl);
    const conv = store.items.find((x) => x.id === convId);
    if (!conv) return true; // customer append creates it first in callers
    const claims = (conv.aiReplyClaims && typeof conv.aiReplyClaims === 'object') ? conv.aiReplyClaims : {};
    const existing = claims[claimKey];
    if (existing && Date.now() - Number(existing.at || 0) < 5 * 60 * 1000) return false;
    for (const k of Object.keys(claims)) if (Date.now() - Number(claims[k]?.at || 0) > 10 * 60 * 1000) delete claims[k];
    claims[claimKey] = { at: Date.now(), owner };
    conv.aiReplyClaims = claims;
    await saveConversationsStore(env, targetEnv, store, fetchImpl);
    // Simultaneous claim race: both loaded before either saved. Brief wait,
    // then only the owner whose token survived in the store proceeds.
    await new Promise((r) => setTimeout(r, 350));
    const fresh = await loadConversationsStore(env, targetEnv, fetchImpl);
    const freshClaim = fresh.items.find((x) => x.id === convId)?.aiReplyClaims?.[claimKey];
    if (freshClaim && freshClaim.owner !== owner && Date.now() - Number(freshClaim.at || 0) < 5 * 60 * 1000) return false;
    return true;
  } catch { return true; }
}
// v54: generation produced no reply (timeout/cancel/fail) -> release the
// in-flight claim so a Meta retry or the unanswered sweep can answer
// instead of the claim blocking every retry for 5 minutes in silence.
export async function releaseReplyClaim({ env, targetEnv, fetchImpl, convId, claimKey }) {
  if (targetEnv === 'production' || !claimKey) return;
  _replyClaimMemory.delete(`${convId}:${claimKey}`);
  try {
    const store = await loadConversationsStore(env, targetEnv, fetchImpl);
    const conv = store.items.find((x) => x.id === convId);
    if (conv?.aiReplyClaims?.[claimKey]) { delete conv.aiReplyClaims[claimKey]; await saveConversationsStore(env, targetEnv, store, fetchImpl); }
  } catch {}
}
let _lastUnansweredSweepAt = 0;
let _lastUndeliveredSweepAt = 0; // v58
export async function debounceCustomerBatch({ env, kvPrefix, targetEnv, fetchImpl, request, convId, customerName, customerText, mid, tsIso, effectiveText, hasNewerInPayload = false, waitMs = DEBOUNCE_WAIT_MS }) {
  const combinedFallback = String(effectiveText || customerText || '');
  if (targetEnv === 'production') return { deferred: false, combinedText: combinedFallback, parts: 1 };
  const myAt = Date.parse(tsIso || '') || Date.now();
  const myMid = String(mid || '');
  if (myMid && !(_batchPartsMemory.get(convId) || []).some((x) => x.mid === myMid)) {
    registerBatchArrival(convId, myMid, myAt, /\[ছবি\]|ছবি পাঠিয়েছেন/.test(combinedFallback));
  }
  const me = markBatchStage(convId, myMid, 'debouncing');
  const myArrivedAt = me?.arrivedAt || Date.now();
  try {
    await appendChatExchange(env, targetEnv, {
      conversationId: convId, customerName, customerText,
      customerExternalMessageId: mid || undefined, timestamp: tsIso,
      isTest: targetEnv === 'test',
    }, request, fetchImpl);
  } catch {}
  const prevLatest = _batchLatestMemory.get(convId);
  if (!prevLatest || myAt >= prevLatest.at) _batchLatestMemory.set(convId, { mid: myMid, at: myAt });
  if (_batchLatestMemory.size > 500) _batchLatestMemory.clear();
  if (hasNewerInPayload) { markBatchStage(convId, myMid, 'deferred'); return { deferred: true, combinedText: combinedFallback, parts: 0, reason: 'newer_in_payload' }; }
  // v55: caption-like text often has a photo sibling still in flight ->
  // longer quiet wait. Photo-only part waits more for its caption text.
  const captionLike = /(^|\s)(eta|ei ?ta|eita|ota|oi ?ta|this|that)(\s|$)|এটা|এইটা|ওটা|ছবি/i.test(String(customerText || ''));
  const photoOnly = /^\[ছবি\]$/.test(String(customerText || '').trim());
  const quietMs = captionLike ? Math.max(waitMs, 7000) /* v56 budget */ : photoOnly ? Math.max(waitMs, 6500) : waitMs;
  const startWait = Date.now();
  const maxWaitUntil = startWait + 15000; // v58: fit waitUntil lifetime
  let quietUntil = startWait + quietMs;
  while (true) {
    const sleepMs = Math.min(750, Math.max(0, quietUntil - Date.now()));
    if (sleepMs > 0) await new Promise((r) => setTimeout(r, sleepMs));
    if (Date.now() < quietUntil) continue;
    const siblings = (_batchPartsMemory.get(convId) || []).filter((x) =>
      x.mid !== myMid && Math.abs(x.at - myAt) <= 60000 &&
      x.arrivedAt >= myArrivedAt - 60000 && x.stage !== 'deferred');
    const pendingArrival = siblings.find((x) => x.stage === 'arrived' && x.arrivedAt >= myArrivedAt - 15000);
    const newerLeader = siblings.find((x) => (x.stage === 'debouncing' || x.stage === 'leader') && x.at >= myAt && x.arrivedAt >= myArrivedAt - 15000);
    if (newerLeader && newerLeader.stage === 'debouncing') {
      markBatchStage(convId, myMid, 'deferred');
      return { deferred: true, combinedText: combinedFallback, parts: 0, reason: 'newer_sibling_leads' };
    }
    // Sibling still downloading/persisting/vision -> wait, do NOT reply
    // to my part alone (that was the ulta-order bug).
    if (pendingArrival && Date.now() < maxWaitUntil) { quietUntil = Date.now() + 1500; continue; }
    if (newerLeader && newerLeader.stage === 'leader' && Date.now() < maxWaitUntil) {
      try {
        const store0 = await loadConversationsStore(env, targetEnv, fetchImpl);
        const msgs0 = store0.items.find((x) => x.id === convId)?.messages || [];
        const idx0 = myMid ? msgs0.findIndex((m) => m.externalMessageId === myMid || m.id === myMid) : -1;
        if (idx0 >= 0 && msgs0.slice(idx0 + 1).some((m) => m.sender === 'bot' || m.sender === 'staff')) {
          markBatchStage(convId, myMid, 'deferred');
          return { deferred: true, combinedText: combinedFallback, parts: 0, reason: 'already_answered' };
        }
      } catch {}
      quietUntil = Date.now() + 1500; continue;
    }
    break;
  }
  try {
    const store = await loadConversationsStore(env, targetEnv, fetchImpl);
    const conv = store.items.find((x) => x.id === convId);
    const msgs = conv?.messages || [];
    const myIdx = mid ? msgs.findIndex((m) => m.externalMessageId === mid || m.id === mid) : -1;
    if (myIdx >= 0 && msgs.slice(myIdx + 1).some((m) => m.sender === 'bot' || m.sender === 'staff')) {
      markBatchStage(convId, myMid, 'deferred');
      return { deferred: true, combinedText: combinedFallback, parts: 0, reason: 'already_answered' };
    }
    // Newer customer part in store -> it leads, UNLESS it is the photo
    // sibling that deferred to me: then I lead, combining its description.
    if (myIdx >= 0) {
      const newer = msgs.slice(myIdx + 1).filter((m) => m.sender === 'customer');
      const newerLeads = newer.some((m) => {
        const reg = (_batchPartsMemory.get(convId) || []).find((x) => x.mid === String(m.externalMessageId || m.id || ''));
        return !reg || reg.stage !== 'deferred';
      });
      if (newerLeads) {
        markBatchStage(convId, myMid, 'deferred');
        return { deferred: true, combinedText: combinedFallback, parts: 0, reason: 'newer_in_store' };
      }
    }
    // Leader: combine unanswered customer parts from the last 90s
    // (tail after the last bot/staff message), oldest first.
    let tailStart = 0;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].sender === 'bot' || msgs[i].sender === 'staff') { tailStart = i + 1; break; }
    }
    const parts = msgs.slice(tailStart)
      .filter((m) => m.sender === 'customer' && Math.abs(myAt - (Date.parse(m.timestamp || '') || myAt)) <= 90_000)
      .map((m) => (mid && (m.externalMessageId === mid || m.id === mid))
        ? combinedFallback
        : (String(m.text || '').replace(/^\[ভয়েস বার্তা\]\n/, '').trim() + (m.photoDescription ? ` [ক্রেতা ছবি পাঠিয়েছেন] ছবির বর্ণনা: ${m.photoDescription}. এই ছবির variant (রঙ) মিলিয়ে catalog থেকে খুঁজে ক্রেতার লেখা অনুযায়ী উত্তর দাও; দাম শুধু ক্রেতা দাম চাইলে। কোন product জিজ্ঞেস করবে না।` : '')))
      .filter(Boolean);
    const combinedText = parts.length ? parts.join('\n') : combinedFallback;
    markBatchStage(convId, myMid, 'leader');
    return { deferred: false, combinedText, parts: Math.max(1, parts.length) };
  } catch {
    markBatchStage(convId, myMid, 'leader');
    return { deferred: false, combinedText: combinedFallback, parts: 1 };
  }
}
// New Pages experience: profile id (61597775714321) differs from Page id
// (1536268566237188) used by token/webhook config. Accept both as same Page.
const PAGE_ID_ALIASES = { '1536268566237188': ['61597775714321'], '61597775714321': ['1536268566237188'] };
function pageIds(cfg){ return [cfg?.pageId, ...(PAGE_ID_ALIASES[cfg?.pageId]||[])].filter(Boolean).map(String); }
function isOurPage(cfg,id){ return !id || pageIds(cfg).includes(String(id)); }
// Own-comment check must NOT skip by alias id alone: the alias/profile id can
// also be the owner's personal profile commenting as himself (test comments
// were skipped as "own" -> poll 0). Page's own AI/staff replies carry the
// Page name, the owner commenting personally carries his own name.
function isOwnComment(cfg, fromId, fromName){
  if (fromId && String(fromId) === String(cfg?.pageId || '')) return true;
  const pageName = String(cfg?.meta?.pageName || '').trim().toLowerCase();
  const name = String(fromName || '').trim().toLowerCase();
  return Boolean(pageIds(cfg).includes(String(fromId || '')) && pageName && name && name === pageName);
}

function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
function unb64(v) { const s = atob(v); const o = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i); return o; }
async function aesKey(raw) {
  const r = String(raw || '').trim(); if (!r) return null;
  let kb = null;
  if (/^[0-9a-f]{64}$/i.test(r)) { kb = new Uint8Array(32); for (let i = 0; i < 32; i++) kb[i] = parseInt(r.slice(i * 2, i * 2 + 2), 16); }
  else { try { const c = unb64(r); if (c.length === 32) kb = c; } catch {} }
  if (!kb) { if (r.length < 16) return null; kb = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(r))); }
  return crypto.subtle.importKey('raw', kb, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
async function encryptSecret(plain, rawKey) {
  const key = await aesKey(rawKey); if (!key) throw new Error('encryption_not_configured');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(String(plain))));
  return `${ENC_PREFIX}${b64(iv)}:${b64(ct)}`;
}
async function decryptSecret(stored, rawKey) {
  const s = String(stored || ''); if (!s.startsWith(ENC_PREFIX)) return '';
  const key = await aesKey(rawKey); if (!key) return '';
  const [iv, ct] = s.slice(ENC_PREFIX.length).split(':'); if (!iv || !ct) return '';
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(ct)));
}

export async function loadMessengerConfig(env, kvPrefix) {
  if (!env?.INTEGRATIONS_KV) return null;
  let meta = null;
  try { const raw = await env.INTEGRATIONS_KV.get(kvPrefix + 'messenger_meta'); if (raw) meta = JSON.parse(raw); } catch {}
  if (!meta?.configured) return null;
  let secret = {};
  try {
    const enc = await env.INTEGRATIONS_KV.get(kvPrefix + 'messenger_secret');
    if (enc && env.INTEGRATIONS_ENCRYPTION_KEY) secret = JSON.parse(await decryptSecret(enc, env.INTEGRATIONS_ENCRYPTION_KEY));
  } catch {}
  return { meta, pageId: String(secret.pageId || meta.pageId || ''), pageAccessToken: String(secret.pageAccessToken || ''), verifyToken: String(secret.verifyToken || '') };
}

// v57: Graph "Application does not have permission for this action"
// hits when two sends to the same PSID race (live: 12:03 + 12:11 two
// bot sends same second, one delivered, one permission-failed; 13:00
// sweep holding reply failed all retries inside the race window and
// the undelivered cap burned). Serialize sends per PSID in-isolate,
// back off longer on permission, record code/subcode for diagnosis.
const _sendQueues = new Map();
export function sendMessengerText(env, kvPrefix, psid, text, fetchImpl = fetch) {
  const key = String(psid || '');
  const prev = _sendQueues.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(() => sendMessengerTextInner(env, kvPrefix, psid, text, fetchImpl));
  _sendQueues.set(key, run.catch(() => {}));
  return run;
}
async function sendMessengerTextInner(env, kvPrefix, psid, text, fetchImpl = fetch) {
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken || !psid || !text) return { ok: false, error: 'messenger_not_configured', attempts: 0 };
  let last = { ok: false, error: 'graph_unreachable' };
  for (let attempt = 1; attempt <= 3; attempt++) { // v58: fit waitUntil budget
    try {
      // v58: no fetch timeout meant a hung Graph call ate the whole
      // waitUntil budget; handler died before delivery tagging, reply
      // sat in admin with NO deliveryStatus and no sweep would resend.
      const _ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const _timer = _ctl ? setTimeout(() => { try { _ctl.abort(); } catch {} }, 7000) : null;
      let resp;
      try {
        resp = await fetchImpl(`${GRAPH}/me/messages`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.pageAccessToken}` },
          body: JSON.stringify({ recipient: { id: String(psid) }, messaging_type: 'RESPONSE', message: { text: String(text).slice(0, 2000) } }),
          ...(_ctl ? { signal: _ctl.signal } : {}),
        });
      } finally { if (_timer) clearTimeout(_timer); }
      const data = await resp.json().catch(() => null);
      if (resp.ok) return { ok: true, messageId: String(data?.message_id || ''), attempts: attempt };
      last = { ok: false, error: String(data?.error?.message || ('Graph HTTP ' + resp.status)), errorCode: data?.error?.code || resp.status, errorSubcode: data?.error?.error_subcode || 0, attempts: attempt };
      // v59: subcode 1893063 = Page temporarily restricted from
      // sending (Meta Messaging Policies, live 13:26). Retrying every
      // 90s only prolongs it — return at once. v62: sweep cooldown is
      // exponential 15/30/60min (6h stranded replies long after the
      // restriction lifted; staff send succeeded same evening).
      if (Number(last.errorSubcode) === 1893063) return { ...last, restricted: true };
      const transient = resp.status === 429 || resp.status >= 500 || /permission|rate|temporar|try again/i.test(last.error);
      if (!transient) return last;
    } catch (e) { last = { ok: false, error: 'graph_unreachable', attempts: attempt }; }
    if (attempt < 3) await new Promise((r) => setTimeout(r, /permission/i.test(last.error) ? attempt * 2000 : attempt * 1000));
  }
  return last;
}

// v48 reply-to-image: remember which product a sent photo/card mid belongs
// to, so a customer replying ON that image ("ei tar size ache") resolves
// to that product instead of AI asking "kon product?".
async function rememberMidProduct(env, kvPrefix, mid, products) {
  try {
    if (!env?.INTEGRATIONS_KV || !mid) return;
    const list = (Array.isArray(products) ? products : [products])
      .map((c) => ({ id: String(c?.id || c?.productId || c?.slug || ''), name: String(c?.name || c?.title || '') }))
      .filter((c) => c.id || c.name);
    if (list.length) await env.INTEGRATIONS_KV.put(`${kvPrefix}messenger_mid_product:${mid}`, JSON.stringify(list), { expirationTtl: 2592000 });
  } catch {}
}

// v39: Worker fetching its OWN catalog-image URL fails (self-subrequest),
// so imageOk() rejected real photos (Dining catalog-image is 200 externally)
// and cards fell back to logo. Verify via Firestore product doc instead.
async function catalogImageServes(productId, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`https://firestore.googleapis.com/v1/projects/gen-lang-client-0077501500/databases/(default)/documents/products/${encodeURIComponent(productId)}`, { headers: { Accept: 'application/json' } });
    if (!r.ok) return false;
    const doc = await r.json();
    const vals = doc?.fields?.images?.arrayValue?.values || [];
    for (const v of vals) {
      const raw = String(v?.stringValue || '').trim();
      if (!raw) continue;
      if (raw.startsWith('data:')) { if (raw.length !== 13075) return true; continue; }
      if (raw.startsWith('/') || /^https?:\/\//i.test(raw)) return true;
      if (raw.startsWith('media://')) {
        const mediaId = raw.replace('media://productImageMedia/', '').replace('media://', '');
        const m = await fetchImpl(`https://firestore.googleapis.com/v1/projects/gen-lang-client-0077501500/databases/(default)/documents/productImageMedia/${encodeURIComponent(mediaId)}`, { headers: { Accept: 'application/json' } });
        if (m.ok) return true;
      }
    }
    return false;
  } catch { return false; }
}

// v34: send product photos as Messenger image attachments (customer asked
// ছবি/পিকচার/photo). TEST only, dedupe claim before send, honest count.
export async function sendMessengerProductPhotos(env, kvPrefix, psid, cards, fetchImpl = fetch, opts = {}) {
  if (!String(kvPrefix || '').startsWith('test')) return { ok: false, skipped: true, error: 'production_untouched' };
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken || !psid) return { ok: false, error: 'messenger_not_configured' };
  const key = `${kvPrefix}messenger_photos:${opts.dedupeKey || psid}`;
  if (env?.INTEGRATIONS_KV) { if (await env.INTEGRATIONS_KV.get(key).catch(() => null)) return { ok: true, skipped: true, duplicate: true, count: 0 };
    await env.INTEGRATIONS_KV.put(key, 'pending', { expirationTtl: 604800 }).catch(() => {}); }
  let sent = 0;
  for (const c of (Array.isArray(cards) ? cards : []).slice(0, 3)) {
    const id = String(c?.id || c?.productId || c?.slug || '').trim(); if (!id) continue;
    for (let idx = 0; idx < 4; idx++) {
      const u = `https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/${encodeURIComponent(id)}/${idx}?env=test`;
      try { if (idx === 0 && !(await catalogImageServes(id, fetchImpl))) break;
        const resp = await fetchImpl(`${GRAPH}/me/messages?access_token=${encodeURIComponent(cfg.pageAccessToken)}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ recipient: { id: String(psid) }, messaging_type: 'RESPONSE',
            message: { attachment: { type: 'image', payload: { url: u, is_reusable: true } } } }) });
        if (!resp.ok) break; sent++;
        const _pd = await resp.json().catch(() => null);
        if (_pd?.message_id) await rememberMidProduct(env, kvPrefix, String(_pd.message_id), [c]);
      } catch { break; }
    }
  }
  return { ok: sent > 0, count: sent, ...(sent ? {} : { error: 'no_server_photo' }) };
}

// Messenger product cards (v29, TEST only — production untouched): the AI
// reply already builds productCards for admin/XADIK panels, but Messenger
// customers only ever got text. Send them as a Graph generic template
// (image, name, price, অর্ডার করুন button -> product page) after the text.
// Generic template limits: max 10 elements, title/subtitle 80 chars,
// button title 20 chars. Dedupe via KV key so a retried webhook/backfill
// never double-sends the same cards; honest error returned, never faked.
export async function sendMessengerProductCards(env, kvPrefix, psid, cards, fetchImpl = fetch, opts = {}) {
  if (!String(kvPrefix || '').startsWith('test')) return { ok: false, skipped: true, error: 'production_untouched' };
  const list = Array.isArray(cards) ? cards : [];
  const seen = new Set(); const picked = [];
  for (const c of list) {
    const id = String(c?.id || c?.productId || c?.slug || '').trim();
    const name = String(c?.name || c?.title || '').trim();
    if (!name || seen.has(id || name)) continue;
    seen.add(id || name); picked.push(c);
    if (picked.length >= 10) break;
  }
  if (!psid || !picked.length) return { ok: false, skipped: true, error: 'no_cards' };
  // Duplicate guard (v30): Meta retries the webhook when AI generation is
  // slow, and KV is eventually consistent, so a check-then-send-then-mark
  // flow sent the carousel TWICE. Claim BOTH keys BEFORE sending: the
  // per-message key and a content key (same psid + same card ids within
  // 10 min = duplicate, whatever mid the retry carries).
  const contentKey = `${kvPrefix}messenger_cards_content:${psid}:${picked.map((c) => String(c.id || c.productId || c.slug || c.name || '')).join(',')}`;
  const dedupeKey = opts.dedupeKey ? `${kvPrefix}messenger_cards:${opts.dedupeKey}` : '';
  if (env?.INTEGRATIONS_KV) {
    for (const k of [dedupeKey, contentKey].filter(Boolean)) {
      const done = await env.INTEGRATIONS_KV.get(k).catch(() => null);
      if (done) return { ok: true, skipped: true, duplicate: true, count: picked.length };
    }
    if (dedupeKey) await env.INTEGRATIONS_KV.put(dedupeKey, 'pending', { expirationTtl: 604800 }).catch(() => {});
    await env.INTEGRATIONS_KV.put(contentKey, 'pending', { expirationTtl: 120 }).catch(() => {});
  }
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken) return { ok: false, error: 'messenger_not_configured' };
  // Image guard (v30): a product with NO photo data (empty images array)
  // produced a catalog-image URL that 404s, so Messenger showed a blank
  // card. Verify every image_url actually serves an image; fall back to
  // catalog-image, then the store logo (public https, verified 200).
  const LOGO = 'https://gen-lang-client-0077501500.web.app/kenax-logo.png';
  const imageOk = async (u) => {
    if (!u) return false;
    const own = String(u).match(/\/catalog-image\/([^/]+)\/\d+/);
    if (own) return catalogImageServes(decodeURIComponent(own[1]), fetchImpl);
    try {
      // v32: HEAD lies for Drive thumbnails (302 + application/binary)
      // and some hosts; verify with a ranged GET instead.
      const r = await fetchImpl(u, { method: 'GET', headers: { Range: 'bytes=0-2047' } });
      const ct = String(r.headers?.get?.('content-type') || '');
      try { await r.body?.cancel?.(); } catch {}
      return r.ok && (ct.startsWith('image/') || ct.startsWith('application/binary'));
    } catch { return false; }
  };
  const elements = [];
  for (const c of picked) {
    const id = String(c.id || c.productId || c.slug || '').trim();
    const slug = String(c.slug || id).trim();
    const url = `https://gen-lang-client-0077501500.web.app/product/${encodeURIComponent(slug)}`;
    const rawImage = String(c.image || c.imageUrl || '').trim();
    const catalogImage = id ? `https://kenax-bd.sadikrtx3060.workers.dev/catalog-image/${encodeURIComponent(id)}/0?env=test` : '';
    let image = /^https:\/\//i.test(rawImage) && !rawImage.includes('kenax-logo') ? rawImage : catalogImage;
    if (!(await imageOk(image))) image = (image !== catalogImage && await imageOk(catalogImage)) ? catalogImage : LOGO;
    const price = Math.round(Number(c.price || 0)) || 0;
    const orig = Math.round(Number(c.originalPrice || 0)) || 0;
    const stock = c.inStock === false ? 'স্টক আউট' : 'ইন স্টক';
    const subtitle = stock; // Sadik: no price on Messenger card, only ইন স্টক
    elements.push({
      title: String(c.name || c.title).slice(0, 80),
      ...(subtitle ? { subtitle } : {}),
      image_url: image,
      default_action: { type: 'web_url', url, webview_height_ratio: 'full' },
      buttons: [{ type: 'web_url', url, title: 'অর্ডার করুন' }],
    });
  }
  try {
    const resp = await fetchImpl(`${GRAPH}/me/messages?access_token=${encodeURIComponent(cfg.pageAccessToken)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: String(psid) }, messaging_type: 'RESPONSE',
        message: { attachment: { type: 'template', payload: { template_type: 'generic', image_aspect_ratio: 'horizontal', sharable: false, elements } } },
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) return { ok: false, count: elements.length, error: String(data?.error?.message || ('Graph HTTP ' + resp.status)).slice(0, 220) };
    if (dedupeKey && env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(dedupeKey, '1', { expirationTtl: 604800 }).catch(() => {});
    if (data?.message_id) await rememberMidProduct(env, kvPrefix, String(data.message_id), picked);
    return { ok: true, messageId: String(data?.message_id || ''), count: elements.length };
  } catch (e) { return { ok: false, count: elements.length, error: 'graph_unreachable' }; }
}


// v66 staff offer/order-form card: one generic-template element, dedupe claim first.
// v68: order-form card reached Messenger as plain text only — Graph rejected
// the element (unverified image_url from the picker) and the undelivered
// sweep then plain-texted msg.text. Sanitize/verify the image like product
// cards, and on Graph rejection retry ONCE with a minimal element (no
// image/default_action, button only) so a real card+button always sends.
export async function sendMessengerGenericCard(env, kvPrefix, psid, element, fetchImpl = fetch, opts = {}) {
  if (!String(kvPrefix || '').startsWith('test')) return { ok: false, skipped: true, error: 'production_untouched' };
  if (!psid || !element?.title) return { ok: false, error: 'no_card' };
  const dedupeKey = opts.dedupeKey ? `${kvPrefix}messenger_generic_card:${opts.dedupeKey}` : '';
  if (dedupeKey && env?.INTEGRATIONS_KV) {
    if (await env.INTEGRATIONS_KV.get(dedupeKey).catch(() => null)) return { ok: true, skipped: true, duplicate: true, count: 1 };
    await env.INTEGRATIONS_KV.put(dedupeKey, 'pending', { expirationTtl: 604800 }).catch(() => {});
  }
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken) return { ok: false, error: 'messenger_not_configured' };
  const cleanBtn = (b) => {
    let url = String(b?.url || '').trim();
    // v70 final guard: order-form button must NEVER carry /product/ URL.
    try { const _u = new URL(url); if ((String(b?.title||'').includes('অর্ডার ফর্ম') || _u.searchParams.get('src')==='staff_order_form') && !/\/order-form\/?$/.test(_u.pathname)) { _u.searchParams.set('view','order-form'); _u.searchParams.set('channel','messenger'); _u.searchParams.set('src','staff_order_form'); url = `${_u.origin}/order-form?${_u.searchParams.toString()}`; } } catch {}
    if (!/^https:\/\//i.test(url) || url.length > 2048) return null;
    return { type: 'web_url', url, title: String(b?.title || 'খুলুন').slice(0, 20), webview_height_ratio: 'full' };
  };
  const buttons = (Array.isArray(element.buttons) ? element.buttons : []).map(cleanBtn).filter(Boolean).slice(0, 3);
  if (!buttons.length) return { ok: false, error: 'no_card_button' };
  let image = String(element.image_url || '').trim();
  if (image) {
    let okImg = false;
    try {
      const r = await fetchImpl(image, { method: 'GET', headers: { Range: 'bytes=0-2047' } });
      const ct = String(r.headers?.get?.('content-type') || '');
      try { await r.body?.cancel?.(); } catch {}
      okImg = r.ok && (ct.startsWith('image/') || ct.startsWith('application/binary'));
    } catch {}
    if (!okImg) image = 'https://gen-lang-client-0077501500.web.app/kenax-logo.png';
  }
  const full = {
    title: String(element.title).slice(0, 80),
    ...(element.subtitle ? { subtitle: String(element.subtitle).slice(0, 80) } : {}),
    ...(image ? { image_url: image } : {}),
    default_action: { type: 'web_url', url: buttons[0].url, webview_height_ratio: 'full' },
    buttons,
  };
  const minimal = { title: full.title, ...(full.subtitle ? { subtitle: full.subtitle } : {}), buttons };
  const post = async (el) => {
    const resp = await fetchImpl(`${GRAPH}/me/messages?access_token=${encodeURIComponent(cfg.pageAccessToken)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipient: { id: String(psid) }, messaging_type: 'RESPONSE',
        message: { attachment: { type: 'template', payload: { template_type: 'generic', image_aspect_ratio: 'horizontal', sharable: false, elements: [el] } } } }),
    });
    const data = await resp.json().catch(() => null);
    return { resp, data };
  };
  try {
    let { resp, data } = await post(full);
    if (!resp.ok) ({ resp, data } = await post(minimal));
    if (!resp.ok) { if (dedupeKey && env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.delete(dedupeKey).catch(() => {}); return { ok: false, error: String(data?.error?.message || ('Graph HTTP ' + resp.status)).slice(0, 220), errorCode: data?.error?.code || resp.status, errorSubcode: data?.error?.error_subcode || 0 }; }
    if (dedupeKey && env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(dedupeKey, '1', { expirationTtl: 604800 }).catch(() => {});
    return { ok: true, messageId: String(data?.message_id || ''), count: 1 };
  } catch { if (dedupeKey && env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.delete(dedupeKey).catch(() => {}); return { ok: false, error: 'graph_unreachable' }; }
}

// Same comment can be stored under either Page id form (1536.._x /
// 6159.._x); Graph may reject one form (code 100) while accepting the
// other, stranding the reply. Always try the alternate form too.
function altCommentId(cfg, commentId) {
  const s = String(commentId || ''); const i = s.indexOf('_'); if (i < 1) return '';
  const prefix = s.slice(0, i); const rest = s.slice(i + 1);
  const other = pageIds(cfg).find(p => p !== prefix);
  return other && pageIds(cfg).includes(prefix) ? `${other}_${rest}` : '';
}

export async function sendCommentReply(env, kvPrefix, commentId, text, fetchImpl = fetch) {
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken || !commentId || !text) return { ok: false, error: 'messenger_not_configured' };
  // One retry on transient Graph failures (rate limit / 5xx / network): a
  // single failed POST used to leave the AI reply in inbox only, never on
  // Facebook, because poll then skipped the seen conversation forever.
  // If the stored id form is rejected, fall through to the alternate
  // Page-id form before giving up; report BOTH errors so the real Graph
  // reason is visible instead of a silent strand.
  const ids = [String(commentId), altCommentId(cfg, commentId)].filter((v, i, a) => v && a.indexOf(v) === i);
  const errors = [];
  for (const id of ids) {
    let last = { ok: false, error: 'graph_unreachable' };
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) await new Promise(r => setTimeout(r, 1500));
      try {
        const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(id)}/comments`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.pageAccessToken}` },
          body: JSON.stringify({ message: String(text).slice(0, 2000) }),
        });
        const data = await resp.json().catch(() => null);
        if (resp.ok) return { ok: true, messageId: String(data?.id || ''), usedCommentId: id };
        const code = Number(data?.error?.code || 0);
        last = { ok: false, error: [code ? `code ${code}` : '', data?.error?.error_subcode ? `sub ${data.error.error_subcode}` : '', data?.error?.message || ('Graph HTTP ' + resp.status)].filter(Boolean).join(': ').slice(0, 220) };
        if (![4, 17, 32, 613].includes(code) && resp.status !== 429 && resp.status < 500) break;
      } catch { last = { ok: false, error: 'graph_unreachable' }; }
    }
    errors.push(`${id.split('_')[0]}: ${last.error}`);
  }
  return { ok: false, error: errors.join(' | ').slice(0, 300) };
}

// Before re-sending an undelivered comment reply, check Facebook itself:
// if our reply is already under the comment (POST succeeded but response
// was lost, or staff already replied), mark delivered instead of posting
// a duplicate. One conversation = one comment = one Page reply, so ANY
// own reply under it counts, exact text preferred. Both id forms checked.
async function checkExistingCommentReply(cfg, commentId, text, fetchImpl, customerName = '') {
  const ids = [String(commentId), altCommentId(cfg, commentId)].filter((v, i, a) => v && a.indexOf(v) === i);
  const want = String(text || '').trim().normalize('NFC');
  let anyOwn = ''; let checked = false;
  for (const id of ids) {
    try {
      const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(id)}/comments?fields=id,message,from&limit=25`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` } });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !Array.isArray(data?.data)) continue;
      checked = true;
      const cust = String(customerName || '').trim().toLowerCase();
      const own = data.data.filter(x => isOwnComment(cfg, x.from?.id, x.from?.name) || (pageIds(cfg).includes(String(x.from?.id || '')) && String(x.from?.name || '').trim().toLowerCase() !== cust));
      const hit = data.data.find(x => String(x.message || '').trim().normalize('NFC') === want) || own.find(x => String(x.message || '').trim().normalize('NFC') === want);
      if (hit) return { id: String(hit.id || ''), checked: true };
      if (!anyOwn && own.length) anyOwn = String(own[0].id || '');
    } catch {}
  }
  return { id: anyOwn, checked };
}
async function findExistingCommentReply(cfg, commentId, text, fetchImpl, customerName = '') {
  return (await checkExistingCommentReply(cfg, commentId, text, fetchImpl, customerName)).id;
}

// PSID profile (name + profile picture). One invalid/permission-blocked
// field must not kill the whole lookup: the old single request asked for
// `name,first_name,last_name,profile_pic` and discarded everything unless a
// name came back, so a pic-only success was lost. Try the documented PSID
// fields first, then narrower variants, merging whatever Graph returns.
async function fetchMessengerProfile(cfg, psid, fetchImpl) {
  let name = ''; let profilePic = ''; let error = '';
  for (const fields of ['first_name,last_name,profile_pic', 'profile_pic', 'name,profile_pic']) {
    if (name && profilePic) break;
    try {
      const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(psid)}?fields=${fields}`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` } });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || data.error) {
        error = [data?.error?.code ? `code ${data.error.code}` : '', data?.error?.message || ('Graph HTTP ' + resp.status)].filter(Boolean).join(': ').slice(0, 220);
        continue;
      }
      if (!name) name = String(data.name || [data.first_name, data.last_name].filter(Boolean).join(' ') || '').trim();
      if (!profilePic) profilePic = String(data.profile_pic || data.picture?.data?.url || '').trim();
    } catch (e) { error = String(e?.message || e).slice(0, 220); }
  }
  return { name, profilePic, error: (name || profilePic) ? '' : error };
}
// Commenter profile picture. Comment `from` only carries id/name unless
// picture{url} is requested, and a bare user-id lookup may be permission-
// blocked, so try every documented shape and merge, like the PSID helper.
function commenterPicFrom(from) {
  return String(from?.picture?.data?.url || from?.picture?.url || from?.profile_pic || '').trim();
}
async function fetchCommenterProfile(cfg, fromId, fetchImpl) {
  let profilePic = ''; let error = '';
  if (!fromId) return { profilePic, error: 'no_commenter_id' };
  for (const path of [`/${encodeURIComponent(fromId)}?fields=picture{url}`, `/${encodeURIComponent(fromId)}?fields=profile_pic`, `/${encodeURIComponent(fromId)}/picture?redirect=false`]) {
    if (profilePic) break;
    try {
      const resp = await fetchImpl(`${GRAPH}${path}`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` } });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || data.error) {
        error = [data?.error?.code ? `code ${data.error.code}` : '', data?.error?.message || ('Graph HTTP ' + resp.status)].filter(Boolean).join(': ').slice(0, 220);
        continue;
      }
      profilePic = String(data.profile_pic || data.picture?.data?.url || data.data?.url || '').trim();
    } catch (e) { error = String(e?.message || e).slice(0, 220); }
  }
  return { profilePic, error: profilePic ? '' : (error || 'commenter_pic_empty') };
}
// Save the picture under every alias the inbox/XADIK surfaces may read, so
// no consumer has to guess the field name. `fresh` stamps the fetch time
// (profile_pic CDN URLs expire, so staleness must be measurable).
function applyCustomerProfilePic(conv, pic, fresh = false) {
  const url = String(pic || '').trim();
  if (!conv || !url) return false;
  conv.customerProfilePic = url;
  conv.customerAvatarUrl = url;
  conv.avatarUrl = url;
  conv.profilePictureUrl = url;
  if (fresh) conv.customerProfilePicUpdatedAt = new Date().toISOString();
  return true;
}
function profilePicStale(conv) {
  if (!String(conv?.customerProfilePic || '').trim()) return true;
  const ts = Date.parse(conv?.customerProfilePicUpdatedAt || '');
  return !Number.isFinite(ts) || (Date.now() - ts > 24 * 3600 * 1000);
}

// Comment-card stats (Prompt 108 data contract): post photo + like/comment/
// share totals and this comment's like/reply counts. Absent Graph fields stay
// absent (frontend hides them) — never invent a 0. A real Graph 0 is kept.
function numOrUndef(v) { const n = Number(v); return Number.isFinite(n) ? n : undefined; }
function postStats(post) {
  if (!post || typeof post !== 'object') return {};
  const o = {};
  if (post.full_picture) o.postImageUrl = String(post.full_picture);
  const likes = numOrUndef(post.reactions?.summary?.total_count); if (likes !== undefined) o.postLikeCount = likes;
  const comments = numOrUndef(post.comments?.summary?.total_count); if (comments !== undefined) o.postCommentCount = comments;
  const shares = numOrUndef(post.shares?.count); if (shares !== undefined) o.postShareCount = shares;
  return o;
}
function commentStats(c) {
  if (!c || typeof c !== 'object') return {};
  const o = {};
  const likes = numOrUndef(c.like_count); if (likes !== undefined) o.commentLikeCount = likes;
  const replies = numOrUndef(c.comment_count); if (replies !== undefined) o.commentReplyCount = replies;
  if (c.permalink_url) o.commentUrl = String(c.permalink_url);
  return o;
}
// Apply stats to a conversation; returns true only when a value actually
// changed, so poll refresh does not save (or touch seen/unread) needlessly.
function applyCommentStats(conv, post, c) {
  let changed = false;
  for (const [k, v] of Object.entries({ ...postStats(post), ...commentStats(c) })) {
    if (conv[k] !== v) { conv[k] = v; changed = true; }
  }
  if (changed) conv.countsUpdatedAt = new Date().toISOString();
  return changed;
}

async function fetchPostContext(cfg, postId, fetchImpl) {
  if (!postId) return {};
  // Stats fields first; if Graph rejects any of them for this post/token,
  // fall back to the basic fields so postMessage/postUrl never regress.
  // Stored postId may be the bare post number; Graph often wants the
  // {page}_{post} composite. Try both forms (v24).
  const idForms = [String(postId), ...pageIds(cfg).map((pid) => `${pid}_${postId}`)]
    .filter((v, i, a) => v && a.indexOf(v) === i && !String(postId).includes('_') || i === 0);
  for (const idForm of idForms) {
  for (const fields of ['message,permalink_url,full_picture,reactions.summary(true),comments.summary(true),shares', 'message,permalink_url']) {
    try {
      const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(idForm)}?fields=${fields}`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` } });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data) continue;
      const msg = String(data.message || '').slice(0, 300);
      // v23: 111 UI reads postTitle; Worker historically saved postMessage.
      return { postMessage: msg, postTitle: msg, postUrl: String(data.permalink_url || ''), ...postStats(data) };
    } catch {}
  }
  }
  // v25: direct post-object GET may fail for the bare id form while the
  // Page posts list works (poll proves posts:1). Search recent posts.
  for (const pid of ['me', ...pageIds(cfg)]) {
    try {
      const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(pid)}/posts?fields=id,message,permalink_url,full_picture,reactions.summary(true),comments.summary(true),shares&limit=10`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` } });
      const data = await resp.json().catch(() => null);
      const hit = (data?.data || []).find((x) => String(x.id) === String(postId) || String(x.id).endsWith('_' + String(postId)));
      if (hit) {
        const msg = String(hit.message || '').slice(0, 300);
        return { postMessage: msg, postTitle: msg, postUrl: String(hit.permalink_url || ''), ...postStats(hit) };
      }
    } catch {}
  }
  return {};
}

async function fetchCommentStats(cfg, commentId, fetchImpl) {
  if (!commentId) return {};
  try {
    const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(commentId)}?fields=like_count,comment_count,permalink_url`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` } });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data) return {};
    return commentStats(data);
  } catch { return {}; }
}


// v28: comment reactions (Like/Love/Care/...). Sadik: Like click showed
// "unauthorized" (no Worker route existed for the 112 contract at all, so
// the generic admin auth rejected it) and who reacted never showed.
// Graph reactions edge gives type+name+picture per person; summary total.
// Page can give LIKE via POST /{commentId}/likes; other reaction types
// are NOT supported for a Page through Graph -- never fake them.
async function fetchCommentReactions(cfg, commentId, fetchImpl) {
  const ids = [String(commentId), altCommentId(cfg, commentId)].filter((v, i, a) => v && a.indexOf(v) === i);
  let error = '';
  for (const id of ids) {
    try {
      const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(id)}/reactions?fields=id,name,type,picture{url}&limit=100&summary=true`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` }, ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(6000) } : {}) });
      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data || data.error) {
        error = [data?.error?.code ? `code ${data.error.code}` : '', data?.error?.message || ('Graph HTTP ' + resp.status)].filter(Boolean).join(': ').slice(0, 220);
        continue;
      }
      const people = (Array.isArray(data.data) ? data.data : []).slice(0, 50).map((r) => ({
        id: String(r.id || ''), name: String(r.name || '').trim(),
        type: String(r.type || 'LIKE').toUpperCase(),
        ...(r.picture?.data?.url || r.picture?.url ? { pictureUrl: String(r.picture?.data?.url || r.picture?.url) } : {}),
      })).filter((r) => r.id || r.name);
      const counts = {};
      for (const r of people) counts[r.type] = (counts[r.type] || 0) + 1;
      let total = numOrUndef(data.summary?.total_count) ?? people.length;
      let likedByPage = people.some((r) => pageIds(cfg).includes(r.id));
      // v44: Page's own Like often absent from reactions edge -> count stayed 0
      // after successful Like. Comment object like_count/user_likes is truth.
      try {
        const cr = await fetchImpl(`${GRAPH}/${encodeURIComponent(id)}?fields=like_count,user_likes`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` }, ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(6000) } : {}) });
        const cd = await cr.json().catch(() => null);
        const lc = numOrUndef(cd?.like_count);
        if (cr.ok && lc !== undefined && lc > (counts.LIKE || 0)) { total += lc - (counts.LIKE || 0); counts.LIKE = lc; }
        if (cd?.user_likes === true) likedByPage = true;
        if (likedByPage && !(counts.LIKE > 0)) { counts.LIKE = 1; total = Math.max(total, 1); }
      } catch {}
      return { ok: true, usedCommentId: id, total, counts, people, likedByPage };
    } catch (e) { error = String(e?.message || e).slice(0, 220); }
  }
  return { ok: false, error: error || 'reactions_empty' };
}
function applyCommentReactions(conv, rx) {
  if (!conv || !rx?.ok) return false;
  conv.commentReactions = { total: rx.total, counts: rx.counts, people: rx.people, updatedAt: new Date().toISOString() };
  conv.commentReactionCounts = rx.counts;
  conv.commentReactionTotal = rx.total;
  conv.commentLikers = rx.people;
  conv.commentLikedByPage = rx.likedByPage;
  conv.likedByPage = rx.likedByPage;
  conv.pageLiked = rx.likedByPage;
  if (rx.counts.LIKE !== undefined || rx.total === 0) conv.commentLikeCount = rx.counts.LIKE || 0;
  conv.commentReactionsUpdatedAt = conv.commentReactions.updatedAt;
  return true;
}
// Backfill reactions for existing comment conversations (max 5, 10m
// attempt throttle, seen/unread untouched) so who reacted shows without
// waiting for a new comment.
async function backfillCommentReactions({ env, kvPrefix, targetEnv, fetchImpl = fetch }) {
  const debug = { at: new Date().toISOString(), attempted: 0, updated: 0, errors: [] };
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken) { debug.errors.push('messenger_not_configured'); return debug; }
  const store = await loadConversationsStore(env, targetEnv, fetchImpl);
  const candidates = [];
  for (const conv of store.items || []) {
    if (candidates.length >= 5) break;
    const isComment = conv.channel === 'comment' || String(conv.id || '').startsWith('comment-');
    if (!isComment) continue;
    const freshTs = Date.parse(conv.commentReactionsUpdatedAt || '');
    if (Number.isFinite(freshTs) && Date.now() - freshTs < 600 * 1000) continue;
    const attemptTs = Date.parse(conv.commentReactionsAttemptAt || '');
    if (Number.isFinite(attemptTs) && Date.now() - attemptTs < 600 * 1000) continue;
    const commentId = String(conv.commentId || String(conv.id || '').slice('comment-'.length) || '').trim();
    if (!commentId) continue;
    candidates.push({ id: conv.id, commentId });
  }
  if (!candidates.length) return debug;
  const results = await Promise.all(candidates.map(async (c) => ({ ...c, rx: await fetchCommentReactions(cfg, c.commentId, fetchImpl) })));
  debug.attempted = results.length;
  const fresh = await loadConversationsStore(env, targetEnv, fetchImpl);
  let changed = false;
  for (const r of results) {
    const conv = (fresh.items || []).find((x) => x.id === r.id);
    if (!conv) continue;
    conv.commentReactionsAttemptAt = debug.at; changed = true;
    if (r.rx?.ok) { applyCommentReactions(conv, r.rx); debug.updated++; }
    else debug.errors.push(r.rx?.error || 'reactions_empty');
  }
  if (changed) await saveConversationsStore(env, targetEnv, fresh, fetchImpl);
  await saveMessengerMetaDebug(env, kvPrefix, { lastCommentReactionsBackfill: debug });
  return debug;
}


// v63 comment keyword auto-reply (TEST matching; production untouched).
// Rules CRUD contract from frontend chatBotApiClient:
// GET/POST /api/admin/comments/keyword-rules, PUT/DELETE .../:id
// {keyword, matchType:contains|exact|startsWith, replyText, enabled,
//  priority, hideOnMatch}. Persisted in KV per bucket.
function normalizeKeywordText(v) {
  return String(v || '').normalize('NFC').toLowerCase()
    .replace(/[।.,!?;:'"()\[\]{}<>|\\/@#\$%\^&\*\+=~`_-]+/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function sanitizeKeywordRule(raw, existing) {
  const now = new Date().toISOString();
  const matchType = ['contains','exact','startsWith'].includes(raw?.matchType) ? raw.matchType : (existing?.matchType || 'contains');
  const priority = Math.min(999, Math.max(1, Math.floor(Number(raw?.priority ?? existing?.priority ?? 1)) || 1));
  return {
    id: String(existing?.id || raw?.id || `kw-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`),
    keyword: String(raw?.keyword ?? existing?.keyword ?? '').trim().slice(0, 120),
    matchType,
    replyText: String(raw?.replyText ?? existing?.replyText ?? '').trim().slice(0, 2000),
    enabled: raw?.enabled !== undefined ? Boolean(raw.enabled) : (existing ? existing.enabled !== false : true),
    priority,
    hideOnMatch: raw?.hideOnMatch !== undefined ? Boolean(raw.hideOnMatch) : Boolean(existing?.hideOnMatch),
    ...(raw?.createdBy || existing?.createdBy ? { createdBy: String(raw?.createdBy || existing.createdBy).slice(0,80) } : {}),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    ...(existing?.lastMatchedAt ? { lastMatchedAt: existing.lastMatchedAt } : {}),
    matchCount: Number(existing?.matchCount || 0) || 0,
  };
}
async function loadKeywordRules(env, kvPrefix) {
  if (!env?.INTEGRATIONS_KV) return null;
  try {
    const raw = await env.INTEGRATIONS_KV.get(kvPrefix + 'comment_keyword_rules', { type: 'json' });
    const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.rules) ? raw.rules : []);
    return list.map(r => sanitizeKeywordRule(r, r)).filter(r => r.id && r.keyword && r.replyText)
      .sort((a,b) => (a.priority-b.priority) || String(a.createdAt).localeCompare(String(b.createdAt)));
  } catch { return []; }
}
async function saveKeywordRules(env, kvPrefix, rules) {
  await env.INTEGRATIONS_KV.put(kvPrefix + 'comment_keyword_rules', JSON.stringify(rules.slice(0, 200)));
}
function matchKeywordRule(rules, text) {
  const hay = normalizeKeywordText(text);
  if (!hay) return null;
  for (const rule of rules || []) {
    if (rule.enabled === false) continue;
    const needle = normalizeKeywordText(rule.keyword);
    if (!needle) continue;
    const hit = rule.matchType === 'exact' ? hay === needle
      : rule.matchType === 'startsWith' ? (hay === needle || hay.startsWith(needle + ' '))
      : hay.includes(needle);
    if (hit) return rule;
  }
  return null;
}
async function resolveKeywordRule({ env, kvPrefix, targetEnv, text }) {
  if (targetEnv === 'production') return null; // v63 TEST only
  const rules = await loadKeywordRules(env, kvPrefix);
  return rules ? matchKeywordRule(rules, text) : null;
}
async function hideCommentOnMatch(env, kvPrefix, commentId, fetchImpl = fetch) {
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken) return { ok: false, error: 'messenger_not_configured' };
  const ids = [String(commentId), altCommentId(cfg, commentId)].filter((v,i,a)=>v&&a.indexOf(v)===i);
  let error = '';
  for (const id of ids) {
    try {
      const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(id)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.pageAccessToken}` },
        body: JSON.stringify({ is_hidden: true }),
      });
      const data = await resp.json().catch(() => null);
      if (resp.ok && data?.success !== false) return { ok: true, usedCommentId: id };
      error = String(data?.error?.message || ('Graph HTTP ' + resp.status)).slice(0,220);
    } catch (e) { error = String(e?.message || e).slice(0,220); }
  }
  return { ok: false, error };
}
// Send once per comment (KV claim; released on failure so poll retry can
// deliver), then hideOnMatch + rule stats. Returns send result + hide info.
async function sendKeywordCommentReply({ env, kvPrefix, commentId, rule, fetchImpl = fetch }) {
  const claimKey = `${kvPrefix}comment_keyword_reply:${commentId}`;
  if (env?.INTEGRATIONS_KV) {
    const claimed = await env.INTEGRATIONS_KV.get(claimKey).catch(() => null);
    if (claimed) return { ok: false, duplicate: true, error: 'keyword_reply_already_claimed' };
    await env.INTEGRATIONS_KV.put(claimKey, String(Date.now()), { expirationTtl: 604800 }).catch(() => {});
  }
  const r = await sendCommentReply(env, kvPrefix, commentId, rule.replyText, fetchImpl);
  if (!r.ok && env?.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.delete(claimKey).catch(() => {});
  let hide = null;
  if (r.ok && rule.hideOnMatch) hide = await hideCommentOnMatch(env, kvPrefix, r.usedCommentId || commentId, fetchImpl);
  try {
    const rules = await loadKeywordRules(env, kvPrefix);
    if (rules) {
      const hit = rules.find(x => x.id === rule.id);
      if (hit) { hit.matchCount = (Number(hit.matchCount)||0) + 1; hit.lastMatchedAt = new Date().toISOString(); await saveKeywordRules(env, kvPrefix, rules); }
    }
  } catch {}
  return { ...r, ...(hide ? { hideOk: hide.ok, ...(hide.error ? { hideError: hide.error } : {}) } : {}) };
}
function tagKeywordBotMessage(conv, rule, sendResult) {
  if (!conv || !rule) return;
  conv.keywordMatched = rule.keyword;
  conv.keywordRuleId = rule.id;
  const b = [...(conv.messages || [])].reverse().find(x => x.sender === 'bot' && x.text === String(rule.replyText).normalize('NFC'))
    || [...(conv.messages || [])].reverse().find(x => x.sender === 'bot');
  if (b) {
    b.channel = 'comment';
    b.keywordRuleId = rule.id;
    b.keywordMatched = rule.keyword;
    b.answerSource = 'comment_keyword';
    b.deliveryStatus = sendResult?.ok ? 'sent' : 'failed';
    b.commentDelivered = Boolean(sendResult?.ok);
    if (sendResult?.messageId) b.commentReplyId = sendResult.messageId;
    if (sendResult && !sendResult.ok) b.commentError = String(sendResult.error || '').slice(0,300); else delete b.commentError;
    if (sendResult?.hideOk !== undefined) b.commentHidden = Boolean(sendResult.hideOk);
    if (sendResult?.hideError) b.commentHideError = String(sendResult.hideError).slice(0,220);
  }
}

// Polling fallback: if Meta app-level feed webhook is not subscribed / not
// delivering (page subscribed_apps alone does not create app webhook), pull
// recent Page post comments via Graph and ingest them exactly like webhook
// comments (same dedupe key, so webhook+poll never double-reply).
export async function pollPageComments({ env, kvPrefix, targetEnv, fetchImpl = fetch, generateAiReply, request, force = false }) {
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken || !cfg.pageId) return { ok: false, error: 'messenger_not_configured', ingested: 0 };
  const throttleKey = kvPrefix + 'comment_poll_at';
  if (!force && env.INTEGRATIONS_KV) {
    const last = Number(await env.INTEGRATIONS_KV.get(throttleKey).catch(() => 0) || 0);
    if (Date.now() - last < 45000) return { ok: true, throttled: true, ingested: 0 };
  }
  if (env.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(throttleKey, String(Date.now())).catch(() => {});
  const debug = { version: COMMENT_RETRY_VERSION, at: new Date().toISOString(), ok: false, error: '', posts: 0, totalComments: 0, found: 0, ingested: 0, aiReplied: 0, skippedOwn: 0, skippedOld: 0, skippedSeen: 0, attempts: [], permissions: [] };
  const graphGet = async (path) => {
    const r = await fetchImpl(`${GRAPH}${path}`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` } });
    const d = await r.json().catch(() => null);
    return { r, d, error: r.ok ? '' : [d?.error?.code ? `code ${d.error.code}` : '', d?.error?.error_subcode ? `sub ${d.error.error_subcode}` : '', d?.error?.message || ('Graph HTTP ' + r.status)].filter(Boolean).join(': ').slice(0, 220) };
  };
  // Surface granted token permissions in summary so a missing
  // pages_read_user_content / pages_manage_engagement is visible, not guessed.
  try { const pm = await graphGet('/me/permissions'); debug.permissions = (pm.d?.data || []).filter(x => x.status === 'granted').map(x => x.permission); } catch {}
  // Try me + configured id + alias and MERGE: an empty ok response from one
  // id form must not stop the others (that was a poll-0 cause). Comments are
  // fetched per post on their own edge so a comments-field error is visible
  // instead of silently returning posts with no comments.
  const postMap = new Map(); const commentMap = new Map();
  for (const pid of ['me', ...pageIds(cfg)]) {
    let list = []; let error = '';
    for (const fields of ['id,message,permalink_url,created_time,full_picture,reactions.summary(true),comments.summary(true),shares', 'id,message,permalink_url,created_time']) {
      try {
        const got = await graphGet(`/${encodeURIComponent(pid)}/posts?fields=${fields}&limit=5`);
        error = got.error;
        if (got.r.ok && Array.isArray(got.d?.data)) { list = got.d.data; break; }
      } catch (e) { error = String(e?.message || e).slice(0, 160); }
    }
    debug.attempts.push({ pid, posts: list.length, error });
    for (const post of list) if (post.id && !postMap.has(String(post.id))) postMap.set(String(post.id), post);
  }
  for (const post of postMap.values()) {
    let got = null;
    for (const fields of ['id,message,from{id,name,picture{url}},created_time,attachment,like_count,comment_count,permalink_url', 'id,message,from,created_time,attachment,like_count,comment_count,permalink_url', 'id,message,from,created_time,attachment', 'id,message,from,created_time']) {
      try {
        const { r, d, error } = await graphGet(`/${encodeURIComponent(post.id)}/comments?fields=${fields}&limit=20&order=reverse_chronological`);
        if (r.ok && Array.isArray(d?.data)) { got = d.data; break; }
        debug.attempts.push({ post: String(post.id), comments: 0, error });
      } catch (e) { debug.attempts.push({ post: String(post.id), comments: 0, error: String(e?.message || e).slice(0, 160) }); }
    }
    for (const c of got || []) { if (!c.id) continue; const key = String(c.id).split('_').pop(); const prev = commentMap.get(key);
      // Same comment can arrive under both Page id forms (1536.._x / 6159.._x):
      // merge by suffix, prefer the configured Page id form for replying.
      if (!prev || String(c.id).startsWith(String(cfg.pageId) + '_')) commentMap.set(key, { post, c }); }
  }
  debug.posts = postMap.size; debug.totalComments = commentMap.size;
  debug.ok = postMap.size > 0;
  // Do NOT return here: a transient posts-fetch failure used to skip the
  // undelivered-reply retry below entirely, stranding inbox replies that
  // never reached Facebook. Retry needs only cfg + store, not postMap.
  if (!debug.ok) debug.error = debug.attempts.map(a => a.error).filter(Boolean)[0] || 'no_posts_returned';
  const candidates = [...commentMap.values()].sort((a, b) => String(b.c.created_time || '').localeCompare(String(a.c.created_time || '')));
  const cutoff = Date.now() - 7 * 86400000;
  let existingIds = new Set();
  try { existingIds = new Set((await loadConversationsStore(env, targetEnv, fetchImpl)).items.map(x => x.id)); } catch {}
  // Retry AI replies that reached inbox but NOT Facebook. Seen-skip below
  // would otherwise strand them forever (22:31 + 23:07 test comments:
  // inbox yes, Page reply missing, while 22:09/22:44 delivered).
  // Why the first retry missed them: it only matched
  // commentDelivered===false, but the flag is set only when ingest finds
  // the bot message by exact text — a mismatch (or AI generation failing
  // at ingest, leaving no bot message at all) left the flag undefined /
  // the reply nonexistent, so retry skipped silently. Now: any bot
  // message not marked delivered is retried, a missing bot reply is
  // regenerated, check-before-resend keeps it duplicate-safe, and every
  // outcome/error is recorded in debug (summary lastCommentPoll).
  // Poll is 45s-throttled; max 5 reply actions per poll.
  debug.retried = 0; debug.regenerated = 0; debug.undelivered = 0; debug.retryResults = [];
  let replyActions = 0;
  const aiBlocked = (conv) => Boolean(conv.humanTakeover || conv.humanRequested || conv.aiEnabled === false || conv.customerBlocked || conv.outcome === 'agent_handoff');
  try {
    // 1) Comment conversations with NO bot reply at all (AI generation
    // failed at ingest): generate now, send to Facebook, flag it.
    if (typeof generateAiReply === 'function') {
      const scan = await loadConversationsStore(env, targetEnv, fetchImpl);
      for (const conv of scan.items) {
        if (replyActions >= 5) break;
        if (conv.channel !== 'comment' && !String(conv.id || '').startsWith('comment-')) continue;
        if (!conv.commentId) conv.commentId = String(conv.id).slice('comment-'.length);
        if (!conv.commentId || aiBlocked(conv)) continue;
        const msgs = conv.messages || [];
        if (msgs.some(m => ['bot','ai','assistant'].includes(m.sender) && m.text)) continue;
        const cust = [...msgs].reverse().find(m => m.sender === 'customer' && m.text);
        if (!cust) continue;
        replyActions++; debug.undelivered++;
        let aiResult = null;
        // v63 keyword rule wins over general AI (TEST only).
        const kwRuleRegen = await resolveKeywordRule({ env, kvPrefix, targetEnv, text: cust.text }).catch(() => null);
        if (kwRuleRegen) {
          await appendChatExchange(env, targetEnv, { conversationId: conv.id, customerName: conv.customerName || 'Facebook ক্রেতা', customerText: '', botReplyText: kwRuleRegen.replyText, forceBotMessage: true, channel: 'comment', channelLabel: 'কমেন্ট', isTest: targetEnv === 'test' }, request, fetchImpl).catch(() => {});
          aiResult = { ok: true, reply: kwRuleRegen.replyText, appended: true, keywordRule: kwRuleRegen };
        } else {
        try { aiResult = await generateAiReply({ conversationId: conv.id, message: cust.text, customerName: conv.customerName || 'Facebook ক্রেতা', customerExternalMessageId: conv.commentId, timestamp: cust.timestamp, channel: 'comment', isTest: targetEnv === 'test' }); }
        catch (e) { debug.retryResults.push({ commentId: conv.commentId, ok: false, stage: 'regenerate', error: String(e?.message || e).slice(0, 200) }); continue; }
        }
        const replyText = aiResult?.ok && aiResult.reply ? String(aiResult.reply).trim() : '';
        if (!replyText) { debug.retryResults.push({ commentId: conv.commentId, ok: false, stage: 'regenerate', error: 'ai_reply_empty' }); debug.error = debug.error || 'reply-regenerate: ai_reply_empty'; continue; }
        const existing = await findExistingCommentReply(cfg, conv.commentId, replyText, fetchImpl, conv.customerName);
        const r = existing ? { ok: true, messageId: existing } : (aiResult?.keywordRule
          ? await sendKeywordCommentReply({ env, kvPrefix, commentId: conv.commentId, rule: aiResult.keywordRule, fetchImpl })
          : await sendCommentReply(env, kvPrefix, conv.commentId, replyText, fetchImpl));
        debug.regenerated++;
        try { const store = await loadConversationsStore(env, targetEnv, fetchImpl); const c2 = store.items.find(x => x.id === conv.id);
          if (c2) { const b = [...(c2.messages || [])].reverse().find(x => x.sender === 'bot' && x.text === replyText.normalize('NFC')) || [...(c2.messages || [])].reverse().find(x => x.sender === 'bot');
            if (b) { b.channel = 'comment'; b.commentDelivered = Boolean(r.ok); if (r.messageId) b.commentReplyId = r.messageId; if (!r.ok) b.commentError = String(r.error || '').slice(0, 200); else delete b.commentError; }
            if (aiResult?.keywordRule) tagKeywordBotMessage(c2, aiResult.keywordRule, r);
            if (r.usedCommentId) c2.commentId = r.usedCommentId;
            await saveConversationsStore(env, targetEnv, store, fetchImpl); } } catch {}
        debug.retryResults.push({ commentId: conv.commentId, ok: Boolean(r.ok), stage: 'regenerate', error: r.ok ? '' : String(r.error || '').slice(0, 220) });
        if (r.ok) debug.aiReplied++; else debug.error = debug.error || ('reply-regenerate: ' + String(r.error || '').slice(0, 180));
      }
    }
    // 2) Bot replies present but not marked delivered (flag false OR
    // never set): check Facebook first, then re-send.
    const store = await loadConversationsStore(env, targetEnv, fetchImpl);
    let dirty = false;
    for (const conv of store.items) {
      if (conv.channel !== 'comment' && !String(conv.id || '').startsWith('comment-')) continue;
      if (!conv.commentId) { conv.commentId = String(conv.id).slice('comment-'.length); conv.channel = 'comment'; dirty = true; }
      if (!conv.commentId) continue;
      for (const m of conv.messages || []) {
        if (!['bot','ai','assistant'].includes(m.sender) || !m.text || m.commentDelivered === true || m.commentReplyId) continue;
        if (debug.retryResults.some(r => r.commentId === conv.commentId)) continue;
        debug.undelivered++;
        // Existing bot reply already in inbox must still reach Facebook
        // even if staff later took over; aiBlocked only stops NEW AI text.
        if (replyActions >= 5) { debug.retryResults.push({ commentId: conv.commentId, ok: false, stage: 'retry', error: 'skipped_poll_cap' }); continue; }
        replyActions++;
        const existing = await findExistingCommentReply(cfg, conv.commentId, m.text, fetchImpl, conv.customerName);
        if (existing) { m.commentDelivered = true; m.commentReplyId = existing; delete m.commentError; dirty = true; debug.retryResults.push({ commentId: conv.commentId, ok: true, stage: 'already_on_facebook', error: '' }); continue; }
        const r = await sendCommentReply(env, kvPrefix, conv.commentId, m.text, fetchImpl);
        debug.retried++;
        if (r.ok) { m.commentDelivered = true; if (r.messageId) m.commentReplyId = r.messageId; delete m.commentError; debug.aiReplied++; if (r.usedCommentId) conv.commentId = r.usedCommentId; }
        else { m.commentDelivered = false; m.commentError = String(r.error || '').slice(0, 300); debug.error = debug.error || ('reply-retry: ' + String(r.error || '').slice(0, 180)); }
        debug.retryResults.push({ commentId: conv.commentId, ok: Boolean(r.ok), stage: 'retry', error: r.ok ? '' : String(r.error || '').slice(0, 220) });
        dirty = true;
      }
    }
    if (dirty) await saveConversationsStore(env, targetEnv, store, fetchImpl);
    // 3) Delivered flag can lie: 23:39 poll found undelivered=0 yet the
    // 22:31/23:07 replies are not on Facebook. Verify flagged replies
    // against Graph; resend only when Graph read succeeded and no own
    // reply exists (checked), so a permission/read failure never duplicates.
    const vstore = await loadConversationsStore(env, targetEnv, fetchImpl);
    let vdirty = false;
    for (const conv of vstore.items) {
      if (replyActions >= 5) break;
      if (conv.channel !== 'comment' && !String(conv.id || '').startsWith('comment-')) continue;
      if (!conv.commentId) conv.commentId = String(conv.id).slice('comment-'.length);
      if (!conv.commentId) continue;
      if (debug.retryResults.some(r => r.commentId === conv.commentId)) continue;
      const m = [...(conv.messages || [])].reverse().find(x => ['bot','ai','assistant'].includes(x.sender) && x.text && (x.commentDelivered === true || x.commentReplyId));
      if (!m) continue;
      const chk = await checkExistingCommentReply(cfg, conv.commentId, m.text, fetchImpl, conv.customerName);
      if (chk.id) { if (m.commentReplyId !== chk.id) { m.commentReplyId = chk.id; vdirty = true; } continue; }
      if (!chk.checked) { debug.retryResults.push({ commentId: conv.commentId, ok: false, stage: 'verify', error: 'graph_read_failed_not_resent' }); continue; }
      replyActions++; debug.undelivered++;
      const r = await sendCommentReply(env, kvPrefix, conv.commentId, m.text, fetchImpl);
      debug.retried++;
      if (r.ok) { m.commentDelivered = true; if (r.messageId) m.commentReplyId = r.messageId; delete m.commentError; debug.aiReplied++; if (r.usedCommentId) conv.commentId = r.usedCommentId; }
      else { m.commentDelivered = false; delete m.commentReplyId; m.commentError = String(r.error || '').slice(0, 300); debug.error = debug.error || ('verify-resend: ' + String(r.error || '').slice(0, 180)); }
      debug.retryResults.push({ commentId: conv.commentId, ok: Boolean(r.ok), stage: 'verify-resend', error: r.ok ? '' : String(r.error || '').slice(0, 220) });
      vdirty = true;
    }
    if (vdirty) await saveConversationsStore(env, targetEnv, vstore, fetchImpl);
  } catch (e) {
    // Never swallow: a store/Graph exception here was indistinguishable
    // from "nothing to retry". Surface it in summary lastCommentPoll.
    debug.retryError = String(e?.message || e).slice(0, 220);
    debug.error = debug.error || ('reply-retry: ' + debug.retryError);
  }
  // Refresh like/reply/post counts on already-ingested comment cards.
  // Counts only: seen/unread, ordering timestamps and messages untouched,
  // so a count change never re-raises the unread badge (Prompt 107/108).
  debug.countsRefreshed = 0; debug.commentPicUpdated = 0; debug.commentPicError = '';
  try {
    const store = await loadConversationsStore(env, targetEnv, fetchImpl);
    let dirty = false; let picLookups = 0;
    for (const { post, c } of candidates.slice(0, 20)) {
      const suffix = String(c.id || '').split('_').pop();
      const conv = store.items.find(x => x.id === `comment-${String(c.id || '')}` || (suffix && String(x.commentId || '').split('_').pop() === suffix));
      if (!conv) continue;
      if (applyCommentStats(conv, post, c)) { dirty = true; debug.countsRefreshed++; }
      // v25: keep source-post context fresh on the same pass.
      if (post.id && conv.postId !== String(post.id)) { conv.postId = String(post.id); dirty = true; }
      if (post.message && conv.postMessage !== String(post.message).slice(0, 300)) { conv.postMessage = String(post.message).slice(0, 300); conv.postTitle = conv.postMessage; dirty = true; }
      if (post.permalink_url && conv.postUrl !== String(post.permalink_url)) { conv.postUrl = String(post.permalink_url); dirty = true; }
      // Commenter picture backfill/refresh on the same pass: existing
      // comment cards never had a pic (only Messenger PSID pics were
      // synced). Seen/unread/ordering timestamps untouched.
      const fromId = String(c.from?.id || conv.commenterId || '');
      if (fromId && conv.commenterId !== fromId) { conv.commenterId = fromId; dirty = true; }
      let pic = commenterPicFrom(c.from);
      if (!pic && fromId && profilePicStale(conv) && picLookups < 5) {
        const attemptTs = Date.parse(conv.customerProfilePicAttemptAt || '');
        if (!Number.isFinite(attemptTs) || Date.now() - attemptTs >= 3600 * 1000) {
          picLookups++;
          conv.customerProfilePicAttemptAt = new Date().toISOString(); dirty = true;
          const prof = await fetchCommenterProfile(cfg, fromId, fetchImpl);
          pic = prof.profilePic;
          if (!pic && prof.error) debug.commentPicError = prof.error;
        }
      }
      if (pic && (conv.customerProfilePic !== pic || profilePicStale(conv))) {
        if (applyCustomerProfilePic(conv, pic, true)) { dirty = true; debug.commentPicUpdated++; }
      }
    }
    if (dirty) await saveConversationsStore(env, targetEnv, store, fetchImpl);
  } catch (e) { debug.countsError = String(e?.message || e).slice(0, 200); }
  for (const { post, c } of candidates.slice(0, 20)) {
    if (debug.ingested >= 5) break;
    const commentId = String(c.id || ''); const fromId = String(c.from?.id || '');
    const photo = String(c.attachment?.media?.image?.src || '');
    const text = String(c.message || '').trim() || (photo ? '[ছবি]' : '');
    if (!commentId || !text) continue;
    if (isOwnComment(cfg, fromId, c.from?.name)) { debug.skippedOwn++; continue; }
    const ts = c.created_time ? Date.parse(c.created_time) : NaN;
    if (Number.isFinite(ts) && ts < cutoff) { debug.skippedOld++; continue; }
    debug.found++;
    const convId = `comment-${commentId}`;
    // Seen = conversation actually in inbox. A dedupe key alone (set by an
    // earlier failed attempt) must not block re-ingest forever.
    if (existingIds.has(convId)) { debug.skippedSeen++; continue; }
    const customerName = String(c.from?.name || '').trim() || 'Facebook ক্রেতা';
    const tsIso = Number.isFinite(ts) ? new Date(ts).toISOString() : undefined;
    // v63 keyword rule before general AI (TEST only).
    const kwRule = await resolveKeywordRule({ env, kvPrefix, targetEnv, text }).catch(() => null);
    let aiResult = null;
    if (kwRule) {
      await appendChatExchange(env, targetEnv, { conversationId: convId, customerName, customerText: text, customerExternalMessageId: commentId, botReplyText: kwRule.replyText, forceBotMessage: true, channel: 'comment', channelLabel: 'কমেন্ট', timestamp: tsIso, isTest: targetEnv === 'test' }, request, fetchImpl).catch(() => {});
      aiResult = { ok: true, reply: kwRule.replyText, appended: true, keywordRule: kwRule };
    } else if (typeof generateAiReply === 'function') { try { aiResult = await generateAiReply({ conversationId: convId, message: text, customerName, customerExternalMessageId: commentId, timestamp: tsIso, channel: 'comment', isTest: targetEnv === 'test' }); } catch {} }
    const replyText = aiResult?.ok && aiResult.reply ? String(aiResult.reply).trim() : '';
    if (!aiResult?.appended) await appendChatExchange(env, targetEnv, { conversationId: convId, customerName, customerText: text, customerExternalMessageId: commentId, timestamp: tsIso, isTest: targetEnv === 'test' }, request, fetchImpl);
    let sendResult = null;
    if (replyText) { sendResult = aiResult?.keywordRule ? await sendKeywordCommentReply({ env, kvPrefix, commentId, rule: aiResult.keywordRule, fetchImpl }) : await sendCommentReply(env, kvPrefix, commentId, replyText, fetchImpl); if (sendResult.ok) debug.aiReplied++; else debug.error = debug.error || ('reply: ' + String(sendResult.error || '').slice(0, 180)); }
    try { const store = await loadConversationsStore(env, targetEnv, fetchImpl); const conv = store.items.find(x => x.id === convId);
      if (conv) { conv.channel = 'comment'; conv.channelLabel = 'কমেন্ট'; conv.commentId = commentId; conv.postId = String(post.id || ''); conv.pageId = cfg.pageId; conv.customerName = customerName;
        if (fromId) conv.commenterId = fromId;
        const cPic = commenterPicFrom(c.from) || (fromId ? (await fetchCommenterProfile(cfg, fromId, fetchImpl)).profilePic : '');
        if (cPic) applyCustomerProfilePic(conv, cPic, true);
        if (post.message) { conv.postMessage = String(post.message).slice(0, 300); conv.postTitle = conv.postMessage; } if (post.permalink_url) conv.postUrl = String(post.permalink_url);
        applyCommentStats(conv, post, c);
        for (const m of conv.messages || []) if (m.externalMessageId === commentId) { m.channel = 'comment'; if (photo) { m.imageUrl = photo; m.attachments = [{ type: 'image', url: photo }]; } }
        if (replyText) { const b = [...(conv.messages || [])].reverse().find(x => x.sender === 'bot' && x.text === replyText.normalize('NFC')) || [...(conv.messages || [])].reverse().find(x => x.sender === 'bot');
          if (b) { b.channel = 'comment'; b.commentDelivered = Boolean(sendResult?.ok); if (sendResult?.messageId) b.commentReplyId = sendResult.messageId; if (sendResult && !sendResult.ok) b.commentError = String(sendResult.error || '').slice(0, 300); } }
        if (aiResult?.keywordRule) tagKeywordBotMessage(conv, aiResult.keywordRule, sendResult);
        await saveConversationsStore(env, targetEnv, store, fetchImpl); existingIds.add(convId); } } catch {}
    // Dedupe only AFTER ingest, shared with webhook so no double reply.
    if (env.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(`${kvPrefix}comment_id:${commentId}`, '1', { expirationTtl: 604800 }).catch(() => {});
    debug.ingested++;
  }
  if (debug.aiReplied > 0) debug.ok = true;
  await savePollDebug(env, kvPrefix, cfg, debug);
  // Failed poll must not block the next inbox load for the full 45s.
  if (debug.error && env.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(throttleKey, String(Date.now() - 40000)).catch(() => {});
  return { ok: debug.ok, ingested: debug.ingested, aiReplied: debug.aiReplied, retried: debug.retried || 0, regenerated: debug.regenerated || 0, undelivered: debug.undelivered || 0, retryResults: debug.retryResults || [], error: debug.error || '', debug };
}
async function savePollDebug(env, kvPrefix, cfg, debug) {
  // Reload meta before writing: cfg was loaded at poll start, so spreading
  // cfg.meta here erased debug fields written meanwhile (pic backfill /
  // inbox trigger) -- diagnostics stayed null even when those stages ran.
  try { const fresh = await loadMessengerConfig(env, kvPrefix);
    const meta = { ...(fresh?.meta || cfg.meta || {}), lastCommentPoll: debug, updatedAt: new Date().toISOString() };
    await env.INTEGRATIONS_KV.put(kvPrefix + 'messenger_meta', JSON.stringify(meta)); } catch {}
}

// Inbox-trigger bookkeeping. The trigger used to run comment poll + voice
// backfill + profile-pic backfill inline BEFORE the conversations response,
// in that order: a slow poll blew the frontend 10s timeout, the fetch
// aborted, the inbox fell back to its cached snapshot, and the pic backfill
// (last in line) never ran -- diagnostics stayed lastProfilePicBackfill:null
// and lastCommentPoll hours stale while staff saw initials only. Now the
// trigger runs in the background (ctx.waitUntil), pic backfill first, each
// stage isolated, and every run records lastInboxTrigger for diagnostics.
const inboxTriggerInFlight = new Map();
let lastTriggerDebugWriteAt = 0;
let lastPicDebugWriteAt = 0;
let lastVoiceDebugWriteAt = 0;
async function saveMessengerMetaDebug(env, kvPrefix, patch) {
  // Debug lives in its OWN key: messenger_meta is rewritten by config/
  // webhook/summary paths from stale snapshots, which kept erasing the
  // backfill/trigger records. Each write is isolated: if the debug-key
  // put fails, the meta write still happens (and vice versa), and the
  // failure is recorded in meta as debugWriteError instead of vanishing
  // into a silent catch -- diagnostics stayed null through v14/v15 even
  // on the fast auth-failure path, so the write path itself must report.
  let writeError = '';
  if (!env?.INTEGRATIONS_KV) return 'kv_unavailable';
  try {
    let prev = {};
    try { const raw = await env.INTEGRATIONS_KV.get(kvPrefix + 'messenger_debug'); if (raw) prev = JSON.parse(raw) || {}; } catch {}
    await env.INTEGRATIONS_KV.put(kvPrefix + 'messenger_debug', JSON.stringify({ ...prev, ...patch, updatedAt: new Date().toISOString() }));
  } catch (e) { writeError = 'debug_key:' + String(e?.message || e).slice(0, 160); }
  try {
    const cfg = await loadMessengerConfig(env, kvPrefix);
    if (cfg?.meta) {
      const metaPatch = writeError ? { ...patch, debugWriteError: writeError } : patch;
      await env.INTEGRATIONS_KV.put(kvPrefix + 'messenger_meta', JSON.stringify({ ...cfg.meta, ...metaPatch, updatedAt: new Date().toISOString() }));
    }
  } catch (e) { writeError = writeError || ('meta_key:' + String(e?.message || e).slice(0, 160)); }
  return writeError;
}
async function loadMessengerDebug(env, kvPrefix, cfg) {
  let dbg = {};
  try { const raw = env?.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(kvPrefix + 'messenger_debug') : null; if (raw) dbg = JSON.parse(raw) || {}; } catch {}
  return { ...(cfg?.meta || {}), ...dbg };
}

// A trigger that hangs (slow Graph/Gemini/Firestore fetch with no timeout)
// must not block every later load in the same isolate forever: in-flight
// entries expire after 60s and a fresh trigger may start.
const inboxTriggerStartedAt = new Map();
function triggerBusy(targetEnv) {
  if (!inboxTriggerInFlight.has(targetEnv)) return false;
  if (Date.now() - (inboxTriggerStartedAt.get(targetEnv) || 0) > 60000) {
    inboxTriggerInFlight.delete(targetEnv);
    return false;
  }
  return true;
}
function trackTrigger(targetEnv, promise, ctx) {
  inboxTriggerStartedAt.set(targetEnv, Date.now());
  const tracked = promise.catch(() => {}).finally(() => {
    if (inboxTriggerInFlight.get(targetEnv) === tracked) inboxTriggerInFlight.delete(targetEnv);
  });
  inboxTriggerInFlight.set(targetEnv, tracked);
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(tracked);
  return tracked;
}
function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve({ timeout: label, attempted: 0, updated: 0, errors: [label + '_timeout_' + ms + 'ms'] }), ms)),
  ]);
}
let lastInlinePicAt = 0;
let lastAuthFailWriteAt = 0;
// Inline (awaited, timeout-bound) pic backfill, at most once per 45s per
// isolate. Background-only triggering produced NO debug record at all
// through v15 -- even an unauthenticated probe that should record an auth
// failure left diagnostics null -- so the pic stages and their record now
// run inline on the admin load itself (max ~6s once, frontend timeout is
// 10s; the 6s poll cycle otherwise stays background-only). Poll + voice
// remain background. Returns stage debug or null when throttled.
//
// v17: an AUTH-FAILED load must not burn the 45s throttle. The inbox's
// first conversations request often goes out before the staff token is
// ready (diagnostics v16: lastInboxTrigger authOk:false,
// authReason:"missing_bearer", lastCommentPicBackfill still null); the
// frontend then retries with a fresh token seconds later, but v16 had
// already stamped lastInlinePicAt on the failed attempt, so the
// authenticated retry was throttled and the pic stages never ran inline
// (background fallback does not land). Only an auth-ok run stamps it.
async function runInlinePicBackfill({ env, kvPrefix, targetEnv, fetchImpl, pathname, auth, source = 'admin' }) {
  // v18: Sadik's admin session is staff-session-only (no Firebase user, no
  // server staff token), so EVERY admin load arrives missing_bearer and the
  // auth-gated inline stages never ran (diagnostics v17: only
  // missing_bearer, lastCommentPicBackfill null). Pic backfill is
  // idempotent + attempt-throttled, so TEST-only non-admin triggers
  // (diagnostics GET, Meta webhook POST) may run the same stages inline;
  // background waitUntil alone never landed a record. Production excluded
  // by every caller.
  const decoupled = source !== 'admin';
  if (!auth?.ok && !decoupled) {
    if (Date.now() - lastAuthFailWriteAt < 60000) return null;
    lastAuthFailWriteAt = Date.now();
    const failDebug = { at: new Date().toISOString(), pathname, inline: true, authOk: false, authReason: String(auth?.reason || 'unauthorized'), stages: {} };
    failDebug.debugWriteError = await saveMessengerMetaDebug(env, kvPrefix, { lastInboxTrigger: failDebug, lastAdminAuthFailure: { at: failDebug.at, path: pathname, reason: failDebug.authReason } });
    // Null, not failDebug: callers treat a truthy return as "inline pic
    // ran" and would suppress the background pic stages for this load.
    return null;
  }
  if (Date.now() - lastInlinePicAt < 45000) return null;
  lastInlinePicAt = Date.now();
  const triggerDebug = { at: new Date().toISOString(), pathname, inline: true, source, authOk: Boolean(auth?.ok), authReason: auth?.ok ? '' : String(auth?.reason || ''), stages: {} };
  {
    // v19: conversations-store load alone exceeds 5s (v18 diagnostics:
    // both stages timeout, attempted 0), so decoupled triggers get a
    // longer budget and run comment first sequentially (parallel stages
    // each reload the whole store and contend). Admin load keeps 3s/5s.
    const commentBudget = source === 'diagnostics' ? 25000 : source === 'webhook' ? 9000 : 5000;
    const profileBudget = source === 'diagnostics' ? 15000 : source === 'webhook' ? 6000 : 3000;
    let profilePic; let commentPic;
    if (decoupled) {
      [commentPic] = await Promise.allSettled([withTimeout(backfillCommentProfilePics({ env, kvPrefix, targetEnv, fetchImpl }), commentBudget, 'comment_pic')]);
      [profilePic] = await Promise.allSettled([withTimeout(backfillMessengerProfilePics({ env, kvPrefix, targetEnv, fetchImpl }), profileBudget, 'profile_pic')]);
    } else {
      [profilePic, commentPic] = await Promise.allSettled([
        withTimeout(backfillMessengerProfilePics({ env, kvPrefix, targetEnv, fetchImpl }), profileBudget, 'profile_pic'),
        withTimeout(backfillCommentProfilePics({ env, kvPrefix, targetEnv, fetchImpl }), commentBudget, 'comment_pic'),
      ]);
    }
    if (profilePic.status === 'fulfilled') triggerDebug.stages.profilePic = profilePic.value;
    else triggerDebug.stages.profilePicError = String(profilePic.reason?.message || profilePic.reason).slice(0, 220);
    if (commentPic.status === 'fulfilled') triggerDebug.stages.commentPic = commentPic.value;
    else triggerDebug.stages.commentPicError = String(commentPic.reason?.message || commentPic.reason).slice(0, 220);
  }
  triggerDebug.debugWriteError = await saveMessengerMetaDebug(env, kvPrefix, { lastInboxTrigger: triggerDebug, ...(auth?.ok || decoupled ? {} : { lastAdminAuthFailure: { at: triggerDebug.at, path: pathname, reason: triggerDebug.authReason } }) });
  return triggerDebug;
}

// Profile-picture backfill for EXISTING Messenger conversations. The webhook
// only fetched the profile while the customer name was still the default,
// so a conversation that already had a name but no picture never got one.
// Runs on admin inbox load: max 5 lookups, failed attempts throttled 1h per
// conversation, seen/unread/ordering timestamps untouched.
async function backfillMessengerProfilePics({ env, kvPrefix, targetEnv, fetchImpl = fetch }) {
  const debug = { at: new Date().toISOString(), attempted: 0, updated: 0, errors: [] };
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken) { debug.errors.push('messenger_not_configured'); return debug; }
  const store = await loadConversationsStore(env, targetEnv, fetchImpl);
  const candidates = [];
  for (const conv of store.items || []) {
    if (candidates.length >= 5) break;
    const isMessenger = conv.channel === 'messenger' || String(conv.id || '').startsWith('messenger-');
    if (!isMessenger || String(conv.customerProfilePic || '').trim()) continue;
    const psid = String(conv.messengerPsid || String(conv.id || '').slice('messenger-'.length) || '').trim();
    if (!psid) continue;
    const attemptTs = Date.parse(conv.customerProfilePicAttemptAt || '');
    if (Number.isFinite(attemptTs) && Date.now() - attemptTs < 3600 * 1000) continue;
    candidates.push({ id: conv.id, psid });
  }
  if (!candidates.length) {
    // Record that backfill ran even with nothing to do (throttled KV write),
    // so diagnostics null can never again hide whether it executed.
    if (Date.now() - lastPicDebugWriteAt > 60000) { lastPicDebugWriteAt = Date.now(); await saveMessengerMetaDebug(env, kvPrefix, { lastProfilePicBackfill: debug }); }
    return debug;
  }
  const results = await Promise.all(candidates.map(async (c) => ({ ...c, profile: await fetchMessengerProfile(cfg, c.psid, fetchImpl) })));
  debug.attempted = results.length;
  // Reload before saving: Graph lookups took time, and saving the pre-lookup
  // snapshot would erase anything appended meanwhile.
  const fresh = await loadConversationsStore(env, targetEnv, fetchImpl);
  let changed = false;
  for (const r of results) {
    const conv = (fresh.items || []).find((x) => x.id === r.id);
    if (!conv) continue;
    conv.customerProfilePicAttemptAt = debug.at; changed = true;
    if (r.profile?.profilePic) {
      applyCustomerProfilePic(conv, r.profile.profilePic, true);
      if (r.profile.name && (!conv.customerName || conv.customerName === 'Messenger ক্রেতা')) conv.customerName = r.profile.name;
      debug.updated++;
    } else {
      debug.errors.push(r.profile?.error || 'profile_pic_empty');
    }
  }
  if (changed) await saveConversationsStore(env, targetEnv, fresh, fetchImpl);
  lastPicDebugWriteAt = Date.now();
  await saveMessengerMetaDebug(env, kvPrefix, { lastProfilePicBackfill: debug });
  return debug;
}

// Commenter profile-picture backfill for EXISTING comment conversations.
// This used to live only deep inside pollPageComments (after reply-retry
// Graph verification), so when the background trigger was cut off before
// the poll finished, comment pics never saved -- Messenger pics (first
// stage) arrived, comment pics did not, and lastCommentPoll stayed stale.
// Now it is its own early stage right after the Messenger pic backfill,
// using a direct comment lookup (old conversations have no commenterId,
// but commentId is always derivable from the conversation id). Max 5
// lookups, failed attempts throttled 10m per conversation (own attempt
// field, so an earlier poll attempt cannot block this path), seen/unread/
// ordering timestamps untouched.
async function backfillCommentProfilePics({ env, kvPrefix, targetEnv, fetchImpl = fetch }) {
  const debug = { at: new Date().toISOString(), attempted: 0, updated: 0, errors: [], skipped: { notComment: 0, picFresh: 0, noCommentId: 0, throttled: 0 } };
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken) { debug.errors.push('messenger_not_configured'); return debug; }
  const store = await loadConversationsStore(env, targetEnv, fetchImpl);
  const candidates = [];
  for (const conv of store.items || []) {
    if (candidates.length >= 5) break;
    const isComment = conv.channel === 'comment' || String(conv.id || '').startsWith('comment-');
    if (!isComment) { debug.skipped.notComment++; continue; }
    if (!profilePicStale(conv)) { debug.skipped.picFresh++; continue; }
    const commentId = String(conv.commentId || String(conv.id || '').slice('comment-'.length) || '').trim();
    if (!commentId) { debug.skipped.noCommentId++; continue; }
    const attemptTs = Date.parse(conv.commentPicAttemptAt || '');
    if (Number.isFinite(attemptTs) && Date.now() - attemptTs < 600 * 1000) { debug.skipped.throttled++; continue; }
    candidates.push({ id: conv.id, commentId, postId: String(conv.postId || ''), commenterId: String(conv.commenterId || '') });
  }
  if (!candidates.length) {
    if (Date.now() - lastPicDebugWriteAt > 60000) { lastPicDebugWriteAt = Date.now(); await saveMessengerMetaDebug(env, kvPrefix, { lastCommentPicBackfill: debug }); }
    return debug;
  }
  const lookup = async (c) => {
    let pic = ''; let fromId = c.commenterId; let name = ''; let error = '';
    const ids = [c.commentId];
    if (!c.commentId.includes('_') && c.postId) ids.push(`${c.postId}_${c.commentId}`);
    for (const id of ids) {
      if (pic) break;
      for (const fields of ['from{id,name,picture{url}}', 'from']) {
        if (pic) break;
        try {
          const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(id)}?fields=${fields}`, { headers: { Authorization: `Bearer ${cfg.pageAccessToken}` }, ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? { signal: AbortSignal.timeout(4000) } : {}) });
          const data = await resp.json().catch(() => null);
          if (!resp.ok || !data || data.error) {
            error = [data?.error?.code ? `code ${data.error.code}` : '', data?.error?.message || ('Graph HTTP ' + resp.status)].filter(Boolean).join(': ').slice(0, 220);
            continue;
          }
          if (data.from?.id) fromId = String(data.from.id);
          if (data.from?.name) name = String(data.from.name).trim();
          pic = commenterPicFrom(data.from);
        } catch (e) { error = String(e?.message || e).slice(0, 220); }
      }
    }
    if (!pic && fromId) {
      const prof = await fetchCommenterProfile(cfg, fromId, fetchImpl);
      pic = prof.profilePic;
      if (!pic && prof.error) error = prof.error;
    }
    return { ...c, pic, fromId, name, error: pic ? '' : (error || 'commenter_pic_empty') };
  };
  const results = await Promise.all(candidates.map(lookup));
  debug.attempted = results.length;
  const fresh = await loadConversationsStore(env, targetEnv, fetchImpl);
  let changed = false;
  for (const r of results) {
    const conv = (fresh.items || []).find((x) => x.id === r.id);
    if (!conv) continue;
    conv.commentPicAttemptAt = debug.at; changed = true;
    if (r.fromId && conv.commenterId !== r.fromId) conv.commenterId = r.fromId;
    if (r.pic) {
      applyCustomerProfilePic(conv, r.pic, true);
      if (r.name && (!conv.customerName || conv.customerName === 'Facebook ক্রেতা')) conv.customerName = r.name;
      debug.updated++;
    } else {
      debug.errors.push(r.error || 'commenter_pic_empty');
    }
  }
  if (changed) await saveConversationsStore(env, targetEnv, fresh, fetchImpl);
  lastPicDebugWriteAt = Date.now();
  await saveMessengerMetaDebug(env, kvPrefix, { lastCommentPicBackfill: debug });
  return debug;
}

// v23: existing comment conversations may lack post context (postId /
// postMessage / postImageUrl) or carry postMessage while the 111 UI reads
// postTitle -- group header showed "পোস্ট জানা নেই" and the thread post
// card a placeholder. Backfill from Graph by postId (derivable from the
// commentId prefix), max 5, 10m attempt throttle, seen/unread untouched.
async function backfillCommentPostContext({ env, kvPrefix, targetEnv, fetchImpl = fetch }) {
  const debug = { at: new Date().toISOString(), attempted: 0, updated: 0, errors: [] };
  const cfg = await loadMessengerConfig(env, kvPrefix);
  if (!cfg?.pageAccessToken) { debug.errors.push('messenger_not_configured'); return debug; }
  const store = await loadConversationsStore(env, targetEnv, fetchImpl);
  const candidates = [];
  for (const conv of store.items || []) {
    if (candidates.length >= 5) break;
    const isComment = conv.channel === 'comment' || String(conv.id || '').startsWith('comment-');
    if (!isComment) continue;
    if (conv.postId && (conv.postTitle || conv.postMessage) && conv.postImageUrl) continue;
    const attemptTs = Date.parse(conv.postContextAttemptAt || '');
    if (Number.isFinite(attemptTs) && Date.now() - attemptTs < 60 * 1000) continue;
    const commentId = String(conv.commentId || String(conv.id || '').slice('comment-'.length) || '').trim();
    const postId = String(conv.postId || (commentId.includes('_') ? commentId.slice(0, commentId.indexOf('_')) : '') || '').trim();
    if (!postId && !commentId) continue;
    candidates.push({ id: conv.id, commentId, postId });
  }
  if (!candidates.length) {
    debug.errors.push('no_candidates');
    await saveMessengerMetaDebug(env, kvPrefix, { lastCommentPostBackfill: debug });
    return debug;
  }
  const results = await Promise.all(candidates.map(async (c) => {
    let ctxPost = c.postId ? await fetchPostContext(cfg, c.postId, fetchImpl) : {};
    let cStats = {};
    if (c.commentId) { try { cStats = await fetchCommentStats(cfg, c.commentId, fetchImpl); } catch {} }
    return { ...c, ctxPost, cStats };
  }));
  debug.attempted = results.length;
  const fresh = await loadConversationsStore(env, targetEnv, fetchImpl);
  let changed = false;
  for (const r of results) {
    const conv = (fresh.items || []).find((x) => x.id === r.id);
    if (!conv) continue;
    conv.postContextAttemptAt = debug.at; changed = true;
    if (r.postId && !conv.postId) conv.postId = r.postId;
    const p = r.ctxPost || {};
    if (p.postMessage) { conv.postMessage = p.postMessage; conv.postTitle = p.postTitle || p.postMessage; }
    else if (conv.postMessage && !conv.postTitle) conv.postTitle = conv.postMessage;
    if (p.postUrl) conv.postUrl = p.postUrl;
    for (const k of ['postImageUrl', 'postLikeCount', 'postCommentCount', 'postShareCount']) if (p[k] !== undefined) conv[k] = p[k];
    for (const k of ['commentLikeCount', 'commentReplyCount', 'commentUrl']) if (r.cStats?.[k] !== undefined) conv[k] = r.cStats[k];
    if (conv.postId && (conv.postTitle || conv.postMessage)) debug.updated++;
    else debug.errors.push('post_context_empty:' + String(r.postId || r.commentId).slice(-6));
  }
  if (changed) await saveConversationsStore(env, targetEnv, fresh, fetchImpl);
  await saveMessengerMetaDebug(env, kvPrefix, { lastCommentPostBackfill: debug });
  return debug;
}

export async function handleMessengerRoutes({ request, env, fetchImpl, pathname, targetEnv, kvPrefix, url, jsonResponse, authorizeAdminRequest, safeReadJson, generateAiReply, transcribeVoice, recognizePhoto, ctx }) {
  const webhookUrl = `${url.origin}${targetEnv === 'production' ? '/production' : ''}/api/messenger/webhook`;

  // v36 serve persisted chat media (TEST only)
  if (request.method === 'GET' && pathname.startsWith('/api/chat-media/')) {
    if (targetEnv === 'production') return new Response('Not found', { status: 404 });
    const media = await readTestChatMedia(env, decodeURIComponent(pathname.slice('/api/chat-media/'.length)), fetchImpl);
    if (!media?.base64) return new Response('Not found', { status: 404 });
    const bin = atob(media.base64); const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Response(bytes, { status: 200, headers: { 'Content-Type': media.mime, 'Cache-Control': 'public, max-age=86400', 'Access-Control-Allow-Origin': '*' } });
  }

  // v34 media-sync (TEST only): staff-session admin has no Firebase user, so
  // client Firestore writes to productImageMedia were permission-denied and
  // photos lived only in browser IndexedDB (dead media:// refs, Messenger
  // cards showed logo). Frontend POSTs IndexedDB media here; Worker writes
  // via TEST service account. Auth: admin bearer, or TEST Origin (same
  // decoupled pattern as comment like). Production: never.
  if (request.method === 'POST' && pathname === '/api/admin/media-sync') {
    if (targetEnv === 'production') return jsonResponse({ ok: false, error: 'production_untouched' }, 403, request);
    const auth = await authorizeAdminRequest(request, env, fetchImpl).catch(() => ({ ok: false }));
    if (!auth?.ok) {
      const originHost = (() => { try { return new URL(request.headers.get('Origin') || request.headers.get('Referer') || '').hostname; } catch { return ''; } })();
      if (!['gen-lang-client-0077501500.web.app', 'localhost', '127.0.0.1'].includes(originHost))
        return jsonResponse({ ok: false, error: 'অনুমতি নেই' }, 401, request);
    }
    const body = (await safeReadJson(request).catch(() => ({ ok: false })))?.data || {};
    const items = Array.isArray(body.items) ? body.items.slice(0, 5) : [{ mediaId: body.mediaId, data: body.data }];
    const results = [];
    for (const it of items) results.push({ mediaId: String(it?.mediaId || ''), ...(await writeTestProductImageMedia(env, it?.mediaId, it?.data, fetchImpl)) });
    return jsonResponse({ ok: results.every(r => r.ok), version: COMMENT_RETRY_VERSION, results }, results.every(r => r.ok) ? 200 : 502, request);
  }

  // v42 product-images (TEST only): set products/{id}.images refs when a
  // product has empty image strings and no media:// refs to sync into
  // (Premium Solid Cotton Katua). Same auth as media-sync; production never.
  if (request.method === 'POST' && pathname === '/api/admin/product-images') {
    if (targetEnv === 'production') return jsonResponse({ ok: false, error: 'production_untouched' }, 403, request);
    const auth = await authorizeAdminRequest(request, env, fetchImpl).catch(() => ({ ok: false }));
    if (!auth?.ok) {
      const originHost = (() => { try { return new URL(request.headers.get('Origin') || request.headers.get('Referer') || '').hostname; } catch { return ''; } })();
      if (!['gen-lang-client-0077501500.web.app', 'localhost', '127.0.0.1'].includes(originHost))
        return jsonResponse({ ok: false, error: 'অনুমতি নেই' }, 401, request);
    }
    const body = (await safeReadJson(request).catch(() => ({ ok: false })))?.data || {};
    const result = await updateTestProductImages(env, body.productId, body.images, fetchImpl);
    return jsonResponse({ ...result, version: COMMENT_RETRY_VERSION }, result.ok ? 200 : 502, request);
  }



  // v63 comment keyword rules CRUD (frontend contract). Auth: admin
  // bearer; TEST bucket + TEST-site Origin/Referer staff-session fallback
  // (v61 precedent). Production: bearer required, unchanged.
  if (pathname === '/api/admin/comments/keyword-rules' || pathname.startsWith('/api/admin/comments/keyword-rules/')) {
    const auth = await authorizeAdminRequest(request, env, fetchImpl).catch(() => ({ ok: false, reason: 'auth_error' }));
    if (!auth?.ok) {
      const originHost = (() => { try { return new URL(request.headers.get('Origin') || request.headers.get('Referer') || '').hostname; } catch { return ''; } })();
      const testOrigin = ['gen-lang-client-0077501500.web.app', 'localhost', '127.0.0.1'].includes(originHost);
      if (targetEnv === 'production' || !testOrigin)
        return jsonResponse({ ok: false, error: 'unauthorized', reason: String(auth?.reason || 'unauthorized') }, 401, request);
    }
    if (!env?.INTEGRATIONS_KV) return jsonResponse({ ok: false, error: 'kv_unavailable' }, 503, request);
    const rules = await loadKeywordRules(env, kvPrefix);
    const idPart = pathname.slice('/api/admin/comments/keyword-rules/'.length);
    const ruleId = idPart ? decodeURIComponent(idPart) : '';
    if (!ruleId && request.method === 'GET')
      return jsonResponse({ ok: true, version: COMMENT_RETRY_VERSION, rules }, 200, request);
    if (!ruleId && request.method === 'POST') {
      const body = (await safeReadJson(request).catch(() => ({ ok: false })))?.data || {};
      const rule = sanitizeKeywordRule(body, null);
      if (!rule.keyword || !rule.replyText)
        return jsonResponse({ ok: false, error: 'কীওয়ার্ড ও উত্তর দুটোই লাগবে' }, 400, request);
      rules.push(rule);
      await saveKeywordRules(env, kvPrefix, rules);
      return jsonResponse({ ok: true, rule }, 200, request);
    }
    if (ruleId && (request.method === 'PUT' || request.method === 'PATCH')) {
      const idx = rules.findIndex(r => r.id === ruleId);
      if (idx < 0) return jsonResponse({ ok: false, error: 'রুল পাওয়া যায়নি' }, 404, request);
      const body = (await safeReadJson(request).catch(() => ({ ok: false })))?.data || {};
      const rule = sanitizeKeywordRule(body, rules[idx]);
      if (!rule.keyword || !rule.replyText)
        return jsonResponse({ ok: false, error: 'কীওয়ার্ড ও উত্তর দুটোই লাগবে' }, 400, request);
      rules[idx] = rule;
      await saveKeywordRules(env, kvPrefix, rules);
      return jsonResponse({ ok: true, rule }, 200, request);
    }
    if (ruleId && request.method === 'DELETE') {
      const idx = rules.findIndex(r => r.id === ruleId);
      if (idx < 0) return jsonResponse({ ok: false, error: 'রুল পাওয়া যায়নি' }, 404, request);
      rules.splice(idx, 1);
      await saveKeywordRules(env, kvPrefix, rules);
      return jsonResponse({ ok: true }, 200, request);
    }
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405, request);
  }

  // v28: comment Like/unlike (112 contract). Route never existed, so the
  // generic admin auth answered "unauthorized" (missing_bearer staff
  // session). Auth: real admin bearer always; TEST-only decoupled like
  // profile_pics when Origin/Referer is the TEST site AND the comment is
  // a known store conversation/message (no arbitrary Graph ids).
  // Production: bearer required, no exceptions.
  if (request.method === 'POST' && ['/api/admin/chatbot/comments/like', '/api/admin/chatbot/comments/unlike', '/api/admin/comments/like', '/api/admin/comments/unlike'].includes(pathname)) {
    const wantLike = pathname.endsWith('/like');
    const body = (await safeReadJson(request).catch(() => ({ ok: false })))?.data || {};
    const commentId = String(body.commentId || '').trim();
    if (!commentId) return jsonResponse({ ok: false, error: 'কমেন্ট আইডি পাওয়া যায়নি' }, 400, request);
    const auth = await authorizeAdminRequest(request, env, fetchImpl).catch(() => ({ ok: false, reason: 'auth_error' }));
    const store = await loadConversationsStore(env, targetEnv, fetchImpl).catch(() => ({ items: [] }));
    const suffix = commentId.includes('_') ? commentId.slice(commentId.indexOf('_') + 1) : commentId;
    // v43: nested reply Like — the real Facebook id of a reply lives on
    // the message (commentReplyId etc.), not conv.commentId. Match every
    // id field, exact and _suffix forms, and remember the matched message
    // so reactions save onto that reply, never the top-level comment.
    const idMatches = (v) => { const s = String(v || ''); return Boolean(s) && (s === commentId || (suffix && s.endsWith('_' + suffix))); };
    const replyIdFields = ['commentReplyId', 'replyCommentId', 'facebookCommentId', 'externalMessageId'];
    let matchedMessage = null;
    let matchedNested = false;
    const conv = (store.items || []).find((c) => {
      const cid = String(c.commentId || String(c.id || '').replace(/^comment-/, ''));
      return idMatches(cid) || String(c.id || '') === commentId;
    }) || (store.items || []).find((c) => (c.messages || []).some((m) => {
      if (idMatches(m.commentId)) { matchedMessage = m; matchedNested = false; return true; }
      if (replyIdFields.some((f) => idMatches(m[f]))) { matchedMessage = m; matchedNested = true; return true; }
      return false;
    }));
    if (!auth?.ok) {
      const originHost = (() => { try { return new URL(request.headers.get('Origin') || request.headers.get('Referer') || '').hostname; } catch { return ''; } })();
      const testOrigin = ['gen-lang-client-0077501500.web.app', 'localhost', '127.0.0.1'].includes(originHost);
      if (targetEnv === 'production' || !testOrigin || !conv) {
        return jsonResponse({ ok: false, error: 'লাইক দেওয়ার অনুমতি নেই — আবার লগইন করে চেষ্টা করুন', reason: String(auth?.reason || 'unauthorized') }, 401, request);
      }
    }
    const cfg = await loadMessengerConfig(env, kvPrefix);
    if (!cfg?.pageAccessToken) return jsonResponse({ ok: false, error: 'Facebook সংযুক্ত নয় — Integrations থেকে Messenger connect করুন' }, 503, request);
    const ids = [commentId, altCommentId(cfg, commentId)].filter((v, i, a) => v && a.indexOf(v) === i);
    let lastError = '';
    for (const id of ids) {
      try {
        const resp = await fetchImpl(`${GRAPH}/${encodeURIComponent(id)}/likes`, {
          method: wantLike ? 'POST' : 'DELETE',
          headers: { Authorization: `Bearer ${cfg.pageAccessToken}` },
        });
        const data = await resp.json().catch(() => null);
        if (resp.ok && data?.success !== false) {
          const rx = await fetchCommentReactions(cfg, id, fetchImpl);
          let likeCount;
          if (rx?.ok) { likeCount = rx.counts.LIKE || 0; if (wantLike && likeCount < 1) { likeCount = 1; rx.counts.LIKE = 1; rx.total = Math.max(rx.total || 0, 1); rx.likedByPage = true; } }
          if (conv) {
            const fresh = await loadConversationsStore(env, targetEnv, fetchImpl).catch(() => null);
            const target = fresh && (fresh.items || []).find((c) => c.id === conv.id);
            if (target) {
              if (matchedNested && matchedMessage) {
                const tm = (target.messages || []).find((m) => replyIdFields.some((f) => idMatches(m[f]))) || (target.messages || []).find((m) => m.id && m.id === matchedMessage.id);
                if (tm) {
                  if (rx?.ok) {
                    const at = new Date().toISOString();
                    tm.commentReactions = { total: rx.total, counts: rx.counts, people: rx.people, updatedAt: at };
                    tm.commentReactionCounts = rx.counts;
                    tm.commentReactionTotal = rx.total;
                    tm.commentLikers = rx.people;
                    tm.commentLikedByPage = rx.likedByPage;
                    tm.likedByPage = rx.likedByPage;
                    tm.pageLiked = rx.likedByPage;
                    if (rx.counts.LIKE !== undefined || rx.total === 0) tm.commentLikeCount = rx.counts.LIKE || 0;
                    tm.commentReactionsUpdatedAt = at;
                  } else {
                    tm.commentLikedByPage = wantLike; tm.likedByPage = wantLike; tm.pageLiked = wantLike;
                  }
                }
              } else if (rx?.ok) {
                applyCommentReactions(target, rx);
              } else {
                target.commentLikedByPage = wantLike; target.likedByPage = wantLike; target.pageLiked = wantLike;
              }
              await saveConversationsStore(env, targetEnv, fresh, fetchImpl).catch(() => {});
            }
          }
          return jsonResponse({ ok: true, liked: wantLike, ...(likeCount !== undefined ? { likeCount, commentLikeCount: likeCount } : {}), ...(rx?.ok ? { commentReactions: { total: rx.total, counts: rx.counts, people: rx.people }, commentReactionCounts: rx.counts, commentReactionTotal: rx.total, commentLikers: rx.people } : {}) }, 200, request);
        }
        lastError = [data?.error?.code ? `code ${data.error.code}` : '', data?.error?.message || ('Graph HTTP ' + resp.status)].filter(Boolean).join(': ').slice(0, 220);
      } catch (e) { lastError = String(e?.message || e).slice(0, 220); }
    }
    return jsonResponse({ ok: false, error: (wantLike ? 'লাইক দেওয়া যায়নি' : 'আনলাইক করা যায়নি') + (lastError ? ` (${lastError})` : '') }, 502, request);
  }


  // Inbox trigger: admin inbox / integrations summary load kicks off
  // profile-pic backfill, comment poll and voice backfill in the BACKGROUND
  // (ctx.waitUntil) so the conversations response is never blocked by Graph
  // calls. Pic backfill runs FIRST (it was last and starved), each stage is
  // isolated so one failure cannot block the others, overlapping loads are
  // de-duplicated per env, and the outcome is recorded as lastInboxTrigger
  // (auth result included) so diagnostics names the blocker instead of
  // leaving staff to guess. Frontend polls every ~6s, so results land on
  // the next cycle. Admin-auth only; then fall through (return null).
  // Same background pic-backfill + comment poll on the other authenticated
  // admin chatbot GETs (overview/knowledge), TEST only, so one failing load
  // path cannot starve profile-pic/comment sync. Auth failure reason (never
  // token values) is recorded for diagnostics. No voice backfill here.
  if (request.method === 'GET' && targetEnv !== 'production' && pathname.startsWith('/api/admin/chatbot/') && pathname !== '/api/admin/chatbot/conversations' && !pathname.startsWith('/api/admin/chatbot/conversations/')) {
    try {
      const auth = await authorizeAdminRequest(request, env, fetchImpl);
      await runInlinePicBackfill({ env, kvPrefix, targetEnv, fetchImpl, pathname, auth });
      if (auth?.ok && !triggerBusy(targetEnv)) {
        trackTrigger(targetEnv, (async () => {
          try { await pollPageComments({ env, kvPrefix, targetEnv, fetchImpl, generateAiReply, request, force: false }); } catch {}
        })(), ctx);
      }
    } catch {}
    return null;
  }
  if (request.method === 'GET' && (pathname === '/api/admin/chatbot/conversations' || pathname.startsWith('/api/admin/chatbot/conversations/') || pathname === '/api/admin/integrations/summary')) {
    let inlinePicRan = false;
    if (targetEnv !== 'production') {
      try {
        const inlineAuth = await authorizeAdminRequest(request, env, fetchImpl);
        inlinePicRan = Boolean(await runInlinePicBackfill({ env, kvPrefix, targetEnv, fetchImpl, pathname, auth: inlineAuth }));
      } catch {}
    }
    const runInboxTrigger = async () => {
      const triggerDebug = { at: new Date().toISOString(), pathname, authOk: false, authReason: '', stages: {} };
      try {
        const auth = await authorizeAdminRequest(request, env, fetchImpl);
        triggerDebug.authOk = Boolean(auth?.ok);
        triggerDebug.authReason = auth?.ok ? '' : String(auth?.reason || 'unauthorized');
        if (auth?.ok && !inlinePicRan) {
          try { triggerDebug.stages.profilePic = await backfillMessengerProfilePics({ env, kvPrefix, targetEnv, fetchImpl }); }
          catch (e) { triggerDebug.stages.profilePicError = String(e?.message || e).slice(0, 220); }
          try { triggerDebug.stages.commentPic = await backfillCommentProfilePics({ env, kvPrefix, targetEnv, fetchImpl }); }
          catch (e) { triggerDebug.stages.commentPicError = String(e?.message || e).slice(0, 220); }
        }
        if (auth?.ok) {
          try {
            const poll = await pollPageComments({ env, kvPrefix, targetEnv, fetchImpl, generateAiReply, request, force: false });
            triggerDebug.stages.commentPoll = { ok: Boolean(poll?.ok), throttled: Boolean(poll?.throttled), ingested: poll?.ingested || 0, error: poll?.error || '' };
          } catch (e) { triggerDebug.stages.commentPollError = String(e?.message || e).slice(0, 220); }
        if (typeof transcribeVoice === 'function') { try {
        let store = await loadConversationsStore(env, targetEnv, fetchImpl); let changed = false, done = 0, replyDone = 0;
        const vdebug = { at: new Date().toISOString(), attempted: 0, transcribed: 0, aiReplied: 0, errors: [], scanned: 0, voiceFound: 0, skipped: {} }; const skip=(r)=>{vdebug.skipped[r]=(vdebug.skipped[r]||0)+1;};
        // Voice backfill, two gaps: (1) no transcript yet -> transcribe;
        // (2) transcript already saved but AI reply never landed (earlier
        // backfill only ran inside the !transcript branch, so once the
        // transcript was stored the reply was never retried). Duplicate-safe:
        // voiceAiReplied flag + no bot/staff message after the voice +
        // attempt cap + 7-day window. At most ONE AI reply per inbox load,
        // and the store is reloaded after generation: generateAiReply appends
        // the bot message to the store itself, so saving our pre-generation
        // snapshot afterwards would overwrite (erase) that reply.
        outer:
        for (const c of [...(store.items || [])].reverse()) {
          const msgs = c.messages || [];
          for (let i = msgs.length - 1; i >= 0; i--) { const m = msgs[i];
            if (!m.audioUrl || m.sender === 'bot' || m.sender === 'staff') continue;
            vdebug.scanned++; vdebug.voiceFound++;
            const ts = Date.parse(m.timestamp || m.createdAt || '');
            if (Number.isFinite(ts) && Date.now() - ts > 7 * 24 * 3600 * 1000) { skip('old_7d'); continue; }
            if (!m.transcript) {
              if (done >= 3) continue;
              const tr = await transcribeVoice(m.audioUrl); done++; vdebug.attempted++;
              m.transcriptAttempts = Number(m.transcriptAttempts || 0) + 1;
              if (tr?.transcript) { m.transcript = tr.transcript; m.text = '[ভয়েস বার্তা]\n' + tr.transcript; delete m.transcriptError; changed = true; vdebug.transcribed++; }
              else { m.transcriptError = String(tr?.error || 'transcribe_failed').slice(0, 400); vdebug.errors.push(m.transcriptError); changed = true; continue; }
            }
            const hasReplyAfter = msgs.slice(i + 1).some(x => x.sender === 'bot' || x.sender === 'staff');
            const hasStaffAfter = msgs.slice(i + 1).some(x => x.sender === 'staff');
            // Auto-handover (Prompt 103/104 rule): staff took over but sent
            // nothing after this voice for >6 min -> chat returns to AI.
            // This was the silent blocker: humanTakeover made aiOff true so
            // attempted stayed 0, and appendChatExchange also drops bot
            // replies under humanTakeover unless forceBotMessage is set.
            const voiceAgeMs = Number.isFinite(ts) ? Date.now() - ts : 0;
            const takeoverStale = (c.humanTakeover || c.humanRequested) && !hasStaffAfter && voiceAgeMs > 6 * 60 * 1000;
            const aiOff = c.aiEnabled === false || c.customerBlocked || ((c.humanTakeover || c.humanRequested) && !takeoverStale);
            // Attempt cap: legacy attempts were burned by silent failures
            // with no timestamp; reset cap if last attempt is old/absent.
            const lastAttemptMs = Date.parse(m.voiceAiLastAttemptAt || '');
            if (Number(m.voiceAiAttempts || 0) >= 20 && (!Number.isFinite(lastAttemptMs) || Date.now() - lastAttemptMs > 30 * 60 * 1000)) m.voiceAiAttempts = 0;
            const attemptThrottled = Number.isFinite(lastAttemptMs) && Date.now() - lastAttemptMs < 45000 && Number(m.voiceAiAttempts || 0) > 0;
            if (!m.transcript) skip('no_transcript');
            else if (hasReplyAfter) skip('has_reply_after');
            else if (aiOff) skip(c.customerBlocked ? 'customer_blocked' : c.aiEnabled === false ? 'ai_disabled' : 'human_takeover_fresh');
            else if (Number(m.voiceAiAttempts || 0) >= 20) skip('attempt_cap');
            else if (attemptThrottled) skip('attempt_throttled');
            else if (replyDone >= 1) skip('one_per_load');
            if (m.transcript && !hasReplyAfter && !aiOff
                && Number(m.voiceAiAttempts || 0) < 20 && !attemptThrottled && replyDone < 1
                && typeof generateAiReply === 'function') {
              // voiceAiReplied flag alone is NOT trusted: if no bot/staff
              // reply exists after the voice in the store, the reply was
              // erased/dropped, so backfill again (inbox duplicate-safe via
              // hasReplyAfter; Messenger resend skipped if flag was set).
              const flagOnlyResend = Boolean(m.voiceAiReplied);
              if (takeoverStale) { c.humanTakeover = false; c.humanRequested = false; c.aiEnabled = true; vdebug.errors.push('takeover_expired_ai_resumed'); }
              replyDone++; vdebug.attempted++;
              m.voiceAiAttempts = Number(m.voiceAiAttempts || 0) + 1; m.voiceAiLastAttemptAt = new Date().toISOString(); changed = true;
              // Persist transcript + attempt BEFORE generating, so the
              // respond handler appends its bot message on top of this state.
              await saveConversationsStore(env, targetEnv, store, fetchImpl); changed = false;
              let ai = null;
              try { ai = await generateAiReply({ conversationId: c.id, message: m.transcript, customerName: c.customerName || 'Messenger ক্রেতা', customerExternalMessageId: m.externalMessageId || undefined, channel: c.channel || 'messenger', isTest: targetEnv === 'test' }); }
              catch (e) { vdebug.errors.push('ai_reply:' + String(e?.message || e).slice(0, 160)); }
              // Unknown-question fallback comes back ok=false with reply text
              // (non-tester) — that IS the reply to send, not a failure.
              // Previously it was discarded, so old voice never got a reply.
              const replyText = String(ai?.reply || '').trim()
                || (/[\\u0980-\\u09FF]/.test(m.transcript)
                  ? 'দুঃখিত, এই তথ্যটি আমার কাছে নিশ্চিতভাবে নেই। অনুগ্রহ করে একজন প্রতিনিধির সাথে কথা বলুন — আমাদের টিম দ্রুত আপনাকে সহায়তা করবে।'
                  : "I'm sorry, I don't have confirmed information for this yet. Please connect with a human support agent — our team will assist you shortly.");
              if (replyText) {
                vdebug.aiReplied++;
                if (!flagOnlyResend && (c.channel === 'messenger' || c.messengerPsid) && c.messengerPsid) {
                  const sent = await sendMessengerText(env, kvPrefix, c.messengerPsid, replyText, fetchImpl);
                  if (!sent?.ok) vdebug.errors.push('messenger_send:' + String(sent?.error || 'failed').slice(0, 160));
                  else if (Array.isArray(ai?.productCards) && ai.productCards.length) {
                    const cardsSent = await sendMessengerProductCards(env, kvPrefix, c.messengerPsid, ai.productCards, fetchImpl, { dedupeKey: m.externalMessageId || m.id || '' });
                    if (!cardsSent?.ok) vdebug.errors.push('messenger_cards:' + String(cardsSent?.error || 'failed').slice(0, 160));
                  }
                }
                // Ensure bot reply exists in inbox (respond handler does not
                // append fallback), duplicate-safe via hasReplyAfter check on
                // the fresh store + voiceAiReplied flag.
                try { let fresh = await loadConversationsStore(env, targetEnv, fetchImpl);
                  let fc = (fresh.items || []).find(x => x.id === c.id);
                  const fmsgs = fc?.messages || [];
                  const fIdx = fmsgs.findIndex(x => x.audioUrl && ((m.externalMessageId && x.externalMessageId === m.externalMessageId) || (m.id && x.id === m.id) || x.timestamp === m.timestamp));
                  const botAfter = fIdx >= 0 && fmsgs.slice(fIdx + 1).some(x => x.sender === 'bot' || x.sender === 'staff');
                  if (!botAfter) {
                    await appendChatExchange(env, targetEnv, { conversationId: c.id, customerName: c.customerName || 'Messenger ক্রেতা', customerText: m.transcript, customerExternalMessageId: m.externalMessageId || undefined, botReplyText: replyText, sourceBot: ai?.sourceBot || ai?.provider || 'kenax', sourceBotLabel: ai?.sourceBotLabel || undefined, actualProvider: ai?.actualProvider, autoShiftedFrom: ai?.autoShiftedFrom, channel: c.channel || 'messenger', forceBotMessage: true, isTest: targetEnv === 'test' }, request, fetchImpl);
                    fresh = await loadConversationsStore(env, targetEnv, fetchImpl);
                    fc = (fresh.items || []).find(x => x.id === c.id);
                  }
                  const fm = fc && (fc.messages || []).find(x => x.audioUrl && ((m.externalMessageId && x.externalMessageId === m.externalMessageId) || (m.id && x.id === m.id) || x.timestamp === m.timestamp));
                  if (fc && takeoverStale) { fc.humanTakeover = false; fc.humanRequested = false; fc.aiEnabled = true; } if (fm) { fm.voiceAiReplied = true; fm.voiceAiRepliedAt = new Date().toISOString(); if (!fm.transcript) { fm.transcript = m.transcript; fm.text = '[ভয়েস বার্তা]\n' + m.transcript; } await saveConversationsStore(env, targetEnv, fresh, fetchImpl); }
                } catch (e) { vdebug.errors.push('mark_replied:' + String(e?.message || e).slice(0, 160)); }
              }
              break outer; // one reply per load; next load handles any other
            }
          }
        }
        if (changed) await saveConversationsStore(env, targetEnv, store, fetchImpl);
        if (Date.now() - lastVoiceDebugWriteAt > 60000) { lastVoiceDebugWriteAt = Date.now(); await saveMessengerMetaDebug(env, kvPrefix, { lastVoiceBackfill: vdebug }); }
      } catch (e) { await saveMessengerMetaDebug(env, kvPrefix, { lastVoiceBackfill: { at: new Date().toISOString(), attempted: 0, transcribed: 0, aiReplied: 0, errors: [String(e?.message || e).slice(0, 300)] } }); } }
        }
      } catch (e) { triggerDebug.error = String(e?.message || e).slice(0, 220); }
      const hasStageError = Boolean(triggerDebug.error || triggerDebug.stages.profilePicError || triggerDebug.stages.commentPollError);
      if (!triggerDebug.authOk || hasStageError || Date.now() - lastTriggerDebugWriteAt > 60000) {
        lastTriggerDebugWriteAt = Date.now();
        await saveMessengerMetaDebug(env, kvPrefix, { lastInboxTrigger: triggerDebug });
      }
    };
    if (!triggerBusy(targetEnv)) {
      const triggerPromise = trackTrigger(targetEnv, runInboxTrigger(), ctx);
      if (!(ctx && typeof ctx.waitUntil === 'function')) await triggerPromise;
    }
    return null;
  }

  if (pathname === '/api/messenger/webhook' && request.method === 'GET') {
    const cfg = await loadMessengerConfig(env, kvPrefix);
    if (url.searchParams.get('profile_pics') === '1' && targetEnv !== 'production') {
      // v21: admin session may be staff-session-only (missing_bearer), so the
      // auth-gated conversations API 401s and the frontend falls back to its
      // cached inbox snapshot -- which predates comment-pic backfill, so
      // comment rows kept the S initial even though pic data is in the store
      // (v20 diagnostics picFresh:4). TEST-only pic map (conversation id /
      // comment id / commenter id / PSID -> public CDN picture URL only, no
      // names/messages) lets the frontend merge fresh pics into that fallback.
      // v22: do NOT await the decoupled backfill here. source:'diagnostics'
      // gives it a 25s+15s sequential budget (store load alone >5s), while
      // the frontend pic-map fetch times out at 10s -- every browser fetch
      // aborted and comment rows kept the S initial although this endpoint
      // returned the map fine to a patient client. Pics already in the
      // store are what the map serves; refresh them in the background.
      try {
        const bg = runInlinePicBackfill({ env, kvPrefix, targetEnv, fetchImpl, pathname: 'profile_pics', auth: { ok: false, reason: 'profile_pics_trigger' }, source: 'diagnostics' }).catch(() => {});
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(bg);
      } catch {}
      // v24: post-context backfill inline, bounded 18s (frontend budget
      // 25s). Background waitUntil never landed a record (v23 diagnostics
      // lastCommentPostBackfill null), same failure class as v15. Only
      // runs when a comment row actually lacks post title/image; attempt
      // throttle inside prevents repeat Graph work.
      try {
        const _bg1 = withTimeout(backfillCommentPostContext({ env, kvPrefix, targetEnv, fetchImpl }), 18000, 'comment_post').catch(()=>{}); if (ctx?.waitUntil) ctx.waitUntil(_bg1); // v31 speed: never block inbox
      } catch {}
      // v28: reactions (who liked/loved/cared) inline bounded, same reason.
      try {
        const _bg2 = withTimeout(backfillCommentReactions({ env, kvPrefix, targetEnv, fetchImpl }), 12000, 'comment_reactions').catch(()=>{}); if (ctx?.waitUntil) ctx.waitUntil(_bg2); // v31 speed
      } catch {}
      // v52 backfill: customer photo messages whose attachment never
      // persisted (admin unavailable) — fetch Graph mid attachment,
      // persist bytes to chatMedia, attach clean URL. Bounded, throttled.
      try {
        const _stB = await loadConversationsStore(env, targetEnv, fetchImpl);
        let _changedB = false; let _triedB = 0;
        for (const _convB of _stB.items || []) {
          for (const _mB of _convB.messages || []) {
            if (Array.isArray(_mB.attachments) && _mB.attachments.some((a) => a && a.inlineData)) { _mB.attachments = cleanAtts(_mB.attachments); _changedB = true; }
            const _hasImg = _mB.imageUrl || (Array.isArray(_mB.attachments) && _mB.attachments.some((a) => a?.type === 'image' && a?.url));
            if (_hasImg || _mB.sender !== 'customer' || !_mB.externalMessageId || !String(_mB.text || '').includes('[ছবি]')) continue;
            if (_triedB >= 3) break;
            const _attTs = Date.parse(_mB.photoBackfillAttemptAt || '');
            if (Number.isFinite(_attTs) && Date.now() - _attTs < 5 * 60 * 1000) continue;
            _triedB++; _mB.photoBackfillAttemptAt = new Date().toISOString(); _changedB = true;
            try {
              const _gr = await fetchImpl(`${GRAPH}/${encodeURIComponent(_mB.externalMessageId)}?fields=attachments&access_token=${encodeURIComponent(cfg.pageAccessToken)}`);
              const _gd = _gr.ok ? await _gr.json().catch(() => null) : null;
              const _qUrl = _gd?.attachments?.data?.[0]?.image_data?.url || _gd?.attachments?.data?.[0]?.payload?.url || '';
              if (!_qUrl) continue;
              const _r = await fetchImpl(_qUrl); if (!_r.ok) continue;
              const _buf = new Uint8Array(await _r.arrayBuffer());
              if (!_buf.length || _buf.length > 8 * 1024 * 1024) continue;
              let _bin = ''; for (let i = 0; i < _buf.length; i += 32768) _bin += String.fromCharCode(..._buf.subarray(i, i + 32768));
              const _mime = String(_r.headers.get('content-type') || 'image/jpeg').split(';')[0];
              const _midKey = String(_mB.externalMessageId).replace(/[^A-Za-z0-9]/g, '').slice(-40);
              const _w = await writeTestChatMedia(env, `msg_${_midKey}_image`, _mime, btoa(_bin), fetchImpl);
              const _finalUrl = _w.ok ? `${url.origin}/api/chat-media/${_w.id}` : _qUrl;
              _mB.attachments = [{ type: 'image', url: _finalUrl, originalUrl: _qUrl, ...(_w.ok ? { persisted: true } : {}) }];
              _mB.imageUrl = _finalUrl;
            } catch {}
          }
          if (_triedB >= 3) break;
        }
        if (_changedB) await saveConversationsStore(env, targetEnv, _stB, fetchImpl);
      } catch {}
      // v58: undelivered sweep in BACKGROUND with isolate throttle.
      // Live 13:05 photo+text: bot reply appended in admin but handler
      // died in send/tagging -> deliveryStatus undefined. Old sweep
      // only took deliveryStatus 'failed' and unanswered sweep only
      // last=customer, so the reply NEVER reached Messenger (15min+).
      // Now also: bot is last message, no deliveryStatus/messageId,
      // 90s-2h old, recent era only (never resend pre-v53 delivered).
      const _runUndeliveredSweep = async () => { try {
        if (Date.now() - _lastUndeliveredSweepAt < 20000) return;
        _lastUndeliveredSweepAt = Date.now();
        const _stU = await loadConversationsStore(env, targetEnv, fetchImpl);
        // v62: any successful bot/staff send AFTER a restriction failure
        // proves the Page restriction has lifted — clear its cooldown
        // instead of waiting out the full window.
        let _lastSuccessAtU = 0;
        for (const _cOkU of _stU.items || []) for (const _mOkU of _cOkU.messages || []) {
          if ((_mOkU.sender === 'bot' || _mOkU.sender === 'staff') && (_mOkU.deliveryStatus === 'sent' || _mOkU.messengerDelivered)) {
            const _tsOkU = Date.parse(_mOkU.messengerRetryAt || _mOkU.timestamp || '');
            if (Number.isFinite(_tsOkU) && _tsOkU > _lastSuccessAtU) _lastSuccessAtU = _tsOkU;
          }
        }
        let _triedU = 0;
        for (const _convU of _stU.items || []) {
          if (_triedU >= 2) break;
          if (_convU.channel !== 'messenger' || !_convU.messengerPsid) continue;
          const _msgsU = _convU.messages || [];
          for (let _iU = 0; _iU < _msgsU.length; _iU++) {
            const _mU = _msgsU[_iU];
            if (_triedU >= 2) break;
            // v61: staff replies too — a failed/pending staff reply used
            // to sit in admin "Sent" forever, never retried to Messenger.
            if ((_mU.sender !== 'bot' && _mU.sender !== 'staff') || _mU.messengerDelivered || _mU.messengerMessageId) continue;
            const _ageU = Date.now() - (Date.parse(_mU.timestamp || '') || 0);
            const _pendingU = (!_mU.deliveryStatus || _mU.deliveryStatus === 'pending') && _iU === _msgsU.length - 1
              && _ageU >= 90000 && _ageU <= 2 * 3600 * 1000
              && String(_mU.timestamp || '') >= '2027-01-01T12:30:00.000Z';
            if (_mU.deliveryStatus !== 'failed' && !_pendingU) continue;
            if (_msgsU.slice(_iU + 1).some((x) => (x.sender === 'bot' || x.sender === 'staff') && x.deliveryStatus !== 'failed')) continue;
            if (!Number.isFinite(_ageU) || _ageU > 24 * 3600 * 1000) continue;
            if (Number(_mU.messengerSendAttempts || 0) >= 18) continue;
            const _retryTs = Date.parse(_mU.messengerRetryAt || '');
            // v62 exponential restriction cooldown 15/30/60min by how
            // many restricted retries already failed; cleared early when
            // a later send succeeded (restriction lifted).
            const _restrictionTierU = Math.min(Number(_mU.messengerRestrictionRetries || 0), 2);
            const _cooldownU = Number(_mU.messengerErrorSubcode) === 1893063
              ? (_lastSuccessAtU > (_retryTs || 0) ? 0 : [15, 30, 60][_restrictionTierU] * 60 * 1000)
              : 90 * 1000;
            if (Number.isFinite(_retryTs) && Date.now() - _retryTs < _cooldownU) continue;
            _triedU++;
            // Claim BEFORE send (save retryAt first) so concurrent polls
            // in other isolates do not double-send.
            _mU.messengerRetryAt = new Date().toISOString();
            _mU.deliveryStatus = 'failed';
            await saveConversationsStore(env, targetEnv, _stU, fetchImpl).catch(() => {});
            // v58: generic fallback + customer photo tail = vision had
            // failed in webhook. Retry vision from persisted bytes and
            // regenerate a correct reply; never send the generic text.
            let _textU = String(_mU.text || '');
            let _regenU = '';
            // v61: generic-regen is bot-only; staff text is sent verbatim.
            const _genericU = _mU.sender === 'bot' && /Dhonnobad! Apnar question peyechi|আপনার মেসেজটা পেয়েছি|chobita peyechi|ছবিটা পেয়েছি/.test(_textU);
            let _tailU = [];
            for (let i = _iU - 1; i >= 0; i--) { if (_msgsU[i].sender === 'bot' || _msgsU[i].sender === 'staff') break; _tailU.unshift(_msgsU[i]); }
            const _photoU = _tailU.find((m) => m.sender === 'customer' && (m.imageUrl || (Array.isArray(m.attachments) && m.attachments.some((a) => a?.type === 'image'))));
            if (_genericU && _photoU && typeof recognizePhoto === 'function' && typeof generateAiReply === 'function') {
              try {
                if (!_photoU.photoDescription) {
                  const _attU = (Array.isArray(_photoU.attachments) ? _photoU.attachments : []).find((a) => a?.type === 'image');
                  const _urlU = String(_attU?.url || _photoU.imageUrl || '');
                  let _inlineU = null;
                  const _idU = _urlU.includes('/api/chat-media/') ? decodeURIComponent(_urlU.split('/api/chat-media/')[1].split(/[?#]/)[0]) : '';
                  if (_idU) { const _mediaU = await readTestChatMedia(env, _idU, fetchImpl).catch(() => null); if (_mediaU?.base64) _inlineU = { data: _mediaU.base64, mime: _mediaU.mime || 'image/jpeg' }; }
                  const _vrU = await withTimeout(recognizePhoto(_attU?.originalUrl || _urlU, _inlineU), 9000, 'undelivered_vision');
                  if (_vrU?.description) { _photoU.photoDescription = String(_vrU.description).slice(0, 800); delete _photoU.photoError; }
                  else if (_vrU?.error) _photoU.photoError = String(_vrU.error).slice(0, 220);
                  await saveConversationsStore(env, targetEnv, _stU, fetchImpl).catch(() => {});
                }
                if (_photoU.photoDescription) {
                  const _custTextU = _tailU.filter((m) => m.sender === 'customer' && String(m.text || '').trim() && m.text !== '[ছবি]').map((m) => m.text).join('\n') || '(শুধু ছবি)';
                  const _aiU = await withTimeout(generateAiReply({
                    conversationId: _convU.id,
                    message: `[ক্রেতা ছবি পাঠিয়েছেন] ছবির বর্ণনা: ${_photoU.photoDescription}. এই ছবির variant (রঙ) মিলিয়ে catalog থেকে খুঁজে ক্রেতার লেখা অনুযায়ী উত্তর দাও; দাম শুধু ক্রেতা দাম চাইলে। কোন product জিজ্ঞেস করবে না। ক্রেতার লেখা: ${_custTextU}`,
                    customerName: _convU.customerName || 'Messenger ক্রেতা',
                    customerExternalMessageId: _photoU.externalMessageId || undefined,
                    timestamp: _photoU.timestamp, channel: 'messenger', isTest: targetEnv === 'test',
                  }), 18000, 'undelivered_ai').catch(() => null);
                  if (_aiU?.ok && _aiU.reply && !/Dhonnobad! Apnar question peyechi/.test(String(_aiU.reply))) _regenU = String(_aiU.reply).trim();
                }
              } catch {}
              if (!_regenU) {
                const _romanU = _tailU.some((m) => /[A-Za-z]/.test(String(m.text || '')) && !/[\u0980-\u09FF]/.test(String(m.text || '')));
                _textU = _romanU ? 'Ji, chobita peyechi. Ektu miliye dekhe janacchi.' : 'জি, ছবিটা পেয়েছি। একটু মিলিয়ে দেখে জানাচ্ছি।';
                _mU.text = _textU;
              }
            }
            const _sendTextU = _regenU || _textU;
            // v68: card messages (order form/offer/product) must retry as
            // a real template card — plain-texting msg.text sent the
            // customer "অর্ডার ফর্ম: ..." with no button and marked Sent.
            let _sentU = null;
            if (!_regenU && _mU.messageType === 'order_form' && _mU.orderFormCard?.formUrl) {
              _sentU = await sendMessengerGenericCard(env, kvPrefix, _convU.messengerPsid, {
                title: String(_mU.orderFormCard.productName || 'পণ্য').slice(0, 80),
                subtitle: 'অর্ডার করতে ফর্মটি পূরণ করুন',
                ...(_mU.orderFormCard.image ? { image_url: String(_mU.orderFormCard.image) } : {}),
                buttons: [{ type: 'web_url', url: (() => { try { const _u = new URL(String(_mU.orderFormCard.formUrl)); const _p = new URLSearchParams(_u.search); if (_mU.orderFormCard.productId) _p.set('product', String(_mU.orderFormCard.productId)); _p.set('view', 'order-form'); _p.set('channel', 'messenger'); _p.set('src', 'staff_order_form'); return `${_u.origin}/order-form?${_p.toString()}`; } catch {} return String(_mU.orderFormCard.formUrl); })(), title: 'অর্ডার ফর্ম খুলুন', webview_height_ratio: 'full' }],
              }, fetchImpl, { dedupeKey: _mU.id }).catch(() => null);
            } else if (!_regenU && _mU.messageType === 'offer_card' && _mU.offerCard) {
              const _ocU = _mU.offerCard;
              _sentU = await sendMessengerGenericCard(env, kvPrefix, _convU.messengerPsid, {
                title: String(_ocU.title || 'বিশেষ অফার').slice(0, 80),
                subtitle: [_ocU.discountLabel, _ocU.couponCode ? `কুপন: ${_ocU.couponCode}` : ''].filter(Boolean).join(' • ').slice(0, 80),
                ...(_ocU.bannerImage ? { image_url: String(_ocU.bannerImage) } : {}),
                buttons: [{ type: 'web_url', url: /^https:\/\//i.test(String(_ocU.ctaUrl || '')) ? String(_ocU.ctaUrl) : 'https://gen-lang-client-0077501500.web.app/shop', title: String(_ocU.ctaLabel || 'অফার দেখুন').slice(0, 20) }],
              }, fetchImpl, { dedupeKey: _mU.id }).catch(() => null);
            } else if (!_regenU && _mU.messageType === 'product_card' && Array.isArray(_mU.productCards) && _mU.productCards.length) {
              _sentU = await sendMessengerProductCards(env, kvPrefix, _convU.messengerPsid, _mU.productCards, fetchImpl, { dedupeKey: _mU.id }).catch(() => null);
            } else {
              _sentU = await sendMessengerText(env, kvPrefix, _convU.messengerPsid, _sendTextU, fetchImpl).catch(() => null);
            }
            try {
              const _stU2 = await loadConversationsStore(env, targetEnv, fetchImpl);
              const _cU2 = _stU2.items.find((x) => x.id === _convU.id);
              if (_cU2) {
                const _oldU = (_cU2.messages || []).find((x) => x.id === _mU.id);
                if (_regenU) {
                  // generateAiReply appended the correct reply; old
                  // generic stays as audit, marked superseded, unsent.
                  if (_oldU) { _oldU.deliveryStatus = 'superseded'; _oldU.messengerRetryAt = new Date().toISOString(); }
                  const _newU = [...(_cU2.messages || [])].reverse().find((x) => x.sender === 'bot' && x.text === _regenU.normalize('NFC'));
                  if (_newU) {
                    _newU.channel = 'messenger';
                    _newU.messengerDelivered = Boolean(_sentU?.ok);
                    _newU.deliveryStatus = _sentU?.ok ? 'sent' : 'failed';
                    _newU.messengerSendAttempts = Number(_sentU?.attempts || 0);
                    if (_sentU?.messageId) _newU.messengerMessageId = _sentU.messageId;
                    if (_sentU && !_sentU.ok) { _newU.messengerError = String(_sentU.error || '').slice(0, 200); _newU.messengerErrorCode = _sentU.errorCode || 0; _newU.messengerErrorSubcode = _sentU.errorSubcode || 0; if (Number(_sentU.errorSubcode) === 1893063) _newU.messengerRestrictionRetries = Number(_mU.messengerRestrictionRetries || 0) + 1; _newU.messengerRetryAt = new Date().toISOString(); }
                  }
                } else if (_oldU) {
                  _oldU.channel = 'messenger';
                  _oldU.text = _sendTextU;
                  _oldU.messengerSendAttempts = Number(_oldU.messengerSendAttempts || 0) + Number(_sentU?.attempts || 1);
                  _oldU.messengerRetryAt = new Date().toISOString();
                  if (_sentU?.ok) {
                    _oldU.messengerDelivered = true; _oldU.deliveryStatus = 'sent';
                    if (_sentU.messageId) _oldU.messengerMessageId = _sentU.messageId;
                    delete _oldU.messengerError;
                  } else {
                    _oldU.deliveryStatus = 'failed';
                    if (_sentU?.error) { _oldU.messengerError = String(_sentU.error).slice(0, 200); _oldU.messengerErrorCode = _sentU.errorCode || 0; _oldU.messengerErrorSubcode = _sentU.errorSubcode || 0; if (Number(_sentU.errorSubcode) === 1893063) _oldU.messengerRestrictionRetries = Number(_oldU.messengerRestrictionRetries || 0) + 1; }
                  }
                }
                await saveConversationsStore(env, targetEnv, _stU2, fetchImpl);
              }
            } catch {}
          }
        }
      } catch {} };
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(_runUndeliveredSweep().catch(() => {}));
      else await _runUndeliveredSweep().catch(() => {});
      let store = await loadConversationsStore(env, targetEnv, fetchImpl);
      // v54 unanswered sweep: webhook handler died/timed out before AI
      // (photo+text: pre-AI store loads took 48s, Meta cancelled, claim
      // blocked retries, customer got silence). If the last Messenger
      // message is the customer's, 75s-30min old, with no bot/staff reply
      // after it, generate+send ONE reply here (admin poll trigger).
      // Bounded (1 conv/run, 20s throttle, max 2 attempts/conv, 3min apart).
      // v56: sweep runs in background — inline in profile_pics GET, the
      // frontend poll abort cancelled AI generation mid-flight, yet the
      // attempt was already burned (conversation-level, never reset), so
      // after 2 aborts the sweep was dead forever for that conversation.
      const _runUnansweredSweep = async () => { try {
        if (typeof generateAiReply === 'function' && Date.now() - _lastUnansweredSweepAt > 20000) {
          _lastUnansweredSweepAt = Date.now();
          for (const _convS of store.items || []) {
            if (_convS.channel !== 'messenger' || !_convS.messengerPsid) continue;
            if (_convS.aiEnabled === false || _convS.customerBlocked) continue;
            const _msgsS = _convS.messages || [];
            const _lastS = _msgsS[_msgsS.length - 1];
            if (!_lastS || _lastS.sender !== 'customer') continue;
            const _ageS = Date.now() - (Date.parse(_lastS.timestamp || '') || 0);
            if (!Number.isFinite(_ageS) || _ageS < 75000 || _ageS > 30 * 60 * 1000) continue;
            const _sweepKeyS = String(_lastS.externalMessageId || _lastS.id || _lastS.timestamp || '');
            if (_convS.unansweredSweepFor !== _sweepKeyS) { _convS.unansweredSweepFor = _sweepKeyS; _convS.unansweredSweepAttempts = 0; }
            if (Number(_convS.unansweredSweepAttempts || 0) >= 2) continue;
            const _sweepTs = Date.parse(_convS.unansweredSweepAt || '');
            if (Number.isFinite(_sweepTs) && Date.now() - _sweepTs < 3 * 60 * 1000) continue;
            if (_convS.humanTakeover || _convS.humanRequested || _convS.outcome === 'agent_handoff') {
              const _lastStaffS = [..._msgsS].reverse().find((x) => x.sender === 'staff');
              const _refS = Date.parse(_lastStaffS?.timestamp || _convS.takenOverAt || _convS.humanTakeoverAt || '');
              if (Number.isFinite(_refS) && Date.now() - _refS <= 6 * 60 * 1000) continue;
            }
            _convS.unansweredSweepAt = new Date().toISOString(); // lock/throttle only; attempt counted on completion (v56)
            await saveConversationsStore(env, targetEnv, store, fetchImpl);
            let _tailStartS = 0;
            for (let i = _msgsS.length - 1; i >= 0; i--) { if (_msgsS[i].sender === 'bot' || _msgsS[i].sender === 'staff') { _tailStartS = i + 1; break; } }
            // v57 AI photo fail: the webhook handler died before vision,
            // so the photo had no description and sweep AI got only
            // "[ছবি চেনা যায়নি]" -> empty/fail -> generic holding reply.
            // Recognize here from persisted chatMedia bytes (Firestore
            // direct, no Worker self-fetch), store description/error.
            if (typeof recognizePhoto === 'function') {
              for (const _mP of _msgsS.slice(_tailStartS)) {
                if (_mP.sender !== 'customer' || _mP.photoDescription) continue;
                const _attP = (Array.isArray(_mP.attachments) ? _mP.attachments : []).find((a) => a?.type === 'image');
                const _urlP = String(_attP?.url || _mP.imageUrl || '');
                if (!_urlP && !_attP?.originalUrl) continue;
                try {
                  let _inlineP = null;
                  const _idP = _urlP.includes('/api/chat-media/') ? decodeURIComponent(_urlP.split('/api/chat-media/')[1].split(/[?#]/)[0]) : '';
                  if (_idP) { const _mediaP = await readTestChatMedia(env, _idP, fetchImpl).catch(() => null); if (_mediaP?.base64) _inlineP = { data: _mediaP.base64, mime: _mediaP.mime || 'image/jpeg' }; }
                  const _vrP = await withTimeout(recognizePhoto(_attP?.originalUrl || _urlP, _inlineP), 9000, 'sweep_vision');
                  if (_vrP?.description) { _mP.photoDescription = String(_vrP.description).slice(0, 800); delete _mP.photoError; }
                  else if (_vrP?.error) _mP.photoError = String(_vrP.error).slice(0, 220);
                } catch (e) { _mP.photoError = String(e?.message || e).slice(0, 200); }
              }
              await saveConversationsStore(env, targetEnv, store, fetchImpl).catch(() => {});
            }
            const _partsS = _msgsS.slice(_tailStartS).filter((m) => m.sender === 'customer').map((m) => {
              const t = String(m.text || '').replace(/^\[ভয়েস বার্তা\]\n/, '').trim();
              if (m.photoDescription) return `[ক্রেতা ছবি পাঠিয়েছেন] ছবির বর্ণনা: ${m.photoDescription}. এই ছবির variant (রঙ) মিলিয়ে catalog থেকে খুঁজে ক্রেতার লেখা অনুযায়ী উত্তর দাও; দাম শুধু ক্রেতা দাম চাইলে। কোন product জিজ্ঞেস করবে না। ক্রেতার লেখা: ${t || '(শুধু ছবি)'}`;
              if (t === '[ছবি]') return '[ক্রেতা ছবি পাঠিয়েছেন কিন্তু ছবি চেনা যায়নি। কোন product জিজ্ঞেস করবে না। ছোট করে বলো ছবিটা পেয়েছি, মিলিয়ে দেখে team জানাবে।]';
              return t;
            }).filter(Boolean);
            let _aiS = null;
            try {
              _aiS = await withTimeout(generateAiReply({
                conversationId: _convS.id, message: _partsS.join('\n') || '[ছবি]',
                customerName: _convS.customerName || 'Messenger ক্রেতা',
                customerExternalMessageId: _lastS.externalMessageId || undefined,
                timestamp: _lastS.timestamp, channel: 'messenger', isTest: targetEnv === 'test',
              }), 22000, 'sweep_ai'); // v56 budget
            } catch (e) { _aiS = { ok: false, error: String(e?.message || e).slice(0, 200) }; }
            let _replyS = _aiS?.ok && _aiS.reply ? String(_aiS.reply).trim() : '';
            if (!_replyS) {
              _replyS = 'জি, আপনার মেসেজটা পেয়েছি। একটু মিলিয়ে দেখে জানাচ্ছি।';
              await appendChatExchange(env, targetEnv, {
                conversationId: _convS.id, customerName: _convS.customerName || 'Messenger ক্রেতা',
                customerText: '', botReplyText: _replyS, forceBotMessage: true, sourceBot: _convS.sourceBot || undefined, channel: 'messenger', channelLabel: 'Messenger',
                isTest: targetEnv === 'test',
              }, request, fetchImpl).catch(() => {});
            }
            const _sentS = await sendMessengerText(env, kvPrefix, _convS.messengerPsid, _replyS, fetchImpl).catch(() => null);
            try {
              const _stS2 = await loadConversationsStore(env, targetEnv, fetchImpl);
              const _cS2 = _stS2.items.find((x) => x.id === _convS.id);
              const _botS = [...(_cS2?.messages || [])].reverse().find((x) => x.sender === 'bot' && x.text === _replyS.normalize('NFC'));
              if (_cS2) { const _sameS = _cS2.unansweredSweepFor === _sweepKeyS; _cS2.unansweredSweepFor = _sweepKeyS; _cS2.unansweredSweepAttempts = (_sameS ? Number(_cS2.unansweredSweepAttempts || 0) : 0) + 1; _cS2.unansweredSweepAiError = _aiS?.ok ? '' : String(_aiS?.error || 'ai_empty_reply').slice(0, 200); }
              if (_cS2 && _botS) {
                _botS.channel = 'messenger';
                _botS.messengerDelivered = Boolean(_sentS?.ok);
                _botS.deliveryStatus = _sentS?.ok ? 'sent' : 'failed';
                _botS.messengerSendAttempts = Number(_sentS?.attempts || 0);
                if (_sentS?.messageId) _botS.messengerMessageId = _sentS.messageId;
                if (_sentS && !_sentS.ok) { _botS.messengerError = String(_sentS.error || '').slice(0, 200); _botS.messengerErrorCode = _sentS.errorCode || 0; _botS.messengerErrorSubcode = _sentS.errorSubcode || 0; }
                await saveConversationsStore(env, targetEnv, _stS2, fetchImpl);
              } else if (_cS2) await saveConversationsStore(env, targetEnv, _stS2, fetchImpl);
              // v56 background: do not reassign outer store after response
            } catch {}
            break;
          }
        }
      } catch {} };
      if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(_runUnansweredSweep().catch(() => {}));
      else await _runUnansweredSweep().catch(() => {});
      const pics = {};
      // v23: same cached-fallback root cause hid the source post (group
      // "পোস্ট জানা নেই", placeholder post card). Serve post context keyed
      // exactly like pics so the frontend merges it into cached rows.
      const posts = {};
      for (const conv of store.items || []) {
        const pic = String(conv.customerProfilePic || conv.profilePictureUrl || conv.customerAvatarUrl || conv.avatarUrl || '').trim();
        const cid = String(conv.commentId || String(conv.id || '').replace(/^comment-/, '') || '');
        const suffix = cid.includes('_') ? cid.slice(cid.indexOf('_') + 1) : '';
        const keys = [conv.id, conv.commentId, conv.commenterId, conv.messengerPsid, suffix, suffix ? `comment-${suffix}` : '']
          .map((k) => String(k || '').trim()).filter(Boolean);
        if (pic) for (const k of keys) pics[k] = pic;
        const isComment = conv.channel === 'comment' || String(conv.id || '').startsWith('comment-');
        if (isComment) {
          const postTitle = String(conv.postTitle || conv.postMessage || '').trim();
          const entry = {
            ...(conv.postId ? { postId: String(conv.postId) } : suffix && cid.includes('_') ? { postId: cid.slice(0, cid.indexOf('_')) } : {}),
            ...(postTitle ? { postTitle, postMessage: postTitle } : {}),
            ...(conv.postImageUrl ? { postImageUrl: String(conv.postImageUrl) } : {}),
            ...(conv.postUrl ? { postUrl: String(conv.postUrl) } : {}),
            ...(conv.commentUrl ? { commentUrl: String(conv.commentUrl) } : {}),
          };
          for (const k of ['postLikeCount', 'postCommentCount', 'postShareCount', 'commentLikeCount', 'commentReplyCount']) {
            if (conv[k] !== undefined && conv[k] !== null) entry[k] = conv[k];
          }
          if (conv.commentReactions) entry.commentReactions = conv.commentReactions;
          if (conv.commentReactionCounts) entry.commentReactionCounts = conv.commentReactionCounts;
          if (conv.commentReactionTotal !== undefined && conv.commentReactionTotal !== null) entry.commentReactionTotal = conv.commentReactionTotal;
          if (Array.isArray(conv.commentLikers)) entry.commentLikers = conv.commentLikers;
          if (typeof conv.commentLikedByPage === 'boolean') entry.commentLikedByPage = conv.commentLikedByPage;
          if (Object.keys(entry).length) for (const k of keys) posts[k] = entry;
        }
      }
      // v47: frontend freshness fallback expects recentThreads; without it
      // adminAuthFailed + no threads field kept the delayed warning looping
      // and today's Messenger messages never merged into admin inbox.
      const recentThreads = [...(store.items || [])]
        .sort((a, b) => String(b.updatedAt || b.lastMessageAt || '').localeCompare(String(a.updatedAt || a.lastMessageAt || '')))
        .slice(0, 30)
        .map((conv) => {
          // v62: expose when AI auto-resumes after staff takeover
          // (last staff reply + 6min) so admin banner can count down
          // instead of AI looking silently dead. Toggle off = immediate.
          let aiResumeAt = null;
          if (conv.humanTakeover || conv.humanRequested) {
            const _lastStaff = [...(conv.messages || [])].reverse().find((x) => x.sender === 'staff');
            const _ref = Date.parse(_lastStaff?.timestamp || conv.takenOverAt || conv.humanTakeoverAt || '');
            if (Number.isFinite(_ref)) aiResumeAt = new Date(_ref + 6 * 60 * 1000).toISOString();
          }
          return { ...conv, aiResumeAt, messages: Array.isArray(conv.messages) ? conv.messages.slice(-60) : [] };
        });
      return jsonResponse({ ok: true, version: COMMENT_RETRY_VERSION, env: targetEnv, pics, posts, recentThreads }, 200, request);
    }
    if (url.searchParams.get('diagnostics') === '1' && targetEnv !== 'production') {
      // v18 decoupled trigger (see runInlinePicBackfill): run pic stages
      // inline first so this response itself shows attempted/updated/errors.
      try { await runInlinePicBackfill({ env, kvPrefix, targetEnv, fetchImpl, pathname: 'diagnostics', auth: { ok: false, reason: 'diagnostics_trigger' }, source: 'diagnostics' }); } catch {}
      const dbgMeta = await loadMessengerDebug(env, kvPrefix, cfg);
      const poll = dbgMeta.lastCommentPoll || null;
      return jsonResponse({ ok: true, version: COMMENT_RETRY_VERSION, env: targetEnv, configured: Boolean(cfg?.pageAccessToken), lastVoiceBackfill: dbgMeta.lastVoiceBackfill || null, lastProfilePicBackfill: dbgMeta.lastProfilePicBackfill || null, lastCommentPicBackfill: dbgMeta.lastCommentPicBackfill || null, lastCommentPostBackfill: dbgMeta.lastCommentPostBackfill || null, lastCommentReactionsBackfill: dbgMeta.lastCommentReactionsBackfill || null, lastInboxTrigger: dbgMeta.lastInboxTrigger || null, lastAdminAuthFailure: dbgMeta.lastAdminAuthFailure || null, debugWriteError: dbgMeta.debugWriteError || '', debugUpdatedAt: dbgMeta.updatedAt || null, lastCommentPoll: poll ? { version: poll.version || '', at: poll.at, ok: poll.ok, error: poll.error || '', retryError: poll.retryError || '', posts: poll.posts, totalComments: poll.totalComments, ingested: poll.ingested, aiReplied: poll.aiReplied, retried: poll.retried || 0, regenerated: poll.regenerated || 0, undelivered: poll.undelivered || 0, countsRefreshed: poll.countsRefreshed || 0, countsError: poll.countsError || '', commentPicUpdated: poll.commentPicUpdated || 0, commentPicError: poll.commentPicError || '', permissions: poll.permissions || [], attempts: (poll.attempts || []).map(a => ({ posts: a.posts, comments: a.comments, error: a.error || '' })), retryResults: (poll.retryResults || []).map(r => ({ commentSuffix: String(r.commentId || '').slice(-6), ok: r.ok, stage: r.stage, error: r.error || '' })) } : null }, 200, request);
    }
    const expected = cfg?.verifyToken || String(env?.MESSENGER_VERIFY_TOKEN || '');
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge') || '';
    if (mode === 'subscribe' && expected && token === expected) {
      return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    return new Response('verification_failed', { status: 403 });
  }

  if (pathname === '/api/messenger/webhook' && request.method === 'POST') {
    const cfg = await loadMessengerConfig(env, kvPrefix);
    if (!cfg?.pageAccessToken) return jsonResponse({ ok: false, error: 'messenger_not_configured' }, 503, request);
    const parsed = await safeReadJson(request);
    const body = parsed.ok ? parsed.data || {} : {};
    if (body.object !== 'page') return jsonResponse({ ok: true, ignored: true }, 200, request);
    // v54: answer Meta IMMEDIATELY, process in background. Inline
    // processing (persist + many full-store loads + vision + debounce +
    // AI) exceeded Meta's webhook timeout on photo+text; Meta cancelled
    // the request mid-flight, the reply claim blocked retries, and the
    // customer got silence. TEST only; production path unchanged.
    const processWebhook = async () => {
    let stored = 0;
    let aiReplied = 0;
    const debug = { at: new Date().toISOString(), object: body.object||'', entries: (Array.isArray(body.entry)?body.entry:[]).map(e=>({id:String(e.id||''), messaging:Array.isArray(e.messaging)?e.messaging.length:0, changes:(Array.isArray(e.changes)?e.changes:[]).map(c=>c.field+':'+(c.value?.item||'')+':'+(c.value?.verb||''))})), skipped: [] };
    for (const entry of Array.isArray(body.entry) ? body.entry : []) {
      for (const ev of Array.isArray(entry.messaging) ? entry.messaging : []) {
        const psid = String(ev.sender?.id || '');
        const mid = String(ev.message?.mid || '');
        const replyToMid = String(ev.message?.reply_to?.mid || ''); // v48 quote-reply on a photo/card
        const atts = (Array.isArray(ev.message?.attachments) ? ev.message.attachments : [])
          .map(a => ({ type: String(a?.type || 'file'), url: String(a?.payload?.url || '') })).filter(a => a.url);
        // v55: register as batch part IMMEDIATELY (before slow persist /
        // vision) so a caption-text sibling waits for this photo instead
        // of replying alone first. TEST only.
        if (targetEnv !== 'production' && psid && mid && !ev.message?.is_echo) {
          registerBatchArrival(`messenger-${psid}`, mid, Number(ev.timestamp || 0) || Date.now(), atts.some((a) => a.type === 'image'));
        }
        // v36: persist attachment bytes (FB CDN urls expire -> voice won't
        // play later, photo alt-text only). Rewrite to Worker serve URL.
        if (targetEnv !== 'production') for (const a of atts) {
          if (!['image','audio'].includes(a.type)) continue;
          try { const r = await fetchImpl(a.url); if (!r.ok) continue;
            const buf = new Uint8Array(await r.arrayBuffer());
            if (!buf.length || buf.length > 8*1024*1024) continue;
            let bin=''; for (let i=0;i<buf.length;i+=32768) bin += String.fromCharCode(...buf.subarray(i,i+32768));
            const mime = String(r.headers.get('content-type') || (a.type==='audio'?'audio/mp4':'image/jpeg')).split(';')[0];
            const midKey = String(mid || (psid + ev.timestamp)).replace(/[^A-Za-z0-9]/g,'').slice(-40);
            if (a.type === 'image') { a.inlineData = btoa(bin); a.inlineMime = mime; } // v51 bytes for vision, no self-fetch
            const w = await writeTestChatMedia(env, `msg_${midKey}_${a.type}`, mime, btoa(bin), fetchImpl);
            if (w.ok) { a.originalUrl = a.url; a.url = `${url.origin}/api/chat-media/${w.id}`; a.persisted = true; }
          } catch {}
        }
        const attLabel = atts.some(a=>a.type==='audio') ? '[ভয়েস বার্তা]' : atts.some(a=>a.type==='image') ? '[ছবি]' : atts.length ? '[ফাইল]' : '';
        const text = String(ev.message?.text || '').trim() || attLabel;
        // Echo = Page's own (staff/AI) message coming back — never reply to it.
        if (!psid || !text || ev.message?.is_echo) continue;
        if (pageIds(cfg).includes(psid) || !isOurPage(cfg, entry.id)) continue;
        const dedupeKey = `${kvPrefix}messenger_mid:${mid || psid + ':' + (ev.timestamp || '')}`;
        // v31 claim BEFORE AI/send: memory (same isolate) + KV claim +
        // store check. KV is eventually consistent, so one layer alone
        // let Meta retries double-reply (text+carousel twice).
        if (_seenMidsMemory.has(dedupeKey)) continue;
        _seenMidsMemory.add(dedupeKey);
        if (_seenMidsMemory.size > 500) _seenMidsMemory.clear();
        if (env.INTEGRATIONS_KV) {
          const seen = await env.INTEGRATIONS_KV.get(dedupeKey).catch(() => null);
          if (seen) continue;
          await env.INTEGRATIONS_KV.put(dedupeKey, String(Date.now()), { expirationTtl: 604800 }).catch(() => {});
        }
        // v33 durable no-reprocess: KV claim alone let minutes-later
        // retries through (eventual consistency / different isolate),
        // regenerating fallback text+cards twice after a real reply.
        // The conversations store (Firestore-mirrored, strongly
        // consistent on TEST) is the durable record: if this mid, OR
        // the same customer text within 2min (v41: genuine repeat ask
        // later must reply again; Meta retry = same mid, blocked above), already has a bot/staff
        // reply after it, NEVER reprocess — regardless of elapsed time.
        const _normTxt = (t) => String(t || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
        const _contentKey = `${kvPrefix}messenger_answered_v41:${psid}:${_normTxt(text).slice(0, 120)}`;
        // v41: no in-memory content block (was forever per isolate).
        try {
          const _st = await loadConversationsStore(env, targetEnv, fetchImpl);
          const _c = _st.items.find((x) => x.id === `messenger-${psid}`);
          const _msgs = _c?.messages || [];
          const _answeredAfter = (i) => i >= 0 && _msgs.slice(i + 1).some((m) => m.sender === 'bot' || m.sender === 'staff');
          const _idx = mid ? _msgs.findIndex((m) => m.externalMessageId === mid || m.id === mid) : -1;
          if (_answeredAfter(_idx)) continue;
          const _evMs = Number(ev.timestamp || 0) || Date.now();
          const _sameIdx = _msgs.findIndex((m) => m.sender === 'customer' && _normTxt(m.text) === _normTxt(text)
            && Math.abs(_evMs - (Date.parse(m.timestamp || '') || _evMs)) <= 120 * 1000);
          if (_answeredAfter(_sameIdx)) continue;
        } catch {}
        if (env.INTEGRATIONS_KV) {
          const _answered = await env.INTEGRATIONS_KV.get(_contentKey).catch(() => null);
          if (_answered) continue;
        }
        const convId = `messenger-${psid}`;
        let customerName = 'Messenger ক্রেতা';
        let customerProfilePic = '';
        let existingConv = null;
        try {
          existingConv = (await loadConversationsStore(env, targetEnv, fetchImpl)).items.find((x) => x.id === convId) || null;
          if (existingConv?.customerName && existingConv.customerName !== 'Messenger ক্রেতা') customerName = existingConv.customerName;
          customerProfilePic = String(existingConv?.customerProfilePic || '');
        } catch {}
        // v46 one reply only: store the customer part first, then claim
        // this mid in-flight BEFORE profile/debounce/AI. A Meta retry of
        // the same mid while AI is still generating is skipped whole —
        // no second/third different reply. TEST only.
        if (targetEnv !== 'production') {
          await appendChatExchange(env, targetEnv, {
            conversationId: convId, customerName, customerText: text,
            customerExternalMessageId: mid || undefined,
            timestamp: ev.timestamp ? new Date(Number(ev.timestamp)).toISOString() : undefined,
            channel: 'messenger', channelLabel: 'Messenger', isTest: targetEnv === 'test',
          }, request, fetchImpl).catch(() => {});
          // v52: attach CLEAN attachments immediately so admin sees the
          // photo even if AI/debounce later fails.
          if (atts.length) { try { const _stA = await loadConversationsStore(env, targetEnv, fetchImpl); const _cA = _stA.items.find((x) => x.id === convId); const _mA = [...(_cA?.messages || [])].reverse().find((x) => x.sender === 'customer' && (x.externalMessageId === mid || x.id === mid)); if (_mA) { _mA.attachments = cleanAtts(atts); const _imgA = atts.find((a) => a.type === 'image'); if (_imgA) _mA.imageUrl = _imgA.url; const _audA = atts.find((a) => a.type === 'audio'); if (_audA) _mA.audioUrl = _audA.url; await saveConversationsStore(env, targetEnv, _stA, fetchImpl); } } catch {} }
          const _claimed = await claimReplyOnce({ env, targetEnv, fetchImpl, convId, claimKey: mid || `${psid}:${ev.timestamp || ''}:${_normTxt(text).slice(0, 60)}` });
          if (!_claimed) continue;
        }
        // Fetch when the name is unknown OR the picture is missing/stale:
        // previously a known name blocked the lookup forever, so the
        // profile picture never arrived for existing conversations.
        let profilePicFresh = false;
        if (customerName === 'Messenger ক্রেতা' || profilePicStale(existingConv)) {
          const profile = await fetchMessengerProfile(cfg, psid, fetchImpl);
          if (profile?.name) customerName = profile.name;
          if (profile?.profilePic) { customerProfilePic = profile.profilePic; profilePicFresh = true; }
        }
        const tsIso = ev.timestamp ? new Date(Number(ev.timestamp)).toISOString() : undefined;
        // Human handoff / takeover / blocked => AI stays silent, staff only.
        let aiAllowed = typeof generateAiReply === 'function';
        // Voice transcript must be AUTO even under human takeover: previously
        // transcription only ran inside generateAiReply, so a fresh takeover
        // silently blocked transcript+reply for new voice (old voice only
        // worked via 6-min backfill). Transcribe first, always.
        let webhookTranscript = '';
        // v35 photo recognition: customer image -> Gemini vision description
        // -> grounded catalog match (cards/reply via normal AI path).
        const imageAtt = atts.find(a=>a.type==='image');
        let photoDescription = '';
        if (imageAtt?.url && typeof recognizePhoto === 'function' && targetEnv !== 'production') {
          try { const vr = await withTimeout(recognizePhoto(imageAtt.originalUrl || imageAtt.url, imageAtt.inlineData ? { data: imageAtt.inlineData, mime: imageAtt.inlineMime } : null), 7000, 'vision'); photoDescription = String(vr?.description || ''); if (!photoDescription && vr?.error) debug.photoError = String(vr.error).slice(0, 220); } catch (e) { debug.photoError = String(e?.message || e).slice(0, 200); }
          // v51 store description on the message so debounce leader /
          // memory keeps it when photo and text arrive separately.
          if (photoDescription) { try { const _st = await loadConversationsStore(env, targetEnv, fetchImpl); const _c = _st.items.find((x) => x.id === convId); const _m = [...(_c?.messages || [])].reverse().find((m) => m.sender === 'customer' && (m.externalMessageId === mid || m.id === mid)); if (_m) { _m.photoDescription = photoDescription; await saveConversationsStore(env, targetEnv, _st, fetchImpl); } } catch {} }
        }
        const audioAtt = atts.find(a=>a.type==='audio');
        if (audioAtt && typeof transcribeVoice === 'function') {
          try { const tr = await withTimeout(transcribeVoice(audioAtt.url), 9000, 'transcribe'); webhookTranscript = String(tr?.transcript || ''); } catch {}
        }
        if (aiAllowed) {
          try {
            const existing = (await loadConversationsStore(env, targetEnv, fetchImpl)).items.find((x) => x.id === convId);
            if (existing && (existing.aiEnabled === false || existing.customerBlocked)) aiAllowed = false;
            else if (existing && (existing.humanTakeover || existing.humanRequested || existing.outcome === 'agent_handoff')) {
              // Prompt 103/104: staff inactive >6 min -> chat returns to AI.
              const msgs0 = existing.messages || [];
              const lastStaff = [...msgs0].reverse().find(x => x.sender === 'staff');
              const lastAny = msgs0[msgs0.length - 1];
              const refTs = Date.parse(lastStaff?.timestamp || lastStaff?.createdAt || existing.takenOverAt || existing.humanTakeoverAt || lastAny?.timestamp || lastAny?.createdAt || '');
              const stale = !Number.isFinite(refTs) || (Date.now() - refTs > 6 * 60 * 1000);
              if (!stale) aiAllowed = false;
            }
          } catch {}
        }
        let aiResult = null;
        let _batchDeferred = false;
        // v48: customer replied ON a product photo/card. Resolve that
        // product (KV mid map -> store card mid -> Graph quoted image
        // vision) and give AI the context; never ask "kon product?".
        let _quotedProduct = null;
        if (replyToMid && targetEnv !== 'production') {
          try {
            const rawMap = env.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(`${kvPrefix}messenger_mid_product:${replyToMid}`).catch(() => null) : null;
            if (rawMap) { const l = JSON.parse(rawMap); if (Array.isArray(l) && l[0]?.name) _quotedProduct = l[0]; }
          } catch {}
          if (!_quotedProduct) {
            try {
              const _stq = await loadConversationsStore(env, targetEnv, fetchImpl);
              const _mq = _stq.items.find((x) => x.id === convId)?.messages || [];
              const _hit = [..._mq].reverse().find((x) => x.messengerCardsMessageId === replyToMid || x.messengerMessageId === replyToMid);
              const _c0 = _hit?.productCards?.[0];
              if (_c0?.name) _quotedProduct = { id: String(_c0.id || _c0.productId || ''), name: String(_c0.name) };
            } catch {}
          }
          if (!_quotedProduct && typeof recognizePhoto === 'function') {
            try {
              const gr = await fetchImpl(`${GRAPH}/${encodeURIComponent(replyToMid)}?fields=attachments,message&access_token=${encodeURIComponent(cfg.pageAccessToken)}`);
              const gd = gr.ok ? await gr.json().catch(() => null) : null;
              const qUrl = gd?.attachments?.data?.[0]?.image_data?.url || gd?.attachments?.data?.[0]?.payload?.url || '';
              if (qUrl) { const vr = await withTimeout(recognizePhoto(qUrl), 9000, 'vision_quoted'); const desc = String(vr?.description || '');
                if (desc) _quotedProduct = { id: '', name: '', description: desc }; }
            } catch {}
          }
        }
        // v38 debounce: broken multi-part messages -> one combined reply.
        let _effectiveText = webhookTranscript || (photoDescription ? `[ক্রেতা ছবি পাঠিয়েছেন] ছবির বর্ণনা: ${photoDescription}. এই ছবির variant (রঙ) মিলিয়ে catalog থেকে খুঁজে ক্রেতার লেখা অনুযায়ী উত্তর দাও; দাম শুধু ক্রেতা দাম চাইলে। কোন product জিজ্ঞেস করবে না। ক্রেতার লেখা: ${text || '(শুধু ছবি)'}` : (imageAtt ? `[ক্রেতা ছবি পাঠিয়েছেন কিন্তু ছবি চেনা যায়নি। কোন product জিজ্ঞেস করবে না। ছোট করে বলো ছবিটা পেয়েছি, মিলিয়ে দেখে team জানাবে।] ক্রেতার লেখা: ${text || '(শুধু ছবি)'}` : text));
        if (_quotedProduct?.name) _effectiveText = `[Customer replied to the photo of this product: ${_quotedProduct.name}. eta/ei tar/ota means THIS product. Do not ask which product, do not repeat the product card.] Question: ${_effectiveText}`;
        else if (_quotedProduct?.description) _effectiveText = `[Customer replied to a product photo. Photo description: ${_quotedProduct.description}. eta/ei tar means the product in that photo; match it from catalog, do not ask which product.] Question: ${_effectiveText}`;
        if (aiAllowed && targetEnv !== 'production') {
          const _payloadMids = [];
          for (const _e of Array.isArray(body.entry) ? body.entry : [])
            for (const _ev of Array.isArray(_e.messaging) ? _e.messaging : [])
              if (String(_ev.sender?.id || '') === psid && _ev.message?.mid) _payloadMids.push(String(_ev.message.mid));
          const _batch = await debounceCustomerBatch({
            env, kvPrefix, targetEnv, fetchImpl, request, convId, customerName,
            customerText: webhookTranscript ? '[ভয়েস বার্তা]\n' + webhookTranscript : text,
            mid, tsIso, effectiveText: _effectiveText,
            hasNewerInPayload: Boolean(mid && _payloadMids.length > 1 && _payloadMids[_payloadMids.length - 1] !== mid),
          }).catch(() => null);
          if (_batch?.deferred) { aiAllowed = false; _batchDeferred = true; }
          else if (_batch?.combinedText) _effectiveText = _batch.combinedText;
        }
        if (aiAllowed) {
          try {
            aiResult = await withTimeout(generateAiReply({
              conversationId: convId, message: _effectiveText, customerName,
              customerExternalMessageId: mid || undefined, timestamp: tsIso,
              channel: 'messenger', isTest: targetEnv === 'test', audioUrl: webhookTranscript ? '' : ((atts.find(a=>a.type==='audio')||{}).url || ''), transcript: webhookTranscript || undefined,
            }), 18000, 'ai_reply'); // v58 budget
          } catch (e) { aiResult = null; debug.aiError = String(e?.message || e).slice(0, 200); }
        }
        let replyText = aiResult?.ok && aiResult.reply ? String(aiResult.reply).trim() : '';
        if (!replyText && aiAllowed && !_batchDeferred && targetEnv !== 'production') {
          // v56: AI attempted but empty/failed/timed out -> deterministic
          // holding reply, never silence. (AI off/takeover: aiAllowed false,
          // stays silent as intended.)
          if (!debug.aiError) debug.aiError = String(aiResult?.error || 'empty_reply').slice(0, 200);
          const _roman = /[A-Za-z]/.test(String(text || '')) && !/[\u0980-\u09FF]/.test(String(text || ''));
          replyText = imageAtt
            ? (_roman ? 'Ji, chobita peyechi. Ektu miliye dekhe janacchi.' : 'জি, ছবিটা পেয়েছি। একটু মিলিয়ে দেখে জানাচ্ছি।')
            : (_roman ? 'Ji, apnar messageta peyechi. Ektu miliye dekhe janacchi.' : 'জি, আপনার মেসেজটা পেয়েছি। একটু মিলিয়ে দেখে জানাচ্ছি।');
          await appendChatExchange(env, targetEnv, {
            conversationId: convId, customerName, customerText: '', botReplyText: replyText,
            forceBotMessage: true, channel: 'messenger', channelLabel: 'Messenger', isTest: targetEnv === 'test',
          }, request, fetchImpl).catch(() => {});
          aiResult = { ...(aiResult || {}), appended: true, holdingReply: true };
        }
        // v54: AI ran but produced nothing -> release claim for sweep/retry.
        if (!replyText && !_batchDeferred && targetEnv !== 'production') {
          await releaseReplyClaim({ env, targetEnv, fetchImpl, convId, claimKey: mid || `${psid}:${ev.timestamp || ''}:${_normTxt(text).slice(0, 60)}` });
        }
        // Respond handler appends customer+bot exchange itself; only append
        // here when it did not (AI off / handoff / generation failure).
        if (!aiResult?.appended) {
          await appendChatExchange(env, targetEnv, {
            conversationId: convId,
            customerName,
            customerText: webhookTranscript ? '[ভয়েস বার্তা]\n' + webhookTranscript : text,
            customerExternalMessageId: mid || undefined,
            timestamp: tsIso,
            isTest: targetEnv === 'test',
          }, request, fetchImpl);
        }
        let sendResult = null;
        let cardsResult = null;
        if (replyText) {
          // v31 send-side claim: same mid/content reply never sends twice.
          const _replyKey = `${kvPrefix}messenger_reply:${mid || psid + ':' + replyText.slice(0, 80)}`;
          let _dupReply = _seenMidsMemory.has(_replyKey);
          if (!_dupReply && env.INTEGRATIONS_KV) {
            _dupReply = Boolean(await env.INTEGRATIONS_KV.get(_replyKey).catch(() => null));
            if (!_dupReply) await env.INTEGRATIONS_KV.put(_replyKey, String(Date.now()), { expirationTtl: 604800 }).catch(() => {});
          }
          _seenMidsMemory.add(_replyKey);
          if (_dupReply) { stored++; continue; }
          sendResult = await sendMessengerText(env, kvPrefix, psid, replyText, fetchImpl);
          if (sendResult.ok) { aiReplied++;
            if (env.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.put(_contentKey, String(Date.now()), { expirationTtl: 120 }).catch(() => {}); }
          else {
            // v53: send truly failed — release the reply claim so the
            // undelivered sweep / a Meta retry can deliver it later
            // instead of the claim blocking it for 7 days.
            _seenMidsMemory.delete(_replyKey);
            if (env.INTEGRATIONS_KV) await env.INTEGRATIONS_KV.delete(_replyKey).catch(() => {});
          }
          // v45 photo context: "er tar koyk ta pic deo" follow-up often
          // returns NO productCards (AI asks which product), so photos
          // never sent. Fall back to the last bot message's cards in
          // this conversation = the product already under discussion.
          const _photoAsk = /(ছবি|পিকচার|ফটো|photos?|pictures?|images?|chobi|pics?\b)/i.test(String(_effectiveText || webhookTranscript || text || ''));
          let _cards = Array.isArray(aiResult?.productCards) ? aiResult.productCards : [];
          if (_photoAsk && !_cards.length) {
            try {
              const _st2 = await loadConversationsStore(env, targetEnv, fetchImpl);
              const _msgs2 = _st2.items.find((x) => x.id === convId)?.messages || [];
              const _lastCards = [..._msgs2].reverse().find((m) => Array.isArray(m.productCards) && m.productCards.length);
              if (_lastCards) _cards = _lastCards.productCards.slice(0, 1);
            } catch {}
          }
          // v29 cards; but on a photo ask send photos INSTEAD of repeating
          // the carousel again (Sadik: বারবার card বিরক্তিকর).
          if (sendResult.ok && _cards.length && !_photoAsk && !_quotedProduct) { // v48 quoted follow-up: no card repeat
            cardsResult = await sendMessengerProductCards(env, kvPrefix, psid, _cards, fetchImpl, { dedupeKey: mid || `${psid}:${ev.timestamp || ''}` });
          }
          if (sendResult.ok && _photoAsk && _cards.length) {
            const ph = await sendMessengerProductPhotos(env, kvPrefix, psid, _cards, fetchImpl, { dedupeKey: mid || `${psid}:${ev.timestamp || ''}` }).catch(() => null);
            if (ph && !ph.ok && !ph.duplicate) await sendMessengerText(env, kvPrefix, psid, 'দুঃখিত, এই পণ্যের ছবি এখন পাঠানো যাচ্ছে না। পণ্যের পেজে ছবি দেখতে পারবেন।', fetchImpl).catch(() => {});
          }
        }
        // Tag channel + PSID so inbox shows Messenger label and staff reply routes back.
        try {
          const store = await loadConversationsStore(env, targetEnv, fetchImpl);
          const c = store.items.find((x) => x.id === convId);
          if (c) {
            c.channel = 'messenger'; c.channelLabel = 'Messenger'; c.messengerPsid = psid; c.pageId = cfg.pageId; if (customerName !== 'Messenger ক্রেতা') c.customerName = customerName; if (customerProfilePic) applyCustomerProfilePic(c, customerProfilePic, profilePicFresh);
            for (const m of c.messages || []) {
              if (mid && m.externalMessageId === mid) { m.channel = 'messenger'; if (replyToMid) m.replyToMid = replyToMid;
                if (debug.photoError) m.photoError = debug.photoError; // v56 diagnostics
                if (debug.aiError) m.aiError = debug.aiError;
                if (atts.length) { m.attachments = cleanAtts(atts);
                  const img = atts.find(a=>a.type==='image'); if (img) m.imageUrl = img.url;
                  const aud = atts.find(a=>a.type==='audio'); if (aud) m.audioUrl = aud.url;
                  const _tr = aiResult?.transcript || webhookTranscript; if (_tr) { m.transcript = _tr; m.text = '[ভয়েস বার্তা]\n' + _tr; } } }
            }
            if (replyText) {
              const botMsg = [...(c.messages || [])].reverse().find((x) => x.sender === 'bot' && x.text === replyText.normalize('NFC'));
              if (botMsg) {
                botMsg.channel = 'messenger';
                botMsg.messengerDelivered = Boolean(sendResult?.ok);
                botMsg.deliveryStatus = sendResult?.ok ? 'sent' : 'failed';
                botMsg.messengerSendAttempts = Number(sendResult?.attempts || 0);
                if (sendResult?.messageId) botMsg.messengerMessageId = sendResult.messageId;
                if (sendResult && !sendResult.ok) { botMsg.messengerError = String(sendResult.error || '').slice(0, 200); botMsg.messengerErrorCode = sendResult.errorCode || 0; botMsg.messengerErrorSubcode = sendResult.errorSubcode || 0; }
                else delete botMsg.messengerError;
                if (cardsResult) {
                  botMsg.messengerCardsDelivered = Boolean(cardsResult.ok);
                  botMsg.messengerCardCount = Number(cardsResult.count || 0);
                  if (cardsResult.messageId) botMsg.messengerCardsMessageId = cardsResult.messageId;
                  if (!cardsResult.ok) botMsg.messengerCardsError = String(cardsResult.error || '').slice(0, 200);
                }
              }
            }
            await saveConversationsStore(env, targetEnv, store, fetchImpl);
          }
        } catch {}
        stored++;
      }
    }
    // ---- Page feed comments (same webhook, field:'feed') ----
    for (const entry of Array.isArray(body.entry) ? body.entry : []) {
      if (!isOurPage(cfg, entry.id)) { debug.skipped.push('entry_id_mismatch:'+String(entry.id||'')); continue; }
      for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
        if (change.field !== 'feed') continue;
        const v = change.value || {};
        if (v.item !== 'comment' || (v.verb && v.verb !== 'add')) continue;
        const commentId = String(v.comment_id || '');
        const commentPhoto = String(v.photo || v.attachment?.media?.image?.src || ''); const text = String(v.message || '').trim() || (commentPhoto ? '[ছবি]' : '');
        const fromId = String(v.from?.id || '');
        const customerName = String(v.from?.name || '').trim() || 'Facebook ক্রেতা';
        // Ignore Page's own comments (incl. our AI/staff replies echoing back),
        // but not the owner commenting personally under the alias/profile id.
        if (!commentId || !text || isOwnComment(cfg, fromId, v.from?.name)) { debug.skipped.push('comment_skip:'+(commentId?'own_or_empty':'no_id')); continue; }
        const dedupeKey = `${kvPrefix}comment_id:${commentId}`;
        if (env.INTEGRATIONS_KV) {
          const seen = await env.INTEGRATIONS_KV.get(dedupeKey).catch(() => null);
          if (seen) continue;
          await env.INTEGRATIONS_KV.put(dedupeKey, '1', { expirationTtl: 604800 }).catch(() => {});
        }
        const postId = String(v.post_id || '');
        const convId = `comment-${commentId}`;
        const tsIso = v.created_time ? new Date(Number(v.created_time) * 1000).toISOString() : undefined;
        const postCtx = await fetchPostContext(cfg, postId, fetchImpl);
        const cStats = await fetchCommentStats(cfg, commentId, fetchImpl);
        const commenterPic = commenterPicFrom(v.from) || (fromId ? (await fetchCommenterProfile(cfg, fromId, fetchImpl)).profilePic : '');
        let aiAllowed = typeof generateAiReply === 'function';
        if (aiAllowed) {
          try {
            const existing = (await loadConversationsStore(env, targetEnv, fetchImpl)).items.find((x) => x.id === convId);
            if (existing && (existing.humanTakeover || existing.humanRequested || existing.aiEnabled === false || existing.customerBlocked || existing.outcome === 'agent_handoff')) aiAllowed = false;
          } catch {}
        }
        let aiResult = null;
        // v63 keyword rule before general AI; aiAllowed gate keeps
        // takeover/AI-off/blocked silent exactly like AI replies.
        const kwRule = aiAllowed ? await resolveKeywordRule({ env, kvPrefix, targetEnv, text }).catch(() => null) : null;
        if (kwRule) {
          await appendChatExchange(env, targetEnv, {
            conversationId: convId, customerName, customerText: text,
            customerExternalMessageId: commentId, botReplyText: kwRule.replyText,
            forceBotMessage: true, channel: 'comment', channelLabel: 'কমেন্ট',
            timestamp: tsIso, isTest: targetEnv === 'test',
          }, request, fetchImpl).catch(() => {});
          aiResult = { ok: true, reply: kwRule.replyText, appended: true, keywordRule: kwRule };
        } else if (aiAllowed) {
          try {
            aiResult = await generateAiReply({
              conversationId: convId, message: text, customerName,
              customerExternalMessageId: commentId, timestamp: tsIso,
              channel: 'comment', isTest: targetEnv === 'test',
            });
          } catch { aiResult = null; }
        }
        const replyText = aiResult?.ok && aiResult.reply ? String(aiResult.reply).trim() : '';
        if (!aiResult?.appended) {
          await appendChatExchange(env, targetEnv, {
            conversationId: convId, customerName, customerText: text,
            customerExternalMessageId: commentId, timestamp: tsIso,
            isTest: targetEnv === 'test',
          }, request, fetchImpl);
        }
        let sendResult = null;
        if (replyText) {
          sendResult = aiResult?.keywordRule
            ? await sendKeywordCommentReply({ env, kvPrefix, commentId, rule: aiResult.keywordRule, fetchImpl })
            : await sendCommentReply(env, kvPrefix, commentId, replyText, fetchImpl);
          if (sendResult.ok) aiReplied++;
          else debug.skipped.push('comment_reply_failed:' + String(sendResult.error || '').slice(0, 120));
        }
        try {
          const store = await loadConversationsStore(env, targetEnv, fetchImpl);
          const c = store.items.find((x) => x.id === convId);
          if (c) {
            c.channel = 'comment'; c.channelLabel = 'কমেন্ট'; c.commentId = commentId;
            c.postId = postId; c.pageId = cfg.pageId; c.customerName = customerName;
            if (fromId) c.commenterId = fromId;
            if (commenterPic) applyCustomerProfilePic(c, commenterPic, true);
            if (postCtx.postMessage) { c.postMessage = postCtx.postMessage; c.postTitle = postCtx.postTitle || postCtx.postMessage; }
            if (postCtx.postUrl) c.postUrl = postCtx.postUrl;
            for (const k of ['postImageUrl','postLikeCount','postCommentCount','postShareCount']) if (postCtx[k] !== undefined) c[k] = postCtx[k];
            for (const k of ['commentLikeCount','commentReplyCount','commentUrl']) if (cStats[k] !== undefined) c[k] = cStats[k];
            c.countsUpdatedAt = new Date().toISOString();
            for (const m of c.messages || []) if (m.externalMessageId === commentId) { m.channel = 'comment'; if (commentPhoto) { m.imageUrl = commentPhoto; m.attachments=[{type:'image',url:commentPhoto}]; } }
            if (replyText) {
              const botMsg = [...(c.messages || [])].reverse().find((x) => x.sender === 'bot' && x.text === replyText.normalize('NFC')) || [...(c.messages || [])].reverse().find((x) => x.sender === 'bot');
              if (botMsg) {
                botMsg.channel = 'comment';
                botMsg.commentDelivered = Boolean(sendResult?.ok);
                if (sendResult?.messageId) botMsg.commentReplyId = sendResult.messageId;
                if (sendResult && !sendResult.ok) botMsg.commentError = String(sendResult.error || '').slice(0, 300);
              }
            }
            if (aiResult?.keywordRule) tagKeywordBotMessage(c, aiResult.keywordRule, sendResult);
            await saveConversationsStore(env, targetEnv, store, fetchImpl);
          }
        } catch {}
        stored++;
      }
    }
    if (targetEnv !== 'production') {
      // v18: inline (timeout-bound, throttled) instead of background-only,
      // which never landed; a new comment/message now refreshes pics itself.
      try { await runInlinePicBackfill({ env, kvPrefix, targetEnv, fetchImpl, pathname, auth: { ok: false, reason: 'webhook_trigger' }, source: 'webhook' }); } catch {}
    }
    try {
      debug.stored = stored; debug.aiReplied = aiReplied;
      const meta = { ...cfg.meta, lastWebhookAt: new Date().toISOString(), updatedAt: new Date().toISOString(), lastWebhookDebug: debug };
      await env.INTEGRATIONS_KV.put(kvPrefix + 'messenger_meta', JSON.stringify(meta));
    } catch {}
    return jsonResponse({ ok: true, stored, aiReplied }, 200, request);
    };
    if (targetEnv !== 'production' && ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(processWebhook().catch(() => {}));
      return jsonResponse({ ok: true, queued: true }, 200, request);
    }
    return processWebhook();
  }


  // ---- WhatsApp Cloud API webhook (same inbox, channel:'whatsapp') ----
  if (pathname === '/api/whatsapp/webhook' && request.method === 'GET') {
    const cfg = await loadMessengerConfig(env, kvPrefix);
    const expected = String(env?.WHATSAPP_VERIFY_TOKEN || cfg?.verifyToken || '');
    if (url.searchParams.get('hub.mode') === 'subscribe' && expected && url.searchParams.get('hub.verify_token') === expected)
      return new Response(url.searchParams.get('hub.challenge') || '', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    return new Response('verification_failed', { status: 403 });
  }
  if (pathname === '/api/whatsapp/webhook' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = parsed.ok ? parsed.data || {} : {};
    if (body.object !== 'whatsapp_business_account') return jsonResponse({ ok: true, ignored: true }, 200, request);
    let stored = 0, aiReplied = 0;
    for (const entry of Array.isArray(body.entry) ? body.entry : []) {
      for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
        if (change.field !== 'messages') continue;
        const v = change.value || {};
        const phoneNumberId = String(v.metadata?.phone_number_id || env?.WHATSAPP_PHONE_NUMBER_ID || '');
        const contactName = String(v.contacts?.[0]?.profile?.name || '').trim();
        for (const msg of Array.isArray(v.messages) ? v.messages : []) {
          const from = String(msg.from || ''); if (!from) continue;
          const mid = String(msg.id || '');
          const dedupeKey = `${kvPrefix}whatsapp_mid:${mid || from + ':' + (msg.timestamp || '')}`;
          if (env.INTEGRATIONS_KV) { const seen = await env.INTEGRATIONS_KV.get(dedupeKey).catch(()=>null); if (seen) continue; await env.INTEGRATIONS_KV.put(dedupeKey,'1',{expirationTtl:604800}).catch(()=>{}); }
          const media = msg.image || msg.audio || msg.voice || msg.video || msg.document || null;
          const mediaType = msg.image ? 'image' : (msg.audio || msg.voice) ? 'audio' : msg.video ? 'video' : media ? 'file' : '';
          const text = String(msg.text?.body || media?.caption || '').trim() || (mediaType==='audio' ? '[ভয়েস বার্তা]' : mediaType==='image' ? '[ছবি]' : '[ফাইল]');
          const convId = `whatsapp-${from}`;
          const customerName = contactName || 'WhatsApp ক্রেতা';
          const tsIso = msg.timestamp ? new Date(Number(msg.timestamp)*1000).toISOString() : undefined;
          // v46 one reply only (TEST): same in-flight claim as Messenger.
          if (targetEnv !== 'production') {
            await appendChatExchange(env, targetEnv, { conversationId: convId, customerName, customerText: text, customerExternalMessageId: mid || undefined, timestamp: tsIso, channel: 'whatsapp', channelLabel: 'WhatsApp', isTest: targetEnv === 'test' }, request, fetchImpl).catch(() => {});
            const _claimed = await claimReplyOnce({ env, targetEnv, fetchImpl, convId, claimKey: mid || `${from}:${msg.timestamp || ''}` });
            if (!_claimed) continue;
          }
          let aiAllowed = typeof generateAiReply === 'function';
          try { const ex = (await loadConversationsStore(env, targetEnv, fetchImpl)).items.find(x=>x.id===convId);
            if (ex && (ex.humanTakeover || ex.humanRequested || ex.aiEnabled===false || ex.customerBlocked || ex.outcome==='agent_handoff')) aiAllowed=false; } catch {}
          let aiResult = null;
          // v38 debounce: broken multi-part messages -> one combined reply.
          let _waText = text;
          if (aiAllowed && targetEnv !== 'production') {
            const _waMids = (Array.isArray(v.messages) ? v.messages : []).filter((m) => String(m.from || '') === from && m.id).map((m) => String(m.id));
            const _batch = await debounceCustomerBatch({
              env, kvPrefix, targetEnv, fetchImpl, request, convId, customerName,
              customerText: text, mid, tsIso, effectiveText: text,
              hasNewerInPayload: Boolean(mid && _waMids.length > 1 && _waMids[_waMids.length - 1] !== mid),
            }).catch(() => null);
            if (_batch?.deferred) aiAllowed = false;
            else if (_batch?.combinedText) _waText = _batch.combinedText;
          }
          if (aiAllowed) { try { aiResult = await generateAiReply({ conversationId: convId, message: _waText, customerName, customerExternalMessageId: mid||undefined, timestamp: tsIso, channel: 'whatsapp', isTest: targetEnv==='test' }); } catch {} }
          const replyText = aiResult?.ok && aiResult.reply ? String(aiResult.reply).trim() : '';
          if (!aiResult?.appended) await appendChatExchange(env, targetEnv, { conversationId: convId, customerName, customerText: text, customerExternalMessageId: mid||undefined, timestamp: tsIso, isTest: targetEnv==='test' }, request, fetchImpl);
          let sendResult = null;
          const waToken = String(env?.WHATSAPP_ACCESS_TOKEN || '');
          if (replyText && waToken && phoneNumberId) {
            try { const r = await fetchImpl(`${GRAPH}/${encodeURIComponent(phoneNumberId)}/messages`, { method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${waToken}`}, body: JSON.stringify({ messaging_product:'whatsapp', to: from, type:'text', text:{ body: replyText.slice(0,4000) } }) });
              const d = await r.json().catch(()=>null); sendResult = r.ok ? { ok:true, messageId:String(d?.messages?.[0]?.id||'') } : { ok:false, error:String(d?.error?.message||r.status) };
              if (sendResult.ok) aiReplied++; } catch { sendResult = { ok:false, error:'graph_unreachable' }; }
          }
          try { const store = await loadConversationsStore(env, targetEnv, fetchImpl); const c = store.items.find(x=>x.id===convId);
            if (c) { c.channel='whatsapp'; c.channelLabel='WhatsApp'; c.whatsappFrom=from; c.customerPhone=from; if (contactName) c.customerName=contactName;
              for (const m of c.messages||[]) if (mid && m.externalMessageId===mid) { m.channel='whatsapp'; if (media?.id) m.attachments=[{type:mediaType, mediaId:String(media.id)}]; }
              if (replyText) { const b=[...(c.messages||[])].reverse().find(x=>x.sender==='bot'&&x.text===replyText.normalize('NFC'));
                if (b) { b.channel='whatsapp'; b.whatsappDelivered=Boolean(sendResult?.ok); if (sendResult&&!sendResult.ok) b.whatsappError=String(sendResult.error||'').slice(0,200); } }
              await saveConversationsStore(env, targetEnv, store, fetchImpl); } } catch {}
          stored++;
        }
      }
    }
    return jsonResponse({ ok: true, stored, aiReplied }, 200, request);
  }

  const connectMatch = pathname.match(/^\/api\/admin\/integrations\/messenger\/(connect|replace-key|test|reconnect|disconnect|poll-comments)$/);
  if (connectMatch && request.method === 'POST') {
    const auth = await authorizeAdminRequest(request, env, fetchImpl);
    if (!auth.ok) return jsonResponse({ ok: false, error: 'unauthorized', reason: auth.reason }, 401, request);
    const action = connectMatch[1];
    if (action === 'poll-comments') {
      const poll = await pollPageComments({ env, kvPrefix, targetEnv, fetchImpl, generateAiReply, request, force: true });
      return jsonResponse({ ok: poll.ok, poll, result: { ok: poll.ok, status: poll.ok ? 'connected' : 'error', messageBn: poll.ok ? `Comment poll: ${poll.ingested}টি inbox-এ এসেছে, reply retry ${poll.retried || 0}টি, নতুন reply ${poll.regenerated || 0}টি, undelivered পাওয়া গেছে ${poll.undelivered || 0}টি${poll.error ? ' (error: ' + poll.error + ')' : ''}।` : `Comment poll ব্যর্থ: ${poll.error || ''}`, extraMetrics: { commentPoll: poll } } }, poll.ok ? 200 : 502, request);
    }
    if (action === 'disconnect') {
      if (env?.INTEGRATIONS_KV) { await env.INTEGRATIONS_KV.delete(kvPrefix + 'messenger_secret'); await env.INTEGRATIONS_KV.delete(kvPrefix + 'messenger_meta'); }
      return jsonResponse({ ok: true, status: 'disconnected', result: { ok: true, status: 'disconnected', messageBn: 'Messenger সংযোগ বিচ্ছিন্ন হয়েছে।' } }, 200, request);
    }
    const parsed = await safeReadJson(request);
    const pc = (parsed.data && parsed.data.publicConfig) || {};
    const sec = (parsed.data && parsed.data.secrets) || {};
    const prev = await loadMessengerConfig(env, kvPrefix);
    const pageId = String(pc.pageId || prev?.pageId || '').trim();
    let pageAccessToken = String(sec.pageAccessToken || sec.accessToken || '').trim();
    if (!pageAccessToken || pageAccessToken.includes('•')) pageAccessToken = prev?.pageAccessToken || '';
    let verifyToken = String(sec.verifyToken || pc.verifyToken || '').trim();
    if (!verifyToken || verifyToken.includes('•') || verifyToken === 'kenax-messenger-2026') verifyToken = prev?.verifyToken || verifyToken;
    if (!/^\d{5,}$/.test(pageId)) return jsonResponse({ ok: false, tested: true, error: 'সঠিক Facebook Page ID দিন।', result: { ok: false, status: 'error', messageBn: 'সঠিক Facebook Page ID দিন।' } }, 400, request);
    if (pageAccessToken.length < 20 || /\s/.test(pageAccessToken)) return jsonResponse({ ok: false, tested: true, error: 'সঠিক Page Access Token দিন।', result: { ok: false, status: 'error', messageBn: 'সঠিক Page Access Token দিন।' } }, 400, request);
    if (verifyToken.length < 8 || /\s/.test(verifyToken)) return jsonResponse({ ok: false, tested: true, error: 'Verify Token কমপক্ষে ৮ অক্ষর, space ছাড়া দিন — Meta webhook-এ একই token বসাতে হবে।', result: { ok: false, status: 'error', messageBn: 'Verify Token কমপক্ষে ৮ অক্ষর, space ছাড়া দিন।' } }, 400, request);
    if (!env?.INTEGRATIONS_KV || !env?.INTEGRATIONS_ENCRYPTION_KEY) return jsonResponse({ ok: false, error: 'integrations_storage_not_configured' }, 503, request);
    // Verify token really belongs to this Page before claiming Connected.
    // A Page Access Token's /me IS the Page; GET /{pageId} needs
    // pages_read_engagement which Messenger-only tokens may not carry,
    // so verify via /me first and surface the real Graph error.
    let pageName = '';
    let graphError = '';
    const graphGet = async (path) => {
      const resp = await fetchImpl(`${GRAPH}${path}`, { headers: { Authorization: `Bearer ${pageAccessToken}` } });
      const data = await resp.json().catch(() => null);
      return { resp, data };
    };
    try {
      let { resp, data } = await graphGet('/me?fields=id,name');
      if (!resp.ok || String(data?.id || '') !== pageId) {
        const alt = await graphGet(`/${encodeURIComponent(pageId)}?fields=id,name`);
        if (alt.resp.ok && String(alt.data?.id || '') === pageId) { resp = alt.resp; data = alt.data; }
        else {
          const e = data?.error || alt.data?.error || {};
          graphError = [e.code ? `code ${e.code}` : '', e.message || ''].filter(Boolean).join(': ').slice(0, 200);
          const meId = String(data?.id || '');
          const hint = meId && meId !== pageId ? ` Token-টি অন্য Page/account (${meId})-এর।` : '';
          return jsonResponse({ ok: false, tested: true, error: `Page Access Token যাচাই ব্যর্থ।${hint}${graphError ? ' Meta: ' + graphError : ''}`, result: { ok: false, status: 'error', messageBn: `Page Access Token যাচাই ব্যর্থ — সংযুক্ত করা হয়নি।${hint}${graphError ? ' Meta: ' + graphError : ''}` } }, 400, request);
        }
      }
      pageName = String(data.name || '');
    } catch { return jsonResponse({ ok: false, tested: true, error: 'Meta Graph-এ পৌঁছানো যায়নি।', result: { ok: false, status: 'error', messageBn: 'Meta Graph-এ পৌঁছানো যায়নি।' } }, 502, request); }
    const now = new Date().toISOString();
    const meta = { configured: true, verified: true, status: 'connected', env: targetEnv, pageId, pageName, webhookUrl, last4: pageAccessToken.slice(-4), lastTestedAt: now, updatedAt: now, lastWebhookAt: prev?.meta?.lastWebhookAt || null, lastWebhookDebug: prev?.meta?.lastWebhookDebug || null };
    await env.INTEGRATIONS_KV.put(kvPrefix + 'messenger_secret', await encryptSecret(JSON.stringify({ pageId, pageAccessToken, verifyToken }), env.INTEGRATIONS_ENCRYPTION_KEY));
    // Guarantee Page-level webhook subscription for messages + feed comments
    // (UI subscription alone proved unreliable for feed). Best-effort.
    let subscribedFields = ''; const subscriptionDebug = [];
    for (const pid of [pageId, ...(PAGE_ID_ALIASES[pageId] || [])]) {
      try {
        const subResp = await fetchImpl(`${GRAPH}/${encodeURIComponent(pid)}/subscribed_apps?subscribed_fields=messages,feed`, { method: 'POST', headers: { Authorization: `Bearer ${pageAccessToken}` } });
        const subData = await subResp.json().catch(() => null);
        const okSub = Boolean(subResp.ok && subData?.success);
        subscriptionDebug.push({ pageId: pid, ok: okSub, error: okSub ? '' : String(subData?.error?.message || subResp.status).slice(0,160) });
        if (okSub) subscribedFields = 'messages,feed';
      } catch (e) { subscriptionDebug.push({ pageId: pid, ok: false, error: String(e?.message||e).slice(0,160) }); }
    }
    if (!subscribedFields) subscribedFields = 'failed:' + (subscriptionDebug[0]?.error || 'unknown');
    let subscribedApps = [];
    try { const r = await fetchImpl(`${GRAPH}/${encodeURIComponent(pageId)}/subscribed_apps`, { headers: { Authorization: `Bearer ${pageAccessToken}` } });
      const d = await r.json().catch(() => null);
      subscribedApps = (Array.isArray(d?.data) ? d.data : []).map(a => ({ id: String(a.id || ''), name: String(a.name || ''), fields: a.subscribed_fields || [] }));
    } catch {}
    meta.subscribedFields = subscribedFields; meta.subscriptionDebug = subscriptionDebug; meta.subscribedApps = subscribedApps; meta.verifyTokenLast4 = verifyToken.slice(-4);
    await env.INTEGRATIONS_KV.put(kvPrefix + 'messenger_meta', JSON.stringify(meta));
    // Polling fallback ingest (webhook may not deliver feed in dev app).
    let poll = null;
    try { poll = await pollPageComments({ env, kvPrefix, targetEnv, fetchImpl, generateAiReply, request, force: true }); } catch (e) { poll = { ok: false, error: String(e?.message||e).slice(0,160), ingested: 0 }; }
    return jsonResponse({ ok: true, tested: true, configured: true, status: 'connected', last4: meta.last4, publicConfig: { pageId, pageName, webhookUrl }, result: { ok: true, status: 'connected', messageBn: `Messenger যাচাইকৃত ও সংযুক্ত (${pageName || pageId})। Subscription: ${subscribedFields}। Comment poll: ${poll?.ingested || 0}টি inbox-এ এসেছে, reply retry ${poll?.retried || 0}টি, নতুন reply ${poll?.regenerated || 0}টি${poll?.error ? ' (poll error: ' + poll.error + ')' : ''}। Meta app-এ webhook URL বসান: ${webhookUrl}`, extraMetrics: { configured: true, pageId, pageName, webhookUrl, subscribedFields, subscriptionDebug, subscribedApps, commentPoll: poll } } }, 200, request);
  }

  return null;
}

export async function messengerSummaryEntry(env, targetEnv) {
  let meta = null;
  try { const raw = env?.INTEGRATIONS_KV ? await env.INTEGRATIONS_KV.get(`${targetEnv}:messenger_meta`) : null; if (raw) meta = JSON.parse(raw); } catch {}
  const connected = Boolean(meta?.configured && meta?.verified && meta?.status === 'connected');
  return {
    id: 'messenger', name: 'Facebook Messenger', kind: 'communication',
    status: connected ? 'connected' : (meta?.status || 'not_configured'),
    disconnected: !connected,
    publicConfig: { pageId: meta?.pageId || '', pageName: meta?.pageName || '', webhookUrl: meta?.webhookUrl || '' },
    secretMeta: meta?.configured ? { pageAccessToken: { configured: true, last4: meta.last4 || '', updatedAt: meta.updatedAt }, verifyToken: { configured: true, last4: meta.verifyTokenLast4 || '', updatedAt: meta.updatedAt } } : {},
    extraMetrics: { configured: Boolean(meta?.configured), pageId: meta?.pageId || '', pageName: meta?.pageName || '', webhookUrl: meta?.webhookUrl || '', lastWebhookAt: meta?.lastWebhookAt || null, subscribedFields: meta?.subscribedFields || '', subscriptionDebug: meta?.subscriptionDebug || [], subscribedApps: meta?.subscribedApps || [], lastCommentPoll: meta?.lastCommentPoll || null, lastWebhookDebug: meta?.lastWebhookDebug || null },
    updatedAt: meta?.updatedAt || null,
  };
}
