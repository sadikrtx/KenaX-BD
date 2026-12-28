/**
 * KenaX BD — Cloudflare Worker AI Assistant, XADIK Widget & Shared Chat Inbox routes.
 *
 * Design guarantees:
 * - Single shared KV lookup & write helper for AI provider keys in INTEGRATIONS_KV,
 *   strictly scoped per environment bucket (`test:ai_provider_<provider>` vs
 *   `production:ai_provider_<provider>`).
 * - Every write verifies persistence by reading the record back from INTEGRATIONS_KV.
 * - Responses expose `configured`, `hasKey`, and `maskedKey` only — never plaintext keys.
 * - When `INTEGRATIONS_ENCRYPTION_KEY` is configured, new provider keys are stored
 *   AES-GCM encrypted; legacy plaintext JSON records remain readable without migration.
 * - Gemini HTTP 429 (rate-limit) and 404 (model-unavailable) return distinct,
 *   actionable error codes and messages.
 * - Storefront chat exchanges and Admin Chat Inbox read/write the exact same
 *   per-environment KV conversation store (`<env>:chatbot_conversations`).
 */

const AI_PROVIDER_LABELS = {
  kenax: 'KenaX Built-in AI',
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  grok: 'xAI Grok',
  claude: 'Anthropic Claude',
  custom: 'Muse AI / Custom Provider',
  xadik_ai: 'XADIK AI',
};

const AI_PROVIDER_DEFAULTS = {
  kenax: 'gemini-4-hydrogen',
  gemini: 'gemini-4-hydrogen',
  openai: 'gpt-5-mini',
  grok: 'grok-4.7',
  claude: 'claude-sonnet-5-6',
  custom: 'gpt-5-mini',
  xadik_ai: 'xadik-widget',
};

const PROVIDER_FRONTEND_ALIASES = {
  kenax_default: 'kenax',
  gemini: 'gemini',
  openai: 'openai',
  xai_grok: 'grok',
  anthropic: 'claude',
  muse_custom: 'custom',
  xadik_ai: 'xadik_ai',
};

const AI_ALLOWED_MODELS_HINT = 'gemini-4-hydrogen or gemini-4-helium';
const MAX_STORED_CONVERSATIONS = 100;
const MAX_MESSAGES_PER_CONVERSATION = 80;
const MAX_CHAT_TEXT_LENGTH = 2000;

// In-isolate caches eliminate KV eventual-consistency lag right after save/put
// without ever leaking across `test` and `production` buckets.
const inMemoryAiConfigs = new Map();
const inMemoryXadikWidget = { test: null, production: null };
const inMemoryConversations = { test: null, production: null };

export function resolveEnvBucket(targetEnv) {
  return targetEnv === 'production' ? 'production' : 'test';
}

export function normalizeAiProvider(rawProvider) {
  const p = String(rawProvider || 'kenax').trim().toLowerCase();
  if (p === 'xadik' || p === 'xadik-ai' || p === 'xadik_ai') return 'xadik_ai';
  if (p === 'muse' || p === 'muse_ai' || p === 'muse_custom' || p === 'custom') return 'custom';
  if (p === 'xai_grok' || p === 'xai' || p === 'grok') return 'grok';
  if (p === 'anthropic' || p === 'claude') return 'claude';
  if (p === 'built-in' || p === 'builtin' || p === 'kenax_default' || p === 'kenax_builtin' || p === 'kenax') {
    return 'kenax';
  }
  if (p === 'gemini' || p === 'google' || p === 'google_gemini') return 'gemini';
  if (p === 'openai' || p === 'chatgpt' || p === 'gpt') return 'openai';
  return AI_PROVIDER_LABELS[p] ? p : 'custom';
}

export function getAiProviderKvKey(envBucket, provider) {
  const bucket = resolveEnvBucket(envBucket);
  const norm = normalizeAiProvider(provider);
  return `${bucket}:ai_provider_${norm}`;
}

export function getXadikWidgetKvKey(envBucket) {
  return `${resolveEnvBucket(envBucket)}:xadik_ai_widget`;
}

export function getChatConversationsKvKey(envBucket) {
  return `${resolveEnvBucket(envBucket)}:chatbot_conversations`;
}

export function maskApiKey(rawKey) {
  const k = String(rawKey || '').trim();
  if (!k) return '';
  if (k.length <= 4) return '••••';
  return `••••${k.slice(-4)}`;
}

function redactAiSecrets(text, apiKey) {
  let out = String(text || '');
  const trimmedKey = String(apiKey || '').trim();
  if (trimmedKey && trimmedKey.length >= 6) {
    out = out.split(trimmedKey).join('[REDACTED]');
  }
  out = out.replace(/AIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]');
  out = out.replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]');
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return out;
}

function validateSafeAiBaseUrl(rawUrl) {
  const s = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
    ) {
      return '';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function resolveEnvFallbackKey(env, provider) {
  if (!env) return '';
  if (provider === 'gemini' || provider === 'kenax') {
    return String(env.GEMINI_API_KEY || env.GOOGLE_API_KEY || '').trim();
  }
  if (provider === 'openai') return String(env.OPENAI_API_KEY || '').trim();
  if (provider === 'grok') return String(env.XAI_API_KEY || env.GROK_API_KEY || '').trim();
  if (provider === 'claude') return String(env.ANTHROPIC_API_KEY || env.CLAUDE_API_KEY || '').trim();
  if (provider === 'custom') return String(env.CUSTOM_AI_API_KEY || env.MUSE_API_KEY || '').trim();
  return '';
}

async function decodeStoredAiRecord(raw, env, decryptSecret) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;

  let apiKey = '';
  if (typeof obj.enc === 'string' && obj.enc && typeof decryptSecret === 'function') {
    try {
      apiKey = String(await decryptSecret(obj.enc, env?.INTEGRATIONS_ENCRYPTION_KEY) || '').trim();
    } catch {
      apiKey = '';
    }
  } else if (typeof obj.apiKey === 'string') {
    apiKey = obj.apiKey.trim();
  }

  return {
    apiKey,
    maskedKey: apiKey ? maskApiKey(apiKey) : String(obj.maskedKey || '').trim(),
    model: typeof obj.model === 'string' ? obj.model.trim() : '',
    baseUrl: typeof obj.baseUrl === 'string' ? obj.baseUrl.trim() : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : null,
    encrypted: Boolean(obj.enc),
  };
}

/**
 * Single shared read path for `key-status`, `save-key`, `test-connection`,
 * `simulate`, `/api/chatbot/respond`, and `/api/ai-brains/*`.
 * Strictly stays inside the caller's environment bucket.
 */
async function readAiProviderConfig(env, targetEnv, rawProvider, decryptSecret) {
  const bucket = resolveEnvBucket(targetEnv);
  const provider = normalizeAiProvider(rawProvider);
  const kvKey = getAiProviderKvKey(bucket, provider);

  let decoded = null;
  if (env && env.INTEGRATIONS_KV) {
    try {
      const rawText = await env.INTEGRATIONS_KV.get(kvKey, { type: 'text' });
      if (rawText) {
        decoded = await decodeStoredAiRecord(rawText, env, decryptSecret);
      }
    } catch {
      decoded = null;
    }
  }

  if (!decoded && inMemoryAiConfigs.has(kvKey)) {
    decoded = inMemoryAiConfigs.get(kvKey);
  }

  // If `kenax` (Built-in) has no dedicated override key, fall back to `gemini`
  // strictly inside the SAME environment bucket.
  let inheritedFrom = null;
  if ((!decoded || !decoded.apiKey) && provider === 'kenax') {
    const geminiKey = getAiProviderKvKey(bucket, 'gemini');
    let geminiDecoded = null;
    if (env && env.INTEGRATIONS_KV) {
      try {
        const gRaw = await env.INTEGRATIONS_KV.get(geminiKey, { type: 'text' });
        if (gRaw) geminiDecoded = await decodeStoredAiRecord(gRaw, env, decryptSecret);
      } catch {
        geminiDecoded = null;
      }
    }
    if (!geminiDecoded && inMemoryAiConfigs.has(geminiKey)) {
      geminiDecoded = inMemoryAiConfigs.get(geminiKey);
    }
    if (geminiDecoded && geminiDecoded.apiKey) {
      decoded = {
        ...geminiDecoded,
        model: (decoded && decoded.model) || geminiDecoded.model || AI_PROVIDER_DEFAULTS.kenax,
      };
      inheritedFrom = 'gemini';
    }
  }

  const envKey = resolveEnvFallbackKey(env, provider);
  const savedApiKey = decoded && decoded.apiKey ? decoded.apiKey : '';
  const apiKey = savedApiKey || envKey || '';
  const source = savedApiKey ? (inheritedFrom ? 'saved_gemini' : 'saved') : envKey ? 'env' : 'none';
  const model = (decoded && decoded.model) || AI_PROVIDER_DEFAULTS[provider];
  const baseUrl =
    (decoded && decoded.baseUrl) ||
    (provider === 'custom' ? String(env?.CUSTOM_AI_BASE_URL || '').trim() : '');

  return {
    env: bucket,
    kvKey,
    provider,
    apiKey,
    hasKey: Boolean(apiKey),
    configured: Boolean(apiKey),
    maskedKey: savedApiKey
      ? maskApiKey(savedApiKey)
      : envKey
        ? 'Server env configured'
        : '',
    model,
    baseUrl,
    source,
    updatedAt: (decoded && decoded.updatedAt) || null,
  };
}

/**
 * Single shared write + read-back verification path for `save-key` and
 * `test-connection` (when a new API key is passed).
 */
async function writeAiProviderConfig(
  env,
  targetEnv,
  rawProvider,
  fields,
  encryptSecret,
  decryptSecret
) {
  const bucket = resolveEnvBucket(targetEnv);
  const provider = normalizeAiProvider(rawProvider);
  const kvKey = getAiProviderKvKey(bucket, provider);

  if (!env || !env.INTEGRATIONS_KV) {
    return {
      ok: false,
      status: 503,
      error: 'kv_not_configured',
      message: 'INTEGRATIONS_KV is not configured for this Worker.',
    };
  }

  const prev = await readAiProviderConfig(env, bucket, provider, decryptSecret);
  const nextApiKey = String(
    fields.apiKey !== undefined && String(fields.apiKey).trim()
      ? String(fields.apiKey).trim()
      : prev.source === 'saved'
        ? prev.apiKey
        : ''
  ).trim();
  const nextModel = String(
    fields.model !== undefined && String(fields.model).trim()
      ? String(fields.model).trim()
      : prev.model || AI_PROVIDER_DEFAULTS[provider]
  ).trim();
  const rawBaseUrl =
    fields.baseUrl !== undefined && String(fields.baseUrl).trim()
      ? String(fields.baseUrl).trim()
      : fields.customApiEndpoint !== undefined && String(fields.customApiEndpoint).trim()
        ? String(fields.customApiEndpoint).trim()
        : prev.baseUrl || '';

  let nextBaseUrl = '';
  if (rawBaseUrl) {
    nextBaseUrl = validateSafeAiBaseUrl(rawBaseUrl);
    if (!nextBaseUrl) {
      return {
        ok: false,
        status: 400,
        error: 'invalid_base_url',
        message: 'Custom API Base Endpoint must be a valid public HTTPS/HTTP URL.',
      };
    }
  }

  if (nextApiKey && (nextApiKey.includes('•') || /\*{4,}/.test(nextApiKey))) {
    return {
      ok: false,
      status: 400,
      error: 'masked_key_rejected',
      message: 'Enter the full API key; masked values cannot be saved.',
    };
  }

  if (provider !== 'kenax' && provider !== 'xadik_ai' && !nextApiKey) {
    return {
      ok: false,
      status: 400,
      error: 'api_key_missing',
      message: `${AI_PROVIDER_LABELS[provider]} API key is missing. Paste the key first.`,
      provider,
    };
  }

  const updatedAt = new Date().toISOString();
  const maskedKey = nextApiKey ? maskApiKey(nextApiKey) : '';

  let record;
  const canEncrypt = Boolean(env.INTEGRATIONS_ENCRYPTION_KEY && typeof encryptSecret === 'function');
  if (nextApiKey && canEncrypt) {
    const enc = await encryptSecret(nextApiKey, env.INTEGRATIONS_ENCRYPTION_KEY);
    record = { v: 1, enc, maskedKey, model: nextModel, baseUrl: nextBaseUrl, updatedAt };
  } else {
    record = { v: 1, apiKey: nextApiKey, maskedKey, model: nextModel, baseUrl: nextBaseUrl, updatedAt };
  }

  await env.INTEGRATIONS_KV.put(kvKey, JSON.stringify(record));

  // Verify persistence by immediately reading back from INTEGRATIONS_KV
  const verifyRaw = await env.INTEGRATIONS_KV.get(kvKey, { type: 'text' }).catch(() => null);
  const verified = await decodeStoredAiRecord(verifyRaw, env, decryptSecret);
  if (!verified || (nextApiKey && !verified.apiKey)) {
    return {
      ok: false,
      status: 500,
      error: 'kv_verify_failed',
      message: `Failed to verify ${AI_PROVIDER_LABELS[provider]} key persistence in INTEGRATIONS_KV (${kvKey}).`,
    };
  }

  // Keep isolate cache aligned right after verified write
  inMemoryAiConfigs.set(kvKey, verified);

  return {
    ok: true,
    status: 200,
    env: bucket,
    kvKey,
    provider,
    model: verified.model || nextModel,
    baseUrl: verified.baseUrl || nextBaseUrl,
    hasKey: Boolean(verified.apiKey),
    configured: Boolean(verified.apiKey),
    maskedKey: verified.maskedKey || maskedKey,
    source: verified.apiKey ? 'saved' : 'none',
    verifiedPersisted: true,
    updatedAt: verified.updatedAt || updatedAt,
  };
}

/**
 * Shared XADIK widget read helper so `GET /api/storefront/xadik-widget`,
 * `GET /api/admin/integrations/xadik_ai/widget`, and `/api/admin/integrations/summary`
 * always agree.
 */
export async function readXadikWidgetConfig(env, targetEnv) {
  const bucket = resolveEnvBucket(targetEnv);
  const kvKey = getXadikWidgetKvKey(bucket);
  let cfg = null;

  if (env && env.INTEGRATIONS_KV) {
    cfg = await env.INTEGRATIONS_KV.get(kvKey, { type: 'json' }).catch(() => null);
    if (!cfg && bucket === 'test') {
      // Read legacy unprefixed key only in TEST for backwards compatibility
      cfg = await env.INTEGRATIONS_KV.get('xadik_ai_widget', { type: 'json' }).catch(() => null);
    }
  }

  if (!cfg && inMemoryXadikWidget[bucket]) {
    cfg = inMemoryXadikWidget[bucket];
  }

  const widgetId = String((cfg && (cfg.widgetId || cfg.storeId)) || '').trim();
  const rawEnabled = Boolean(cfg && (cfg.widgetEnabled ?? cfg.enabled));
  const enabled = Boolean(rawEnabled && widgetId);

  return {
    env: bucket,
    widgetId,
    widgetEnabled: enabled,
    enabled,
    status: enabled ? 'connected' : widgetId ? 'partial' : 'not_connected',
    updatedAt: (cfg && cfg.updatedAt) || null,
  };
}

async function writeXadikWidgetConfig(env, targetEnv, widgetId, widgetEnabled) {
  const bucket = resolveEnvBucket(targetEnv);
  const kvKey = getXadikWidgetKvKey(bucket);
  const cleanId = String(widgetId || '').trim();
  const nextEnabled = Boolean(widgetEnabled && cleanId);

  if (cleanId && (cleanId.length < 3 || cleanId.length > 80 || /[^A-Za-z0-9_-]/.test(cleanId))) {
    return {
      ok: false,
      status: 400,
      error: 'invalid_widget_id',
      message: 'Enter a valid XADIK Widget / Store ID.',
    };
  }
  if (widgetEnabled && !cleanId) {
    return {
      ok: false,
      status: 400,
      error: 'widget_id_required',
      message: 'Enter a valid XADIK Widget / Store ID before enabling the widget.',
    };
  }
  if (!env || !env.INTEGRATIONS_KV) {
    return {
      ok: false,
      status: 503,
      error: 'kv_not_configured',
      message: 'INTEGRATIONS_KV is not configured for this Worker.',
    };
  }

  const cfg = {
    widgetId: cleanId,
    widgetEnabled: nextEnabled,
    enabled: nextEnabled,
    env: bucket,
    status: nextEnabled ? 'connected' : cleanId ? 'partial' : 'not_connected',
    updatedAt: new Date().toISOString(),
  };

  await env.INTEGRATIONS_KV.put(kvKey, JSON.stringify(cfg));
  const verified = await env.INTEGRATIONS_KV.get(kvKey, { type: 'json' }).catch(() => null);
  if (!verified) {
    return {
      ok: false,
      status: 500,
      error: 'kv_verify_failed',
      message: 'Failed to verify XADIK widget config persistence in INTEGRATIONS_KV.',
    };
  }

  inMemoryXadikWidget[bucket] = verified;
  return { ok: true, status: 200, ...verified };
}

// ============================================================================
// AI PROVIDER CALL WITH DISTINCT GEMINI 429 (RATE-LIMIT) VS 404 (UNAVAILABLE)
// ============================================================================

function makeAiProviderError(code, status, message) {
  const err = new Error(message);
  err.code = code;
  err.httpStatus = status;
  return err;
}

function rulesReply(question) {
  const s = String(question || '').toLowerCase();
  if (s.includes('cod') || s.includes('cash')) {
    return 'Ji, KenaX BD-te Cash on Delivery (COD) available. Order confirm hole product hate peye payment korte parben.';
  }
  if (s.includes('delivery') || s.includes('charge')) {
    return 'Delivery charge area onujayi checkout-e dekhano hoy. Dhaka-r vitore o baire alada charge hote pare.';
  }
  if (s.includes('return') || s.includes('refund')) {
    return 'Product-e problem thakle delivery-r somoy check kore janaben, amader team return/refund policy onujayi help korbe.';
  }
  if (s.includes('hi') || s.includes('hello') || s.includes('salam')) {
    return 'Assalamu alaikum! KenaX BD-te swagotom. Kon product ba order niye help lagbe bolun.';
  }
  return 'Dhonnobad! Apnar question peyechi. Product, price, delivery ba order niye bistarito bolle ami help korte parbo.';
}

async function callAiProvider(fetchImpl, provider, model, apiKey, baseUrl, systemPrompt, userPrompt, temperature, maxTokens) {
  const sys = String(
    systemPrompt ||
      'You are KenaX BD shopping assistant. Reply briefly in Bangla/Banglish or English matching the customer.'
  );
  const usr = String(userPrompt || '');
  const temp = Number.isFinite(Number(temperature)) ? Math.max(0, Math.min(1, Number(temperature))) : 0.4;
  const maxT = Math.min(2000, Math.max(64, Number(maxTokens) || 600));

  if (provider === 'gemini' || provider === 'kenax') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent`;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: sys }] },
        contents: [{ role: 'user', parts: [{ text: usr }] }],
        generationConfig: { temperature: temp, maxOutputTokens: maxT },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const upstreamStatus = String(data?.error?.status || '').toUpperCase();
      const upstreamMsg = redactAiSecrets(data?.error?.message || '', apiKey);

      if (res.status === 429 || upstreamStatus === 'RESOURCE_EXHAUSTED' || /rate limit|quota/i.test(upstreamMsg)) {
        throw makeAiProviderError(
          'rate_limited',
          429,
          `Gemini rate limit reached (HTTP 429). Please wait a moment or try another model (${AI_ALLOWED_MODELS_HINT}).`
        );
      }
      if (
        res.status === 404 ||
        upstreamStatus === 'NOT_FOUND' ||
        /not found|is not supported|unavailable/i.test(upstreamMsg)
      ) {
        throw makeAiProviderError(
          'model_unavailable',
          404,
          `Gemini model "${model}" is unavailable (HTTP 404). Check the model ID or choose ${AI_ALLOWED_MODELS_HINT}.`
        );
      }
      throw makeAiProviderError(
        'provider_request_failed',
        res.status >= 400 && res.status < 600 ? res.status : 502,
        upstreamMsg || `Gemini request failed (HTTP ${res.status}).`
      );
    }
    const parts = (((data.candidates || [])[0] || {}).content || {}).parts || [];
    return parts.map((x) => x.text || '').join('').trim();
  }

  if (provider === 'claude') {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        system: sys,
        messages: [{ role: 'user', content: usr }],
        temperature: temp,
        max_tokens: maxT,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const upstreamMsg = redactAiSecrets(data?.error?.message || '', apiKey);
      if (res.status === 429) {
        throw makeAiProviderError('rate_limited', 429, `Claude rate limit reached (HTTP 429). Wait a moment and retry.`);
      }
      if (res.status === 404) {
        throw makeAiProviderError('model_unavailable', 404, `Claude model "${model}" is unavailable (HTTP 404).`);
      }
      throw makeAiProviderError(
        'provider_request_failed',
        res.status >= 400 && res.status < 600 ? res.status : 502,
        upstreamMsg || `Claude request failed (HTTP ${res.status}).`
      );
    }
    return (data.content || []).map((x) => x.text || '').join('').trim();
  }

  // OpenAI, xAI Grok, and Muse/Custom OpenAI-compatible providers
  let endpoint = '';
  if (provider === 'openai') {
    endpoint = 'https://api.openai.com/v1/chat/completions';
  } else if (provider === 'grok') {
    endpoint = 'https://api.x.ai/v1/chat/completions';
  } else {
    const safeBase = validateSafeAiBaseUrl(baseUrl);
    if (!safeBase) {
      throw makeAiProviderError(
        'custom_base_url_missing',
        400,
        'Muse/Custom provider base URL is missing or invalid. Add a public HTTPS OpenAI-compatible base URL first.'
      );
    }
    endpoint = safeBase.includes('/chat/completions') ? safeBase : `${safeBase}/chat/completions`;
  }

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: usr },
      ],
      temperature: temp,
      max_tokens: maxT,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawErr = data?.error && (data.error.message || data.error);
    const upstreamMsg = redactAiSecrets(typeof rawErr === 'string' ? rawErr : '', apiKey);
    if (res.status === 429) {
      throw makeAiProviderError(
        'rate_limited',
        429,
        `${AI_PROVIDER_LABELS[provider]} rate limit reached (HTTP 429). Wait a moment and retry.`
      );
    }
    if (res.status === 404) {
      throw makeAiProviderError(
        'model_unavailable',
        404,
        `${AI_PROVIDER_LABELS[provider]} model "${model}" is unavailable (HTTP 404).`
      );
    }
    throw makeAiProviderError(
      'provider_request_failed',
      res.status >= 400 && res.status < 600 ? res.status : 502,
      upstreamMsg || `${AI_PROVIDER_LABELS[provider]} request failed (HTTP ${res.status}).`
    );
  }
  const choice = (data.choices || [])[0] || {};
  return String((choice.message && choice.message.content) || choice.text || '').trim();
}

// ============================================================================
// SHARED CHATBOT CONVERSATION STORE (`<env>:chatbot_conversations`)
// ============================================================================

async function loadConversationsStore(env, targetEnv) {
  const bucket = resolveEnvBucket(targetEnv);
  const kvKey = getChatConversationsKvKey(bucket);
  let data = null;

  if (env && env.INTEGRATIONS_KV) {
    data = await env.INTEGRATIONS_KV.get(kvKey, { type: 'json' }).catch(() => null);
  }
  if (!data && inMemoryConversations[bucket]) {
    data = inMemoryConversations[bucket];
  }
  if (!data || !Array.isArray(data.items)) {
    data = { items: [], storageStartedAt: new Date().toISOString() };
  }
  return data;
}

async function saveConversationsStore(env, targetEnv, store) {
  const bucket = resolveEnvBucket(targetEnv);
  const kvKey = getChatConversationsKvKey(bucket);
  const trimmed = {
    storageStartedAt: store.storageStartedAt || new Date().toISOString(),
    items: (Array.isArray(store.items) ? store.items : [])
      .slice(0, MAX_STORED_CONVERSATIONS)
      .map((conv) => ({
        ...conv,
        messages: (Array.isArray(conv.messages) ? conv.messages : []).slice(-MAX_MESSAGES_PER_CONVERSATION),
      })),
  };
  inMemoryConversations[bucket] = trimmed;
  if (env && env.INTEGRATIONS_KV) {
    await env.INTEGRATIONS_KV.put(kvKey, JSON.stringify(trimmed));
  }
  return trimmed;
}

function makeConversationId() {
  return `conv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function computeFilterCounts(items) {
  let unread = 0;
  let humanNeeded = 0;
  let aiActive = 0;
  for (const c of items) {
    if ((Number(c.unreadCount) || 0) > 0) unread += 1;
    if (c.humanRequested || c.humanTakeover || c.outcome === 'agent_handoff') {
      humanNeeded += 1;
    } else if (c.aiEnabled !== false) {
      aiActive += 1;
    }
  }
  return {
    all: items.length,
    unread,
    human_needed: humanNeeded,
    ai_active: aiActive,
  };
}

function filterAndPaginateConversations(allItems, url) {
  const includeTest = url.searchParams.get('includeTest') === 'true';
  const onlyTest = url.searchParams.get('onlyTest') === 'true';
  const filterParam = String(url.searchParams.get('filter') || 'all').trim().toLowerCase();
  const outcomeParam = String(url.searchParams.get('outcome') || 'all').trim().toLowerCase();
  const botIdParam = String(url.searchParams.get('botId') || 'all').trim();
  const search = String(url.searchParams.get('search') || '').trim().toLowerCase();
  const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));

  const envScoped = allItems.filter((c) => {
    if (onlyTest) return Boolean(c.isTest);
    if (!includeTest && c.isTest) return false;
    return true;
  });

  const sorted = [...envScoped].sort((a, b) =>
    String(b.lastMessageAt || b.updatedAt || b.startedAt || '').localeCompare(
      String(a.lastMessageAt || a.updatedAt || a.startedAt || '')
    )
  );

  const filterCounts = computeFilterCounts(sorted);

  const filtered = sorted.filter((c) => {
    if (filterParam === 'unread' && !((Number(c.unreadCount) || 0) > 0)) return false;
    if (
      (filterParam === 'human_needed' || filterParam === 'human') &&
      !(c.humanRequested || c.humanTakeover || c.outcome === 'agent_handoff')
    ) {
      return false;
    }
    if (
      filterParam === 'ai_active' &&
      (c.humanRequested || c.humanTakeover || c.aiEnabled === false)
    ) {
      return false;
    }
    if (outcomeParam && outcomeParam !== 'all' && c.outcome !== outcomeParam) return false;
    if (botIdParam && botIdParam !== 'all' && c.botId !== botIdParam) return false;
    if (search) {
      const hay = [
        c.customerName,
        c.customerPhone,
        c.botName,
        c.lastMessageText,
        ...(Array.isArray(c.messages) ? c.messages.map((m) => m.text) : []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const items = filtered.slice((safePage - 1) * limit, safePage * limit);

  return { items, total, page: safePage, limit, totalPages, filterCounts };
}

function getVisitorIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() ||
    ''
  );
}

async function appendChatExchange(env, targetEnv, payload, request) {
  const now = new Date().toISOString();
  const store = await loadConversationsStore(env, targetEnv);
  const convId = String(payload.conversationId || '').trim() || makeConversationId();
  const customerText = String(payload.customerText || '').trim().slice(0, MAX_CHAT_TEXT_LENGTH);
  const botReplyText = String(payload.botReplyText || '').trim().slice(0, MAX_CHAT_TEXT_LENGTH);
  const bucket = resolveEnvBucket(targetEnv);
  const isTest = payload.isTest !== undefined ? Boolean(payload.isTest) : bucket === 'test';
  const visitorIp = String(payload.visitorIp || getVisitorIp(request) || '').trim();

  let idx = store.items.findIndex((c) => c.id === convId);
  let conv;
  if (idx === -1) {
    conv = {
      id: convId,
      botId: String(payload.botId || 'kenax-default'),
      botName: String(payload.botName || 'KenaX AI Assistant'),
      customerName: String(payload.customerName || 'স্টোরফ্রন্ট ক্রেতা').slice(0, 100),
      customerPhone: payload.customerPhone ? String(payload.customerPhone).slice(0, 32) : undefined,
      visitorIp: visitorIp || undefined,
      startedAt: now,
      lastMessageAt: now,
      updatedAt: now,
      lastMessageText: '',
      messageCount: 0,
      unreadCount: 0,
      outcome: payload.outcome || 'inquiry',
      orderId: payload.orderId || undefined,
      humanRequested: Boolean(payload.humanRequested),
      humanTakeover: false,
      aiEnabled: true,
      customerBlocked: false,
      isTest,
      messages: [],
    };
    store.items.unshift(conv);
  } else {
    conv = store.items[idx];
    if (payload.customerName) conv.customerName = String(payload.customerName).slice(0, 100);
    if (payload.customerPhone) conv.customerPhone = String(payload.customerPhone).slice(0, 32);
    if (visitorIp && !conv.visitorIp) conv.visitorIp = visitorIp;
    if (payload.botId) conv.botId = String(payload.botId);
    if (payload.botName) conv.botName = String(payload.botName);
    if (payload.orderId) {
      conv.orderId = String(payload.orderId);
      conv.outcome = 'ordered';
    } else if (payload.outcome && conv.outcome !== 'ordered') {
      conv.outcome = String(payload.outcome);
    }
    if (payload.humanRequested) conv.humanRequested = true;
  }

  const msgs = Array.isArray(conv.messages) ? conv.messages : [];
  if (customerText) {
    msgs.push({
      id: `m-c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sender: 'customer',
      text: customerText,
      timestamp: now,
    });
    conv.unreadCount = (Number(conv.unreadCount) || 0) + 1;
    conv.lastMessageText = customerText;
  }
  if (botReplyText && !conv.humanTakeover) {
    msgs.push({
      id: `m-b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      sender: 'bot',
      text: botReplyText,
      timestamp: new Date(Date.now() + 1).toISOString(),
    });
    conv.lastMessageText = botReplyText;
  }

  conv.messages = msgs.slice(-MAX_MESSAGES_PER_CONVERSATION);
  conv.messageCount = conv.messages.length;
  conv.lastMessageAt = now;
  conv.updatedAt = now;

  // Move conversation to front
  store.items = [conv, ...store.items.filter((c) => c.id !== convId)];
  await saveConversationsStore(env, targetEnv, store);
  return conv;
}

// ============================================================================
// MAIN ROUTE HANDLER (DELEGATED FROM `admin-api-routes.js`)
// ============================================================================

export async function handleAiAndChatRoutes({
  request,
  env,
  targetEnv,
  pathname,
  fetchImpl,
  jsonResponse,
  safeReadJson,
  authorizeAdminRequest,
  encryptSecret,
  decryptSecret,
}) {
  const bucket = resolveEnvBucket(targetEnv);

  // ── 1. Public Storefront XADIK Widget Config ─────────────────────────────
  if (pathname === '/api/storefront/xadik-widget' && request.method === 'GET') {
    const cfg = await readXadikWidgetConfig(env, bucket);
    return jsonResponse(
      {
        ok: true,
        env: bucket,
        widgetId: cfg.widgetId,
        widgetEnabled: cfg.widgetEnabled,
        enabled: cfg.enabled,
        scriptUrl: 'https://xadik-ai.web.app/widget.js',
        updatedAt: cfg.updatedAt,
      },
      200,
      request,
      env
    );
  }

  // ── 2. Admin XADIK Widget Config ─────────────────────────────────────────
  if (
    pathname === '/api/admin/integrations/xadik_ai/widget' &&
    (request.method === 'GET' || request.method === 'PUT' || request.method === 'POST')
  ) {
    const auth = await authorizeAdminRequest(request, env, fetchImpl);
    if (!auth.ok) {
      return jsonResponse(
        { ok: false, error: 'unauthorized', message: auth.reason || 'Admin authorization failed.' },
        auth.status || 401,
        request,
        env
      );
    }

    if (request.method === 'GET') {
      const cfg = await readXadikWidgetConfig(env, bucket);
      return jsonResponse(
        {
          ok: true,
          ...cfg,
          publicConfig: { widgetId: cfg.widgetId, widgetEnabled: cfg.widgetEnabled },
          extraMetrics: { widgetId: cfg.widgetId, widgetEnabled: cfg.widgetEnabled },
        },
        200,
        request,
        env
      );
    }

    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const widgetId = String(body.widgetId || body.storeId || '').trim();
    const widgetEnabled = Boolean(body.widgetEnabled ?? body.enabled);
    const res = await writeXadikWidgetConfig(env, bucket, widgetId, widgetEnabled);
    if (!res.ok) {
      return jsonResponse(
        { ok: false, error: res.error, message: res.message },
        res.status,
        request,
        env
      );
    }
    return jsonResponse(
      {
        ok: true,
        ...res,
        publicConfig: { widgetId: res.widgetId, widgetEnabled: res.widgetEnabled },
        extraMetrics: { widgetId: res.widgetId, widgetEnabled: res.widgetEnabled },
      },
      200,
      request,
      env
    );
  }

  // ── 3. Admin Chatbot Inbox Routes (shared KV store with storefront chat) ─
  if (pathname.startsWith('/api/admin/chatbot/')) {
    const auth = await authorizeAdminRequest(request, env, fetchImpl);
    if (!auth.ok) {
      return jsonResponse(
        { ok: false, error: 'unauthorized', message: auth.reason || 'Admin authorization failed.' },
        auth.status || 401,
        request,
        env
      );
    }

    const url = new URL(request.url);
    const store = await loadConversationsStore(env, bucket);

    if (pathname === '/api/admin/chatbot/overview' && request.method === 'GET') {
      const all = store.items || [];
      const live = all.filter((c) => !c.isTest);
      const test = all.filter((c) => Boolean(c.isTest));
      const orders = live.filter((c) => c.outcome === 'ordered').length;
      const handoffs = live.filter((c) => c.humanRequested || c.outcome === 'agent_handoff').length;
      const conversionRate = live.length > 0 ? Math.round((orders / live.length) * 100) : 0;
      return jsonResponse(
        {
          ok: true,
          env: bucket,
          brains: [],
          connectedCount: 0,
          retention: { autoDeleteEnabled: false, autoDeletePeriod: '7d', memoryRetentionDays: 90 },
          cleanupJustRan: false,
          cleanupJustRemoved: 0,
          ruleStats: {},
          analytics: {
            daily: [],
            byBot: [],
            totals: {
              conversations: live.length,
              orders,
              unanswered: 0,
              agentHandoffs: handoffs,
              conversionRate,
            },
            deletedConversationIds: [],
          },
          testSummary: {
            testConversations: test.length,
            testUnanswered: 0,
            testMemories: 0,
            testOrderIds: test.map((c) => c.orderId).filter(Boolean),
          },
          unansweredOpen: 0,
        },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/conversations' && request.method === 'GET') {
      const paged = filterAndPaginateConversations(store.items || [], url);
      return jsonResponse(
        {
          ok: true,
          env: bucket,
          ...paged,
          storageStartedAt: store.storageStartedAt,
        },
        200,
        request,
        env
      );
    }

    if (pathname === '/api/admin/chatbot/conversations' && request.method === 'DELETE') {
      const removedCount = (store.items || []).length;
      store.items = [];
      await saveConversationsStore(env, bucket, store);
      return jsonResponse({ ok: true, removedCount }, 200, request, env);
    }

    if (pathname === '/api/admin/chatbot/test-data/purge' && request.method === 'POST') {
      const before = store.items.length;
      const removedOrderIds = store.items
        .filter((c) => c.isTest && c.orderId)
        .map((c) => c.orderId);
      store.items = store.items.filter((c) => !c.isTest);
      await saveConversationsStore(env, bucket, store);
      return jsonResponse(
        {
          ok: true,
          removedConversations: before - store.items.length,
          removedUnanswered: 0,
          removedMemories: 0,
          removedOrderIds,
          serverOrdersDeleted: 0,
        },
        200,
        request,
        env
      );
    }

    const byCustomerMatch = pathname.match(/^\/api\/admin\/chatbot\/conversations\/by-customer\/([^/]+)$/);
    if (byCustomerMatch && request.method === 'DELETE') {
      const phone = decodeURIComponent(byCustomerMatch[1]).replace(/\D/g, '');
      const before = store.items.length;
      store.items = store.items.filter(
        (c) => String(c.customerPhone || '').replace(/\D/g, '') !== phone
      );
      await saveConversationsStore(env, bucket, store);
      return jsonResponse({ ok: true, removedCount: before - store.items.length }, 200, request, env);
    }

    const convActionMatch = pathname.match(
      /^\/api\/admin\/chatbot\/conversations\/([^/]+)(?:\/(staff-reply|takeover|mark-read|block|release))?$/
    );
    if (convActionMatch) {
      const convId = decodeURIComponent(convActionMatch[1]);
      const action = convActionMatch[2] || '';
      const conv = store.items.find((c) => c.id === convId);

      if (!action && request.method === 'GET') {
        if (!conv) return jsonResponse({ ok: true, conversation: null, deleted: true }, 200, request, env);
        return jsonResponse({ ok: true, conversation: conv, deleted: false }, 200, request, env);
      }
      if (!action && request.method === 'DELETE') {
        store.items = store.items.filter((c) => c.id !== convId);
        await saveConversationsStore(env, bucket, store);
        return jsonResponse({ ok: true, deleted: true }, 200, request, env);
      }
      if (!conv) {
        return jsonResponse({ ok: false, error: 'conversation_not_found', message: 'Conversation not found.' }, 404, request, env);
      }

      const now = new Date().toISOString();
      if (action === 'staff-reply' && request.method === 'POST') {
        const parsed = await safeReadJson(request);
        const body = (parsed && parsed.data) || {};
        const text = String(body.text || '').trim().slice(0, MAX_CHAT_TEXT_LENGTH);
        if (!text && !body.imageUrl) {
          return jsonResponse({ ok: false, error: 'empty_reply', message: 'Reply text is required.' }, 400, request, env);
        }
        const msg = {
          id: `m-s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          sender: 'staff',
          staffName: String(auth.email || 'Staff').split('@')[0],
          text: text || '[Image]',
          imageUrl: typeof body.imageUrl === 'string' && /^https?:|^data:image\/(png|jpeg|jpg|webp);base64,/i.test(body.imageUrl) ? body.imageUrl : undefined,
          timestamp: now,
        };
        conv.messages = [...(conv.messages || []), msg].slice(-MAX_MESSAGES_PER_CONVERSATION);
        conv.messageCount = conv.messages.length;
        conv.lastMessageText = msg.text;
        conv.lastMessageAt = now;
        conv.updatedAt = now;
        conv.humanTakeover = true;
        conv.unreadCount = 0;
        await saveConversationsStore(env, bucket, store);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }

      if (action === 'takeover' && request.method === 'POST') {
        conv.humanTakeover = true;
        conv.humanRequested = true;
        conv.aiEnabled = false;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }

      if (action === 'release' && request.method === 'POST') {
        conv.humanTakeover = false;
        conv.humanRequested = false;
        conv.aiEnabled = true;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }

      if (action === 'mark-read' && request.method === 'POST') {
        conv.unreadCount = 0;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }

      if (action === 'block' && request.method === 'POST') {
        const parsed = await safeReadJson(request);
        const body = (parsed && parsed.data) || {};
        conv.customerBlocked = body.blocked !== false;
        conv.updatedAt = now;
        await saveConversationsStore(env, bucket, store);
        return jsonResponse({ ok: true, conversation: conv }, 200, request, env);
      }
    }

    return jsonResponse(
      { ok: false, error: 'chatbot_admin_route_not_found', message: `Not found: ${pathname}` },
      404,
      request,
      env
    );
  }

  // ── 4. Public Storefront Chat Poll / Handoff / Order Link / Log Exchange ─
  const pollMatch = pathname.match(/^\/api\/chatbot\/conversation\/([^/]+)\/poll$/);
  if (pollMatch && request.method === 'GET') {
    const convId = decodeURIComponent(pollMatch[1]);
    const store = await loadConversationsStore(env, bucket);
    const conv = (store.items || []).find((c) => c.id === convId);
    if (!conv) {
      return jsonResponse({ ok: true, found: false, messages: [] }, 200, request, env);
    }
    return jsonResponse(
      {
        ok: true,
        found: true,
        humanTakeover: Boolean(conv.humanTakeover),
        aiEnabled: conv.aiEnabled !== false,
        messages: Array.isArray(conv.messages) ? conv.messages : [],
      },
      200,
      request,
      env
    );
  }

  if (pathname === '/api/chatbot/human-request' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const conv = await appendChatExchange(
      env,
      bucket,
      {
        conversationId: body.conversationId,
        customerName: body.customerName,
        customerPhone: body.customerPhone,
        outcome: 'agent_handoff',
        humanRequested: true,
        isTest: bucket === 'test',
      },
      request
    );
    return jsonResponse({ ok: true, conversationId: conv.id }, 200, request, env);
  }

  if (pathname === '/api/chatbot/record-order' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    if (body.conversationId) {
      await appendChatExchange(
        env,
        bucket,
        {
          conversationId: body.conversationId,
          customerName: body.customerName,
          customerPhone: body.customerPhone,
          orderId: body.orderId,
          outcome: 'ordered',
          isTest: body.isTest,
        },
        request
      );
    }
    return jsonResponse({ ok: true }, 200, request, env);
  }

  if (pathname === '/api/chatbot/log-exchange' && request.method === 'POST') {
    const parsed = await safeReadJson(request);
    const body = (parsed && parsed.data) || {};
    const customerText = String(body.customerText || '').trim();
    const botReplyText = String(body.botReplyText || '').trim();
    if (!customerText && !botReplyText) {
      return jsonResponse({ ok: false, error: 'empty_exchange' }, 400, request, env);
    }
    const conv = await appendChatExchange(env, bucket, body, request);
    return jsonResponse({ ok: true, conversationId: conv.id }, 200, request, env);
  }

  // ── 5. AI Assistant Setup, Simulator, Storefront Respond & AI Brains ─────
  const isAiAssistantRoute = pathname.startsWith('/api/admin/ai-assistant/');
  const isChatRespond = pathname === '/api/chatbot/respond';
  const isAiBrains = pathname.startsWith('/api/ai-brains/');

  if (!isAiAssistantRoute && !isChatRespond && !isAiBrains) {
    return null;
  }

  if (isAiAssistantRoute) {
    const auth = await authorizeAdminRequest(request, env, fetchImpl);
    if (!auth.ok) {
      return jsonResponse(
        { ok: false, error: 'unauthorized', message: auth.reason || 'Admin authorization failed.' },
        auth.status || 401,
        request,
        env
      );
    }
  }

  const runAi = async (rawProvider, body, question) => {
    const provider = normalizeAiProvider(rawProvider);
    const cfg = await readAiProviderConfig(env, bucket, provider, decryptSecret);
    const model = String(body.model || cfg.model || AI_PROVIDER_DEFAULTS[provider]).trim();
    const inlineKey = String(body.apiKey || '').trim();
    const apiKey = inlineKey && !inlineKey.includes('•') ? inlineKey : cfg.apiKey;
    const baseUrl = String(body.baseUrl || body.customApiEndpoint || cfg.baseUrl || '').trim();

    if (provider === 'xadik_ai') {
      const w = await readXadikWidgetConfig(env, bucket);
      if (!w.enabled || !w.widgetId) {
        const msg =
          'XADIK AI widget is not enabled yet. Connect XADIK AI in Integrations and enable the storefront widget first.';
        return {
          status: 400,
          payload: { ok: false, error: 'xadik_not_connected', message: msg, reply: msg, provider, model },
        };
      }
      const msg =
        'XADIK AI is connected as the storefront widget. Test it from the storefront chat widget; the simulator cannot call the XADIK tenant bot directly.';
      return {
        status: 400,
        payload: { ok: false, error: 'xadik_widget_only', message: msg, reply: msg, provider, model, widgetId: w.widgetId },
      };
    }

    if (!apiKey) {
      if (provider === 'kenax') {
        const reply = rulesReply(question);
        return {
          status: 200,
          payload: {
            ok: true,
            provider,
            model,
            engineLabel: 'KenaX Built-in AI (rules-catalog)',
            reply,
            message: reply,
            keyMissing: true,
            note: 'No Gemini API key saved; built-in rules-catalog engine replied.',
          },
        };
      }
      const msg = `${AI_PROVIDER_LABELS[provider]} API key is missing. Paste the ${AI_PROVIDER_LABELS[provider]} API key in AI Assistant Setup and save it first.`;
      return {
        status: 400,
        payload: { ok: false, error: 'api_key_missing', message: msg, reply: msg, provider, model },
      };
    }

    if (provider === 'custom' && !validateSafeAiBaseUrl(baseUrl)) {
      const msg = 'Muse/Custom provider base URL is missing or invalid. Add a public HTTPS OpenAI-compatible base URL first.';
      return {
        status: 400,
        payload: { ok: false, error: 'custom_base_url_missing', message: msg, reply: msg, provider, model },
      };
    }

    const catalogLines = Array.isArray(body.productsList)
      ? body.productsList
          .slice(0, 30)
          .map((p) => `- ${String(p?.name || '').slice(0, 80)}: ৳${Number(p?.price || 0)}`)
          .join('\n')
      : '';
    const userPromptParts = [];
    if (body.knowledgeBase) {
      userPromptParts.push(`Knowledge base:\n${String(body.knowledgeBase).slice(0, 6000)}`);
    }
    if (catalogLines) {
      userPromptParts.push(`Catalog:\n${catalogLines}`);
    }
    userPromptParts.push(`Customer: ${question}`);

    try {
      const startedAt = Date.now();
      const reply = await callAiProvider(
        fetchImpl,
        provider,
        model,
        apiKey,
        baseUrl,
        body.systemPrompt || body.system,
        userPromptParts.join('\n\n'),
        body.temperature,
        body.maxTokens
      );
      if (!reply) {
        throw makeAiProviderError('empty_reply', 502, `${AI_PROVIDER_LABELS[provider]} returned an empty reply.`);
      }
      return {
        status: 200,
        payload: {
          ok: true,
          provider,
          model,
          engineLabel: AI_PROVIDER_LABELS[provider],
          reply,
          message: reply,
          latencyMs: Math.max(1, Date.now() - startedAt),
        },
      };
    } catch (e) {
      const code = (e && e.code) || 'provider_request_failed';
      const status = Number((e && e.httpStatus) || 502);
      const message = redactAiSecrets((e && e.message) || String(e), apiKey);
      return {
        status,
        payload: {
          ok: false,
          error: code,
          message,
          reply: message,
          provider,
          model,
        },
      };
    }
  };

  const url = new URL(request.url);
  const parsedBody = request.method === 'GET' ? { data: {} } : await safeReadJson(request);
  const body = (parsedBody && parsedBody.data) || {};

  if (pathname === '/api/admin/ai-assistant/key-status' && request.method === 'GET') {
    const providers = {};
    for (const p of Object.keys(AI_PROVIDER_LABELS)) {
      const c = await readAiProviderConfig(env, bucket, p, decryptSecret);
      providers[p] = {
        provider: p,
        label: AI_PROVIDER_LABELS[p],
        hasKey: c.hasKey,
        configured: c.configured,
        maskedKey: c.maskedKey,
        source: c.source,
        model: c.model,
        baseUrl: c.baseUrl,
        updatedAt: c.updatedAt,
      };
    }
    // Mirror canonical statuses under frontend provider option keys so UI badges match 1:1
    for (const [aliasKey, canonicalKey] of Object.entries(PROVIDER_FRONTEND_ALIASES)) {
      if (providers[canonicalKey]) {
        providers[aliasKey] = { ...providers[canonicalKey], provider: aliasKey };
      }
    }
    const provider = normalizeAiProvider(url.searchParams.get('provider') || 'kenax');
    const selected = providers[provider];
    return jsonResponse(
      {
        ok: true,
        env: bucket,
        kvKey: getAiProviderKvKey(bucket, provider),
        provider,
        hasKey: selected.hasKey,
        configured: selected.configured,
        maskedKey: selected.maskedKey,
        source: selected.source,
        model: selected.model,
        providers,
      },
      200,
      request,
      env
    );
  }

  if (pathname === '/api/admin/ai-assistant/save-key' && request.method === 'POST') {
    const saved = await writeAiProviderConfig(
      env,
      bucket,
      body.provider,
      {
        apiKey: body.apiKey,
        model: body.model,
        baseUrl: body.baseUrl,
        customApiEndpoint: body.customApiEndpoint,
      },
      encryptSecret,
      decryptSecret
    );
    if (!saved.ok) {
      return jsonResponse(
        { ok: false, error: saved.error, message: saved.message, provider: saved.provider },
        saved.status,
        request,
        env
      );
    }
    return jsonResponse(
      {
        ok: true,
        env: saved.env,
        provider: saved.provider,
        model: saved.model,
        hasKey: saved.hasKey,
        configured: saved.configured,
        maskedKey: saved.maskedKey,
        source: saved.source,
        verifiedPersisted: saved.verifiedPersisted,
        updatedAt: saved.updatedAt,
        message: `${AI_PROVIDER_LABELS[saved.provider]} settings saved.`,
      },
      200,
      request,
      env
    );
  }

  if (pathname === '/api/admin/ai-assistant/test-connection' && request.method === 'POST') {
    const provider = normalizeAiProvider(body.provider);
    if (body.apiKey && String(body.apiKey).trim()) {
      const saved = await writeAiProviderConfig(
        env,
        bucket,
        provider,
        {
          apiKey: body.apiKey,
          model: body.model,
          baseUrl: body.baseUrl,
          customApiEndpoint: body.customApiEndpoint,
        },
        encryptSecret,
        decryptSecret
      );
      if (!saved.ok) {
        return jsonResponse(
          { ok: false, error: saved.error, message: saved.message, provider },
          saved.status,
          request,
          env
        );
      }
    }
    const r = await runAi(provider, body, 'Reply with only: OK');
    if (r.payload.ok) {
      const cfg = await readAiProviderConfig(env, bucket, provider, decryptSecret);
      r.payload.message = `${AI_PROVIDER_LABELS[provider]} connection OK: ${r.payload.reply}`;
      r.payload.configured = cfg.configured;
      r.payload.maskedKey = cfg.maskedKey;
    }
    return jsonResponse(r.payload, r.status, request, env);
  }

  if (pathname === '/api/admin/ai-assistant/simulate' && request.method === 'POST') {
    const provider = normalizeAiProvider(body.provider);
    const r = await runAi(provider, body, String(body.question || body.message || ''));
    return jsonResponse(r.payload, r.status, request, env);
  }

  if (pathname === '/api/admin/ai-assistant/sync-products' && request.method === 'POST') {
    const count = Array.isArray(body.products)
      ? body.products.length
      : Math.max(0, Math.floor(Number(body.productCount ?? body.count ?? 0)));
    return jsonResponse(
      {
        ok: true,
        synced: count,
        syncedCount: count,
        syncedAt: new Date().toISOString(),
        message: `Product knowledge sync accepted for ${count} products.`,
      },
      200,
      request,
      env
    );
  }

  if (isChatRespond && request.method === 'POST') {
    const settings = body.botSettings || body.settings || {};
    const rawProvider = settings.provider || settings.aiProvider || body.provider || 'kenax';
    const provider = normalizeAiProvider(rawProvider);
    const question = String(body.message || body.question || '').trim();
    const merged = {
      ...body,
      model: settings.model || body.model,
      systemPrompt: settings.systemPrompt || body.systemPrompt,
      knowledgeBase: settings.knowledgeBase || body.knowledgeBase,
      temperature: settings.temperature ?? body.temperature,
      maxTokens: settings.maxTokens ?? body.maxTokens,
      baseUrl: settings.customApiEndpoint || body.baseUrl || body.customApiEndpoint,
    };

    const r = await runAi(provider, merged, question);
    const replyText = r.payload.ok ? r.payload.reply : '';

    // Persist storefront turn into shared KV store so Admin Chat Inbox reflects it immediately
    let savedConv = null;
    if (question) {
      savedConv = await appendChatExchange(
        env,
        bucket,
        {
          conversationId: body.conversationId,
          customerText: question,
          botReplyText: replyText,
          botId: settings.aiBotActiveBrainId || `ai-${provider}`,
          botName: settings.aiBotName || AI_PROVIDER_LABELS[provider],
          customerName: body.customerName || body.orderContext?.customerName || 'স্টোরফ্রন্ট ক্রেতা',
          customerPhone: body.customerPhone || body.orderContext?.customerMobile || undefined,
          isTest: body.isTest !== undefined ? Boolean(body.isTest) : bucket === 'test',
        },
        request
      );
    }

    return jsonResponse(
      {
        ...r.payload,
        ...(savedConv ? { conversationId: savedConv.id } : {}),
      },
      r.status,
      request,
      env
    );
  }

  if (isAiBrains) {
    const providers = {};
    for (const p of Object.keys(AI_PROVIDER_LABELS)) {
      const c = await readAiProviderConfig(env, bucket, p, decryptSecret);
      providers[p] = {
        provider: p,
        label: AI_PROVIDER_LABELS[p],
        configured: p === 'kenax' || c.configured,
        maskedKey: c.maskedKey,
        model: c.model,
      };
    }
    return jsonResponse({ ok: true, env: bucket, providers }, 200, request, env);
  }

  return null;
}
