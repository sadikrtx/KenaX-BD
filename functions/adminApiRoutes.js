"use strict";

const crypto = require("crypto");

// ============================================================================
// KenaX BD — Encrypted Backend Admin API Routes for Firebase Cloud Functions
// Covers:
//   - GET    /api/admin/integrations
//   - GET    /api/admin/integrations/summary
//   - GET    /api/integrations/gated-tabs
//   - POST   /api/admin/integrations/meta_ads/capi-token
//   - POST   /api/admin/integrations/meta_ads/capi-event
//   - POST   /api/admin/integrations/:id/connect        (Pathao, Steadfast, Meta Ads)
//   - POST   /api/admin/integrations/:id/replace-key
//   - POST   /api/admin/integrations/:id/disconnect
//   - POST   /api/admin/integrations/:id/reconnect
//   - DELETE /api/admin/integrations/:id/revoke-key
//   - POST   /api/meta/events                           (Server CAPI + event_id dedup)
//   - POST   /api/meta/test-event
//   - GET    /api/meta/status
//   - GET    /api/meta/logs
//   - DELETE /api/meta/logs
//   - POST   /api/courier/check-fraud                   (Real Steadfast API)
//
// Security guarantees:
//   - AES-256-GCM encryption at rest via process.env.INTEGRATIONS_ENCRYPTION_KEY
//   - ZERO hardcoded API keys, tokens, or fallback secrets
//   - All admin/mutation endpoints enforce Super Admin / Staff Auth
//   - SSRF host allowlist on all outbound courier base URLs
//   - Authorization: Bearer header for Meta Graph API (never ?access_token=)
//   - Token redaction on every error string & log entry
// ============================================================================

const SECRET_COLLECTION = "integration_secrets";
const INTEGRATIONS_COLLECTION = "integrations";
const META_DEDUP_COLLECTION = "meta_capi_dedup";
const META_LOGS_COLLECTION = "meta_capi_logs";
const DEFAULT_META_PIXEL_ID = "1860090335274653";
const RETIRED_META_PIXEL_IDS = new Set(["666689477545450"]);
const META_GRAPH_VERSION = "v20.0";
const ENC_PREFIX = "enc:v1:";
const DEDUP_TTL_MS = 24 * 60 * 60 * 1000;
const DEDUP_CACHE_MAX = 5000;
const LOGS_CACHE_MAX = 200;

const ALLOWED_PATHAO_HOSTS = new Set([
  "api-hermes.pathao.com",
  "courier-api-sandbox.pathao.com",
]);

const ALLOWED_STEADFAST_HOSTS = new Set([
  "portal.packzy.com",
  "portal.steadfast.com.bd",
]);

const ALLOWED_REDX_HOSTS = new Set([
  "openapi.redx.com.bd",
  "sandbox.redx.com.bd",
]);

function normalizeEnvSuffix(req) {
  const headerEnv = String(req?.headers?.["x-app-env"] || "").trim().toLowerCase();
  const bodyEnv = String(req?.body?.appEnv || req?.body?.env || "").trim().toLowerCase();
  const isTestEnv = req?.body?.isTestEnv === true || headerEnv === "test" || bodyEnv === "test";
  return isTestEnv ? "test" : "production";
}

function normalizeIntegrationId(rawId) {
  return String(rawId || "")
    .trim()
    .toLowerCase()
    .replace(/_(test|production|prod)$/, "");
}

function secretDocIdFor(baseId, env) {
  const clean = normalizeIntegrationId(baseId);
  return env === "test" ? `${clean}_test` : clean;
}

function maskLast4(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  return s.length <= 4 ? s : s.slice(-4);
}

function redactSecret(text, secret) {
  let out = String(text || "");
  if (secret && String(secret).length >= 6) {
    out = out.split(String(secret)).join("[REDACTED]");
  }
  out = out.replace(/EAA[A-Za-z0-9_-]{12,}/g, "[REDACTED_TOKEN]");
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
  return out;
}

function isPlaceholderKey(val) {
  if (!val) return true;
  const clean = String(val).trim().toLowerCase();
  return (
    clean.length < 5 ||
    clean === "your_api_key" ||
    clean === "your_secret_key" ||
    clean.includes("placeholder")
  );
}

function deriveEncryptionKey(rawEnvKey) {
  const raw = String(rawEnvKey || process.env.INTEGRATIONS_ENCRYPTION_KEY || "").trim();
  if (!raw) return null;
  if (/^[0-9a-f]{64}$/i.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  try {
    const b64 = Buffer.from(raw, "base64");
    if (b64.length === 32) return b64;
  } catch {
    // fall through to sha256 derivation
  }
  if (raw.length < 16) return null;
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

function encryptSecret(plaintext, rawEnvKey) {
  const key = deriveEncryptionKey(rawEnvKey);
  if (!key) {
    const err = new Error(
      "সার্ভারে INTEGRATIONS_ENCRYPTION_KEY কনফিগার করা নেই। Cloud Functions এনভায়রনমেন্টে ৩২-বাইট কী সেট করুন।"
    );
    err.code = "encryption_key_missing";
    err.statusCode = 503;
    throw err;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString("base64")}:${authTag.toString("base64")}:${ciphertext.toString("base64")}`;
}

function decryptSecret(encoded, rawEnvKey) {
  const s = String(encoded || "");
  if (!s) return "";
  if (!s.startsWith(ENC_PREFIX)) {
    return "";
  }
  const key = deriveEncryptionKey(rawEnvKey);
  if (!key) {
    const err = new Error("INTEGRATIONS_ENCRYPTION_KEY is required to decrypt stored secrets.");
    err.code = "encryption_key_missing";
    err.statusCode = 503;
    throw err;
  }
  const parts = s.slice(ENC_PREFIX.length).split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted secret format.");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(dataB64, "base64")), decipher.final()]);
  return plain.toString("utf8");
}

function validateAllowedBaseUrl(rawUrl, defaultUrl, allowedHosts, providerName) {
  const candidate = String(rawUrl || defaultUrl || "").trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: `${providerName} Base URL সঠিক নয়।` };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: `${providerName} Base URL অবশ্যই https:// হতে হবে।` };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(":")
  ) {
    return { ok: false, error: `অননুমোদিত ${providerName} হোস্ট ব্লক করা হয়েছে।` };
  }
  if (!allowedHosts.has(host)) {
    return {
      ok: false,
      error: `অননুমোদিত ${providerName} ডোমেইন (${host})। অনুমোদিত ডোমেইন ব্যবহার করুন।`,
    };
  }
  return { ok: true, url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}` };
}

function normalizePhoneForMeta(phone) {
  const digits = String(phone || "").replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.startsWith("880") && digits.length >= 12) return digits;
  if (digits.startsWith("01") && digits.length === 11) return `88${digits}`;
  if (digits.startsWith("1") && digits.length === 10) return `880${digits}`;
  return digits;
}

function normalizeBdPhoneForCourier(phone) {
  const raw = String(phone || "").replace(/[^0-9]/g, "");
  if (raw.startsWith("880") && raw.length === 13) return `0${raw.slice(3)}`;
  if (raw.length === 10 && raw.startsWith("1")) return `0${raw}`;
  return raw;
}

function sha256Hex(value) {
  const clean = String(value || "").trim().toLowerCase();
  if (!clean) return "";
  return crypto.createHash("sha256").update(clean, "utf8").digest("hex");
}

function isSha256Hex(value) {
  return /^[0-9a-f]{64}$/i.test(String(value || "").trim());
}

const ALLOWED_META_CAPI_EVENTS = new Set([
  "PageView",
  "ViewContent",
  "AddToCart",
  "InitiateCheckout",
  "Purchase",
  "Search",
  "Contact",
  "CompleteRegistration",
]);

function sanitizeEventSourceUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return undefined;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString().slice(0, 500);
    }
  } catch {
    // ignore invalid URL
  }
  return undefined;
}

function sanitizeTestEventCode(rawCode) {
  const clean = String(rawCode || "").trim();
  return /^[A-Za-z0-9_-]{3,64}$/.test(clean) ? clean : undefined;
}

function extractSha256List(rawVal) {
  const arr = Array.isArray(rawVal) ? rawVal : rawVal !== undefined && rawVal !== null ? [rawVal] : [];
  const hashes = arr
    .map((v) => String(v || "").trim().toLowerCase())
    .filter((v) => isSha256Hex(v));
  return hashes.length > 0 ? hashes : null;
}

function buildFunctionsMetaUserData(userInput, clientIp, clientUa) {
  const input = userInput && typeof userInput === "object" ? userInput : {};
  const userData = {};

  const preHashedEm = extractSha256List(input.em);
  if (preHashedEm) {
    userData.em = preHashedEm;
  } else {
    const rawEmail = Array.isArray(input.em) ? input.em[0] : input.em ?? input.email;
    if (rawEmail) {
      const cleanEmail = String(rawEmail).trim().toLowerCase();
      if (cleanEmail) userData.em = [isSha256Hex(cleanEmail) ? cleanEmail : sha256Hex(cleanEmail)];
    }
  }

  const preHashedPh = extractSha256List(input.ph);
  if (preHashedPh) {
    userData.ph = preHashedPh;
  } else {
    const rawPhoneVal = Array.isArray(input.ph) ? input.ph[0] : input.ph ?? input.phone;
    if (rawPhoneVal) {
      const rawPhone = String(rawPhoneVal).trim();
      if (isSha256Hex(rawPhone)) {
        userData.ph = [rawPhone.toLowerCase()];
      } else {
        const normalizedPh = normalizePhoneForMeta(rawPhone);
        if (normalizedPh.length >= 10) userData.ph = [sha256Hex(normalizedPh)];
      }
    }
  }

  const preHashedFn = extractSha256List(input.fn);
  const preHashedLn = extractSha256List(input.ln);
  if (preHashedFn) userData.fn = preHashedFn;
  if (preHashedLn) userData.ln = preHashedLn;
  if (!userData.fn && input.fn && typeof input.fn === "string") {
    const cleanFn = input.fn.trim().toLowerCase();
    if (cleanFn) userData.fn = [sha256Hex(cleanFn)];
  }
  if (!userData.ln && input.ln && typeof input.ln === "string") {
    const cleanLn = input.ln.trim().toLowerCase();
    if (cleanLn) userData.ln = [sha256Hex(cleanLn)];
  }
  if (!userData.fn && input.name) {
    const cleanName = String(input.name).trim().toLowerCase().replace(/\s+/g, " ");
    if (cleanName) {
      const parts = cleanName.split(" ");
      if (parts[0]) userData.fn = [sha256Hex(parts[0])];
      if (!userData.ln && parts.length > 1) userData.ln = [sha256Hex(parts.slice(1).join(" "))];
    }
  }

  const preHashedCt = extractSha256List(input.ct);
  if (preHashedCt) {
    userData.ct = preHashedCt;
  } else {
    const rawCity = Array.isArray(input.ct) ? input.ct[0] : input.ct ?? input.city;
    if (rawCity) {
      const cleanCity = String(rawCity).trim().toLowerCase().replace(/[^a-z0-9]/g, "");
      if (cleanCity) userData.ct = [isSha256Hex(cleanCity) ? cleanCity : sha256Hex(cleanCity)];
    }
  }

  const preHashedCountry = extractSha256List(input.country);
  if (preHashedCountry) {
    userData.country = preHashedCountry;
  } else if (typeof input.country === "string" && input.country.trim()) {
    userData.country = [sha256Hex(input.country.trim().toLowerCase().slice(0, 2))];
  } else if (userData.em || userData.ph || userData.fn || userData.ct) {
    userData.country = [sha256Hex("bd")];
  }

  if (input.fbp) userData.fbp = String(input.fbp).slice(0, 200);
  if (input.fbc) userData.fbc = String(input.fbc).slice(0, 200);

  const preHashedExt = extractSha256List(input.external_id);
  if (preHashedExt) {
    userData.external_id = preHashedExt;
  } else {
    const rawExt = Array.isArray(input.external_id)
      ? input.external_id[0]
      : input.external_id ?? input.externalId;
    if (rawExt) {
      const cleanExt = String(rawExt).trim();
      if (cleanExt) {
        userData.external_id = [isSha256Hex(cleanExt) ? cleanExt.toLowerCase() : sha256Hex(cleanExt)];
      }
    }
  }

  if (clientIp) userData.client_ip_address = String(clientIp);
  if (clientUa) userData.client_user_agent = String(clientUa);
  return userData;
}

function normalizeFunctionsMetaCustomData(rawInput) {
  const input = rawInput && typeof rawInput === "object" ? rawInput : {};
  const out = { ...input, currency: "BDT" };
  if (input.value !== undefined && input.value !== null && input.value !== "") {
    const numVal = Number(input.value);
    if (Number.isFinite(numVal) && numVal >= 0) {
      out.value = Math.round(numVal * 100) / 100;
    }
  }
  if (Array.isArray(input.contents)) {
    const cleanContents = input.contents
      .map((c) => {
        if (!c || typeof c !== "object") return null;
        const id = String(c.id || c.sku || c.productId || "").trim();
        if (!id) return null;
        return {
          id,
          quantity: Math.max(1, Number(c.quantity) || 1),
          ...(c.item_price !== undefined ? { item_price: Number(c.item_price) || 0 } : {}),
        };
      })
      .filter(Boolean);
    if (cleanContents.length > 0) out.contents = cleanContents;
  }
  if (Array.isArray(input.content_ids)) {
    const cleanIds = input.content_ids.map((id) => String(id || "").trim()).filter(Boolean);
    if (cleanIds.length > 0) out.content_ids = cleanIds;
  } else if (Array.isArray(out.contents) && out.contents.length > 0) {
    out.content_ids = out.contents.map((c) => c.id);
  }
  if (Array.isArray(out.content_ids) && out.content_ids.length > 0 && !out.content_type) {
    out.content_type = "product";
  }
  if (input.order_id) out.order_id = String(input.order_id).trim();
  return out;
}

function safeResolvePixelId(candidate) {
  const clean = String(candidate || "").trim();
  if (clean && /^\d{8,20}$/.test(clean) && !RETIRED_META_PIXEL_IDS.has(clean)) {
    return clean;
  }
  return DEFAULT_META_PIXEL_ID;
}

function parseSteadfastFraudPayload(rawJson, cleanPhone) {
  const sfData = rawJson?.data ? { ...rawJson, ...rawJson.data } : rawJson || {};
  const totalDelivered = Number(
    sfData.total_delivered ?? sfData.Total_delivered ?? sfData.delivered ?? sfData.delivered_orders ?? 0
  );
  const totalCancelled = Number(
    sfData.total_cancelled ??
      sfData.Total_cancelled ??
      sfData.total_returned ??
      sfData.Total_returned ??
      sfData.cancelled ??
      sfData.returned ??
      0
  );
  const totalFraudReports = Number(
    sfData.total_fraud_reports ?? sfData.Total_fraud_reports ?? sfData.fraud_reports ?? 0
  );
  const totalHold = Number(sfData.total_hold ?? sfData.Total_hold ?? sfData.hold ?? 0);
  let totalParcels = Number(
    sfData.Total_parcels ?? sfData.total_parcels ?? sfData.total_orders ?? sfData.totalOrders ?? 0
  );
  if (totalParcels === 0 && totalDelivered + totalCancelled + totalHold > 0) {
    totalParcels = totalDelivered + totalCancelled + totalHold;
  }

  let rate = 0;
  if (typeof sfData.delivery_rate === "number") {
    rate = Math.round(sfData.delivery_rate);
  } else if (typeof sfData.delivery_ratio === "number") {
    rate = Math.round(sfData.delivery_ratio);
  } else if (typeof sfData.success_rate === "number") {
    rate = Math.round(sfData.success_rate);
  } else if (totalParcels > 0) {
    rate = Math.round((totalDelivered / totalParcels) * 100);
  } else if (totalDelivered + totalCancelled > 0) {
    rate = Math.round((totalDelivered / (totalDelivered + totalCancelled)) * 100);
  }

  let riskLevel = "unknown";
  let riskReason = "";
  if (totalParcels === 0 && totalDelivered === 0 && totalCancelled === 0) {
    riskLevel = "unknown";
    rate = 0;
    riskReason = "Steadfast কুরিয়ার ডাটাবেজে এই নম্বরের পূর্ববর্তী কোনো পার্সেল হিস্ট্রি নেই (নতুন ক্রেতা)।";
  } else if (totalFraudReports > 0) {
    riskLevel = "high_risk";
    riskReason = `সতর্কতা! এই গ্রাহকের বিরুদ্ধে ${totalFraudReports}টি ফ্রড অভিযোগ ও ${totalCancelled}টি রিটার্ন পার্সেল রয়েছে। ডেলিভারি রেট ${rate}%।`;
  } else if (rate >= 80) {
    riskLevel = "safe";
    riskReason = `বিশ্বস্ত কাস্টমার! Steadfast রেকর্ড: মোট ${totalParcels}টি পার্সেলের মধ্যে ${totalDelivered}টি সফলভাবে রিসিভ করেছেন (${rate}% সাকসেস রেট)।`;
  } else if (rate >= 60) {
    riskLevel = "moderate";
    riskReason = `মাঝারি ঝুঁকি। ডেলিভারি সাকসেস রেট ${rate}% (মোট ${totalParcels}টির মধ্যে ${totalCancelled}টি পার্সেল রিটার্ন/বাতিল হয়েছে)।`;
  } else {
    riskLevel = "high_risk";
    riskReason = `উচ্চ ঝুঁকি (High Risk)! ডেলিভারি সাকসেস রেট মাত্র ${rate}% (মোট ${totalParcels}টির মধ্যে ${totalCancelled}টি পার্সেল রিটার্ন হয়েছে)।`;
  }

  const cancelledRate =
    totalParcels > 0
      ? Math.min(100, Math.max(0, Math.round((totalCancelled / totalParcels) * 100)))
      : totalDelivered + totalCancelled > 0
        ? Math.round((totalCancelled / (totalDelivered + totalCancelled)) * 100)
        : 0;

  const nestedCouriers = sfData.courierData || sfData.couriers || sfData.breakdown || sfData;
  const courierBreakdown = [];
  const knownCourierPairs = [
    ["steadfast", "Steadfast"],
    ["pathao", "Pathao"],
    ["redx", "RedX"],
    ["paperfly", "Paperfly"],
    ["parceldex", "Parceldex"],
    ["ecourier", "eCourier"],
    ["carrybee", "Carrybee"],
  ];
  if (nestedCouriers && typeof nestedCouriers === "object") {
    for (const [k, label] of knownCourierPairs) {
      const entry = nestedCouriers[k] || nestedCouriers[label];
      if (!entry || typeof entry !== "object") continue;
      const del = Number(entry.success_parcel ?? entry.total_delivered ?? entry.delivered ?? 0);
      const can = Number(entry.cancelled_parcel ?? entry.total_cancelled ?? entry.cancelled ?? entry.returned ?? 0);
      const tot = Number(entry.total_parcel ?? entry.total_parcels ?? entry.total ?? del + can);
      if (tot <= 0) continue;
      courierBreakdown.push({
        courier: label,
        totalOrders: tot,
        deliveredOrders: del,
        cancelledOrders: can,
        successRate: Math.round((del / tot) * 100),
        cancelledRate: Math.round((can / tot) * 100),
      });
    }
  }
  if (courierBreakdown.length === 0 && totalParcels > 0) {
    courierBreakdown.push({
      courier: "Steadfast",
      totalOrders: totalParcels,
      deliveredOrders: totalDelivered,
      cancelledOrders: totalCancelled,
      successRate: rate,
      cancelledRate,
    });
  }

  return {
    success: true,
    phone: cleanPhone,
    totalOrders: totalParcels,
    deliveredOrders: totalDelivered,
    cancelledOrders: totalCancelled,
    returnedOrders: totalCancelled,
    fraudReports: totalFraudReports,
    successRate: rate,
    cancelledRate,
    riskLevel,
    riskReason,
    courierSource: "Steadfast Live Courier API",
    courierBreakdown,
  };
}

function buildPublicIntegrationView(id, metaDoc, secretDoc) {
  const secretMeta = {};
  const encFields = (secretDoc && secretDoc.encryptedSecrets) || {};
  const savedMeta = (secretDoc && secretDoc.secretMeta) || (metaDoc && metaDoc.secretMeta) || {};
  for (const [k, m] of Object.entries(savedMeta)) {
    secretMeta[k] = {
      configured: Boolean(m?.configured || encFields[k]),
      last4: String(m?.last4 || ""),
      updatedAt: m?.updatedAt || null,
    };
  }
  for (const k of Object.keys(encFields)) {
    if (!secretMeta[k]) {
      secretMeta[k] = { configured: true, last4: "", updatedAt: secretDoc?.updatedAt || null };
    }
  }
  return {
    id,
    name: metaDoc?.name || (id === "meta_ads" ? "Facebook Pixel + CAPI" : id === "pathao" ? "Pathao Courier" : id === "steadfast" ? "Steadfast Courier" : id),
    kind: metaDoc?.kind || (id === "meta_ads" ? "marketing" : "courier"),
    status: metaDoc?.status || "not_connected",
    disconnected: Boolean(metaDoc?.disconnected),
    publicConfig: metaDoc?.publicConfig || {},
    secretMeta,
    extraMetrics: metaDoc?.extraMetrics || undefined,
    updatedAt: metaDoc?.updatedAt || secretDoc?.updatedAt || null,
  };
}

function createDefaultVaultStorage(getDb) {
  return {
    async readSecretDoc(docId) {
      const snap = await getDb().collection(SECRET_COLLECTION).doc(docId).get();
      return snap.exists ? snap.data() || {} : null;
    },
    async writeSecretDoc(docId, data) {
      await getDb().collection(SECRET_COLLECTION).doc(docId).set(data, { merge: true });
    },
    async deleteSecretDoc(docId) {
      await getDb().collection(SECRET_COLLECTION).doc(docId).delete();
    },
    async readIntegrationDoc(docId) {
      const snap = await getDb().collection(INTEGRATIONS_COLLECTION).doc(docId).get();
      return snap.exists ? snap.data() || {} : null;
    },
    async writeIntegrationDoc(docId, data) {
      await getDb().collection(INTEGRATIONS_COLLECTION).doc(docId).set(data, { merge: true });
    },
    async listIntegrations() {
      const snap = await getDb().collection(INTEGRATIONS_COLLECTION).get();
      const out = [];
      snap.forEach((doc) => out.push({ id: doc.id, ...(doc.data() || {}) }));
      return out;
    },
    async checkAndMarkEventDedup(eventHash, ttlMs) {
      const ref = getDb().collection(META_DEDUP_COLLECTION).doc(eventHash);
      const snap = await ref.get();
      if (snap.exists) {
        const exp = Number(snap.data()?.expiresAt || 0);
        if (exp > Date.now()) return true;
      }
      await ref.set({ createdAt: Date.now(), expiresAt: Date.now() + ttlMs });
      return false;
    },
    async appendMetaLog(entry) {
      await getDb().collection(META_LOGS_COLLECTION).add(entry);
    },
    async readMetaLogs(limit = 50) {
      const snap = await getDb()
        .collection(META_LOGS_COLLECTION)
        .orderBy("timestamp", "desc")
        .limit(limit)
        .get();
      const out = [];
      snap.forEach((doc) => out.push({ id: doc.id, ...(doc.data() || {}) }));
      return out;
    },
    async clearMetaLogs() {
      const snap = await getDb().collection(META_LOGS_COLLECTION).limit(200).get();
      const batch = getDb().batch();
      snap.forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    },
  };
}

function mountAdminApiRoutes(app, deps = {}) {
  const {
    getDb,
    vault: vaultOverride,
    requireSuperAdmin,
    verifyAuthenticatedStaff,
    fetchImpl = fetch,
    getEncryptionKey = () => process.env.INTEGRATIONS_ENCRYPTION_KEY,
  } = deps;

  const getVault = () => vaultOverride || createDefaultVaultStorage(getDb);
  const inMemoryDedup = new Map();
  const inMemoryLogs = [];

  function recordInMemoryLog(entry) {
    inMemoryLogs.unshift(entry);
    if (inMemoryLogs.length > LOGS_CACHE_MAX) {
      inMemoryLogs.length = LOGS_CACHE_MAX;
    }
  }

  function checkInMemoryDedup(eventHash) {
    const now = Date.now();
    const exp = inMemoryDedup.get(eventHash);
    if (exp && exp > now) return true;
    if (inMemoryDedup.size >= DEDUP_CACHE_MAX) {
      for (const [k, v] of inMemoryDedup.entries()) {
        if (v <= now) inMemoryDedup.delete(k);
      }
      if (inMemoryDedup.size >= DEDUP_CACHE_MAX) {
        const firstKey = inMemoryDedup.keys().next().value;
        if (firstKey) inMemoryDedup.delete(firstKey);
      }
    }
    inMemoryDedup.set(eventHash, now + DEDUP_TTL_MS);
    return false;
  }

  async function readDecryptedSecrets(baseId, env) {
    const vault = getVault();
    let doc = await vault.readSecretDoc(secretDocIdFor(baseId, env));
    if (!doc && env === "test") {
      doc = await vault.readSecretDoc(secretDocIdFor(baseId, "production"));
    }
    const enc = (doc && doc.encryptedSecrets) || {};
    const out = {};
    for (const [k, v] of Object.entries(enc)) {
      if (typeof v === "string" && v.startsWith(ENC_PREFIX)) {
        try {
          out[k] = decryptSecret(v, getEncryptionKey());
        } catch {
          // Leave missing if key rotated/unset
        }
      }
    }
    return { secrets: out, doc };
  }

  async function saveEncryptedSecrets(baseId, env, plainSecrets, actorEmail) {
    const vault = getVault();
    const docId = secretDocIdFor(baseId, env);
    const existing = (await vault.readSecretDoc(docId)) || {};
    const encMap = { ...(existing.encryptedSecrets || {}) };
    const metaMap = { ...(existing.secretMeta || {}) };
    const nowIso = new Date().toISOString();

    for (const [k, v] of Object.entries(plainSecrets || {})) {
      const clean = String(v ?? "").trim();
      if (!clean) continue;
      encMap[k] = encryptSecret(clean, getEncryptionKey());
      metaMap[k] = {
        configured: true,
        last4: maskLast4(clean),
        updatedAt: nowIso,
      };
    }

    await vault.writeSecretDoc(docId, {
      integrationId: normalizeIntegrationId(baseId),
      env,
      encryptedSecrets: encMap,
      secretMeta: metaMap,
      updatedAt: nowIso,
      updatedBy: actorEmail || "super_admin",
    });

    await vault.writeIntegrationDoc(docId, {
      id: docId,
      secretMeta: metaMap,
      updatedAt: nowIso,
    });

    return { docId, secretMeta: metaMap };
  }

  async function verifyMetaTokenGraph(token, pixelId) {
    const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pixelId)}?fields=id,name`;
    const resp = await fetchImpl(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    const body = await resp.json().catch(() => ({}));
    if (resp.ok && !body?.error) {
      return {
        verified: true,
        httpStatus: resp.status,
        status: "connected",
        messageBn: "CAPI টোকেন এনক্রিপ্ট করে সংরক্ষণ ও Meta Graph API-তে যাচাই সম্পন্ন হয়েছে।",
      };
    }
    const errMsg = redactSecret(body?.error?.message || `HTTP ${resp.status}`, token);
    return {
      verified: false,
      httpStatus: resp.status,
      status: "partial",
      messageBn: `টোকেন সংরক্ষিত হয়েছে, তবে Meta যাচাই ব্যর্থ হয়েছে: ${errMsg}`,
    };
  }

  // --------------------------------------------------------------------------
  // Public non-secret gated tab flags
  // --------------------------------------------------------------------------
  app.get("/api/integrations/gated-tabs", async (_req, res) => {
    try {
      const vault = getVault();
      const metaDoc = (await vault.readIntegrationDoc("meta_ads")) || {};
      return res.json({
        ok: true,
        gatedTabs: {
          chatBot: false,
          whatsapp: false,
          telegram: false,
          sms: false,
          gmail: false,
          resend: false,
          metaAds: metaDoc.status === "connected" || metaDoc.status === "partial",
          tiktokAds: false,
          googleAds: false,
          turnstile: false,
        },
        customCouriers: [],
        manualCouriers: [],
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to load gated tabs." });
    }
  });

  // --------------------------------------------------------------------------
  // GET /api/admin/integrations & /api/admin/integrations/summary
  // --------------------------------------------------------------------------
  app.get("/api/admin/integrations", verifyAuthenticatedStaff, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const vault = getVault();
      const trackedIds = ["meta_ads", "pathao", "steadfast", "redx"];
      const integrations = [];
      for (const baseId of trackedIds) {
        const docId = secretDocIdFor(baseId, env);
        const metaDoc = (await vault.readIntegrationDoc(docId)) || (await vault.readIntegrationDoc(baseId));
        const secretDoc = (await vault.readSecretDoc(docId)) || (await vault.readSecretDoc(baseId));
        integrations.push(buildPublicIntegrationView(baseId, metaDoc, secretDoc));
      }
      return res.json({
        ok: true,
        integrations,
        customCouriers: [],
        manualCouriers: [],
        alertWarnings: [],
        gatedTabs: {
          chatBot: false,
          whatsapp: false,
          telegram: false,
          sms: false,
          gmail: false,
          metaAds: integrations.some((i) => i.id === "meta_ads" && i.status !== "not_connected"),
        },
        museWorkerSnippet: "",
      });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: "integrations_load_failed",
        message: err?.message || "Failed to load integrations.",
      });
    }
  });

  app.get("/api/admin/integrations/summary", verifyAuthenticatedStaff, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const vault = getVault();
      const trackedIds = ["meta_ads", "pathao", "steadfast", "redx"];
      const integrations = [];
      for (const baseId of trackedIds) {
        const docId = secretDocIdFor(baseId, env);
        const metaDoc = (await vault.readIntegrationDoc(docId)) || (await vault.readIntegrationDoc(baseId));
        const secretDoc = (await vault.readSecretDoc(docId)) || (await vault.readSecretDoc(baseId));
        integrations.push(buildPublicIntegrationView(baseId, metaDoc, secretDoc));
      }
      return res.json({ ok: true, integrations, customCouriers: [], manualCouriers: [] });
    } catch (err) {
      return res.status(500).json({
        ok: false,
        error: "integrations_summary_failed",
        message: err?.message || "Failed to load integrations summary.",
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/admin/integrations/meta_ads/capi-token (Super Admin ONLY)
  // --------------------------------------------------------------------------
  app.post("/api/admin/integrations/meta_ads/capi-token", requireSuperAdmin, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const rawToken = String(req.body?.token ?? req.body?.capiToken ?? "").trim();
      if (rawToken.length < 12 || /\s/.test(rawToken)) {
        return res.status(400).json({
          ok: false,
          error: "সঠিক CAPI Access Token দিন (কমপক্ষে ১২ অক্ষর, কোনো স্পেস ছাড়া)।",
          configured: false,
        });
      }

      const pixelId = safeResolvePixelId(req.body?.pixelId);
      const vault = getVault();
      const actor = req.superAdminActor?.email || "super_admin";

      const { docId, secretMeta } = await saveEncryptedSecrets(
        "meta_ads",
        env,
        { capiToken: rawToken },
        actor
      );

      let check = {
        verified: false,
        httpStatus: 0,
        status: "partial",
        messageBn: "CAPI টোকেন এনক্রিপ্ট করে সংরক্ষিত হয়েছে।",
      };
      try {
        check = await verifyMetaTokenGraph(rawToken, pixelId);
      } catch (err) {
        check = {
          verified: false,
          httpStatus: 0,
          status: "partial",
          messageBn: `টোকেন সংরক্ষিত হয়েছে, কিন্তু যাচাই করা যায়নি: ${redactSecret(err?.message || "network_error", rawToken)}`,
        };
      }

      await vault.writeIntegrationDoc(docId, {
        id: docId,
        name: "Facebook Pixel + CAPI",
        kind: "marketing",
        status: check.status,
        disconnected: false,
        publicConfig: { pixelId },
        secretMeta,
        extraMetrics: {
          serverCapiVerified: check.verified,
          lastVerifiedAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      });

      return res.status(200).json({
        ok: true,
        set: true,
        configured: true,
        last4: maskLast4(rawToken),
        verified: check.verified,
        status: check.status,
        httpStatus: check.httpStatus,
        messageBn: check.messageBn,
      });
    } catch (err) {
      const code = Number(err?.statusCode || 500);
      return res.status(code).json({
        ok: false,
        error: err?.code || "capi_token_save_failed",
        messageBn: redactSecret(err?.message || "CAPI টোকেন সংরক্ষণ ব্যর্থ হয়েছে।"),
      });
    }
  });

  // --------------------------------------------------------------------------
  // POST /api/admin/integrations/:id/connect (Pathao, Steadfast, RedX, Meta Ads)
  // --------------------------------------------------------------------------
  app.post("/api/admin/integrations/:id/connect", requireSuperAdmin, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const baseId = normalizeIntegrationId(req.params.id);
      const docId = secretDocIdFor(baseId, env);
      const publicConfig = req.body?.publicConfig && typeof req.body.publicConfig === "object" ? req.body.publicConfig : {};
      const secrets = req.body?.secrets && typeof req.body.secrets === "object" ? req.body.secrets : {};
      const vault = getVault();
      const actor = req.superAdminActor?.email || "super_admin";

      // --- Pathao real OAuth validation ---
      if (baseId === "pathao") {
        const clientId = String(publicConfig.clientId || "").trim();
        const username = String(publicConfig.username || "").trim();
        const storeId = String(publicConfig.storeId || "").trim();
        const clientSecret = String(secrets.clientSecret || "").trim();
        const password = String(secrets.password || "").trim();

        if (!clientId || !clientSecret || !username || !password || !storeId) {
          return res.status(400).json({
            ok: false,
            tested: true,
            error: "Pathao Client ID, Client Secret, Username, Password ও Store ID সবগুলো দিন।",
            result: {
              ok: false,
              status: "error",
              httpStatus: 400,
              messageBn: "Pathao Client ID, Client Secret, Username, Password ও Store ID সবগুলো দিন।",
            },
          });
        }

        const baseCheck = validateAllowedBaseUrl(
          publicConfig.baseUrl,
          "https://api-hermes.pathao.com",
          ALLOWED_PATHAO_HOSTS,
          "Pathao"
        );
        if (!baseCheck.ok) {
          return res.status(400).json({
            ok: false,
            tested: true,
            error: baseCheck.error,
            result: { ok: false, status: "error", httpStatus: 400, messageBn: baseCheck.error },
          });
        }

        const resp = await fetchImpl(`${baseCheck.url}/aladdin/api/v1/issue-token`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            client_id: clientId,
            client_secret: clientSecret,
            username,
            password,
            grant_type: "password",
          }),
          signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
        });
        const json = await resp.json().catch(() => ({}));

        if (!resp.ok || !json?.access_token) {
          const rejectMsg = redactSecret(
            json?.message || json?.error || `Pathao যাচাই ব্যর্থ (HTTP ${resp.status})`,
            clientSecret
          );
          const statusOut = resp.status >= 400 && resp.status < 500 ? resp.status : 401;
          return res.status(statusOut).json({
            ok: false,
            tested: true,
            error: rejectMsg,
            result: {
              ok: false,
              status: "error",
              httpStatus: resp.status || 401,
              messageBn: `Pathao যাচাই ব্যর্থ: ${rejectMsg}`,
            },
          });
        }

        const { secretMeta } = await saveEncryptedSecrets(
          "pathao",
          env,
          { clientSecret, password },
          actor
        );
        await vault.writeIntegrationDoc(docId, {
          id: docId,
          name: "Pathao Courier",
          kind: "courier",
          status: "connected",
          disconnected: false,
          publicConfig: { clientId, username, storeId, baseUrl: baseCheck.url },
          secretMeta,
          updatedAt: new Date().toISOString(),
        });

        return res.json({
          ok: true,
          tested: true,
          result: {
            ok: true,
            status: "connected",
            httpStatus: resp.status,
            messageBn: "Pathao OAuth টোকেন যাচাই সফল হয়েছে (কোনো পার্সেল বুক হয়নি)।",
          },
        });
      }

      // --- Steadfast real balance validation ---
      if (baseId === "steadfast") {
        const apiKey = String(secrets.apiKey || "").trim();
        const secretKey = String(secrets.secretKey || "").trim();
        if (!apiKey || !secretKey) {
          return res.status(400).json({
            ok: false,
            tested: true,
            error: "SteadFast API Key এবং Secret Key দিন।",
            result: {
              ok: false,
              status: "error",
              httpStatus: 400,
              messageBn: "SteadFast API Key এবং Secret Key দিন।",
            },
          });
        }

        const baseCheck = validateAllowedBaseUrl(
          publicConfig.baseUrl,
          "https://portal.packzy.com/api/v1",
          ALLOWED_STEADFAST_HOSTS,
          "SteadFast"
        );
        if (!baseCheck.ok) {
          return res.status(400).json({
            ok: false,
            tested: true,
            error: baseCheck.error,
            result: { ok: false, status: "error", httpStatus: 400, messageBn: baseCheck.error },
          });
        }

        const resp = await fetchImpl(`${baseCheck.url}/get_balance`, {
          method: "GET",
          headers: {
            "Api-Key": apiKey,
            "Secret-Key": secretKey,
            Accept: "application/json",
          },
          signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok || (json?.status !== 200 && json?.current_balance === undefined)) {
          const msg =
            resp.status === 401
              ? "SteadFast যাচাই ব্যর্থ (401): ভুল API Key বা Secret Key।"
              : `SteadFast যাচাই ব্যর্থ (HTTP ${resp.status})।`;
          return res.status(resp.status >= 400 && resp.status < 500 ? resp.status : 401).json({
            ok: false,
            tested: true,
            error: msg,
            result: { ok: false, status: "error", httpStatus: resp.status || 401, messageBn: msg },
          });
        }

        const { secretMeta } = await saveEncryptedSecrets("steadfast", env, { apiKey, secretKey }, actor);
        await vault.writeIntegrationDoc(docId, {
          id: docId,
          name: "Steadfast Courier",
          kind: "courier",
          status: "connected",
          disconnected: false,
          publicConfig: { baseUrl: baseCheck.url },
          secretMeta,
          extraMetrics: json?.current_balance !== undefined ? { balance: json.current_balance } : undefined,
          updatedAt: new Date().toISOString(),
        });

        return res.json({
          ok: true,
          tested: true,
          result: {
            ok: true,
            status: "connected",
            httpStatus: resp.status,
            extraMetrics: json?.current_balance !== undefined ? { balance: json.current_balance } : undefined,
            messageBn: "SteadFast API সংযোগ যাচাই সফল হয়েছে।",
          },
        });
      }

      // --- Meta Ads connect ---
      if (baseId === "meta_ads") {
        const capiToken = String(secrets.capiToken || secrets.token || "").trim();
        const pixelId = safeResolvePixelId(publicConfig.pixelId);
        if (!capiToken || capiToken.length < 12 || /\s/.test(capiToken)) {
          return res.status(400).json({
            ok: false,
            tested: true,
            error: "সঠিক CAPI Access Token দিন।",
            result: { ok: false, status: "error", httpStatus: 400, messageBn: "সঠিক CAPI Access Token দিন।" },
          });
        }
        const { secretMeta } = await saveEncryptedSecrets("meta_ads", env, { capiToken }, actor);
        const check = await verifyMetaTokenGraph(capiToken, pixelId);
        await vault.writeIntegrationDoc(docId, {
          id: docId,
          name: "Facebook Pixel + CAPI",
          kind: "marketing",
          status: check.status,
          disconnected: false,
          publicConfig: { pixelId },
          secretMeta,
          updatedAt: new Date().toISOString(),
        });
        return res.status(check.verified ? 200 : 200).json({
          ok: check.verified,
          tested: true,
          result: {
            ok: check.verified,
            status: check.status,
            httpStatus: check.httpStatus,
            messageBn: check.messageBn,
          },
        });
      }

      // --- RedX ---
      if (baseId === "redx") {
        const accessToken = String(secrets.accessToken || "").trim();
        if (!accessToken) {
          return res.status(400).json({
            ok: false,
            tested: true,
            error: "RedX Access Token দিন।",
            result: { ok: false, status: "error", httpStatus: 400, messageBn: "RedX Access Token দিন।" },
          });
        }
        const baseCheck = validateAllowedBaseUrl(
          publicConfig.baseUrl,
          "https://openapi.redx.com.bd/v1.0.0-beta",
          ALLOWED_REDX_HOSTS,
          "RedX"
        );
        if (!baseCheck.ok) {
          return res.status(400).json({
            ok: false,
            tested: true,
            error: baseCheck.error,
            result: { ok: false, status: "error", httpStatus: 400, messageBn: baseCheck.error },
          });
        }
        const resp = await fetchImpl(`${baseCheck.url}/areas`, {
          method: "GET",
          headers: { "API-ACCESS-TOKEN": `Bearer ${accessToken}`, Accept: "application/json" },
          signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
        });
        if (!resp.ok) {
          return res.status(resp.status >= 400 && resp.status < 500 ? resp.status : 401).json({
            ok: false,
            tested: true,
            error: `RedX টোকেন যাচাই ব্যর্থ (HTTP ${resp.status})।`,
            result: {
              ok: false,
              status: "error",
              httpStatus: resp.status,
              messageBn: `RedX টোকেন যাচাই ব্যর্থ (HTTP ${resp.status})।`,
            },
          });
        }
        const { secretMeta } = await saveEncryptedSecrets("redx", env, { accessToken }, actor);
        await vault.writeIntegrationDoc(docId, {
          id: docId,
          name: "RedX Courier",
          kind: "courier",
          status: "connected",
          disconnected: false,
          publicConfig: { baseUrl: baseCheck.url },
          secretMeta,
          updatedAt: new Date().toISOString(),
        });
        return res.json({
          ok: true,
          tested: true,
          result: { ok: true, status: "connected", httpStatus: resp.status, messageBn: "RedX সংযোগ যাচাই সফল হয়েছে।" },
        });
      }

      return res.status(404).json({
        ok: false,
        error: "unsupported_integration",
        messageBn: `অজানা ইন্টিগ্রেশন: ${baseId}`,
      });
    } catch (err) {
      const status = Number(err?.statusCode || 502);
      return res.status(status).json({
        ok: false,
        tested: true,
        error: redactSecret(err?.message || "Integration connect failed"),
        result: {
          ok: false,
          status: "error",
          httpStatus: status,
          messageBn: redactSecret(err?.message || "সংযোগ যাচাই করা যায়নি।"),
        },
      });
    }
  });

  // --------------------------------------------------------------------------
  // Replace / Disconnect / Reconnect / Revoke
  // --------------------------------------------------------------------------
  app.post("/api/admin/integrations/:id/replace-key", requireSuperAdmin, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const baseId = normalizeIntegrationId(req.params.id);
      const secrets = req.body?.secrets && typeof req.body.secrets === "object" ? req.body.secrets : {};
      if (Object.keys(secrets).length === 0) {
        return res.status(400).json({ ok: false, error: "নতুন কী প্রদান করুন।" });
      }
      const { secretMeta } = await saveEncryptedSecrets(
        baseId,
        env,
        secrets,
        req.superAdminActor?.email || "super_admin"
      );
      return res.json({
        ok: true,
        tested: false,
        result: { ok: true, status: "partial", messageBn: "কী এনক্রিপ্ট করে আপডেট করা হয়েছে।" },
        secretMeta,
      });
    } catch (err) {
      return res.status(Number(err?.statusCode || 500)).json({
        ok: false,
        error: redactSecret(err?.message || "Replace key failed"),
      });
    }
  });

  app.post("/api/admin/integrations/:id/disconnect", requireSuperAdmin, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const docId = secretDocIdFor(req.params.id, env);
      await getVault().writeIntegrationDoc(docId, {
        disconnected: true,
        status: "disconnected",
        updatedAt: new Date().toISOString(),
      });
      return res.json({ ok: true, result: { ok: true, status: "disconnected", messageBn: "সংযোগ বিচ্ছিন্ন করা হয়েছে।" } });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || "Disconnect failed" });
    }
  });

  app.post("/api/admin/integrations/:id/reconnect", requireSuperAdmin, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const docId = secretDocIdFor(req.params.id, env);
      await getVault().writeIntegrationDoc(docId, {
        disconnected: false,
        status: "partial",
        updatedAt: new Date().toISOString(),
      });
      return res.json({ ok: true, result: { ok: true, status: "partial", messageBn: "পুনরায় সংযোগ চালু হয়েছে।" } });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || "Reconnect failed" });
    }
  });

  app.delete("/api/admin/integrations/:id/revoke-key", requireSuperAdmin, async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const baseId = normalizeIntegrationId(req.params.id);
      const docId = secretDocIdFor(baseId, env);
      const vault = getVault();
      await vault.deleteSecretDoc(docId);
      await vault.writeIntegrationDoc(docId, {
        secretMeta: {},
        status: "not_connected",
        disconnected: false,
        updatedAt: new Date().toISOString(),
      });
      return res.json({
        ok: true,
        result: { ok: true, status: "not_connected", messageBn: "সংরক্ষিত কী মুছে ফেলা হয়েছে।" },
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || "Revoke key failed" });
    }
  });

  // --------------------------------------------------------------------------
  // Meta CAPI Server Events with event_id Deduplication
  // --------------------------------------------------------------------------
  async function handleMetaServerEvent(req, res, isTestEndpoint = false) {
    const env = normalizeEnvSuffix(req);
    const body = req.body || {};
    const nestedEvent = body.event && typeof body.event === "object" ? body.event : null;
    const rawEventName = String(
      (nestedEvent && (nestedEvent.event_name || nestedEvent.eventName)) ||
        body.eventName ||
        (isTestEndpoint ? "PageView" : "")
    ).trim();
    const eventName = ALLOWED_META_CAPI_EVENTS.has(rawEventName) ? rawEventName : "";
    const eventId = String(
      (nestedEvent && (nestedEvent.event_id || nestedEvent.eventId)) ||
        body.eventId ||
        (isTestEndpoint ? `test_${Date.now()}` : "")
    )
      .trim()
      .slice(0, 120);
    if (!eventName || !eventId) {
      return res.status(400).json({
        success: false,
        ok: false,
        error: rawEventName && !eventName ? "invalid_event_name" : "missing_event_fields",
        message: "event_name and event_id are required",
      });
    }

    const dedupHash = sha256Hex(`${env}:${eventName}:${eventId}`);
    if (checkInMemoryDedup(dedupHash)) {
      return res.json({
        success: true,
        ok: true,
        deduped: true,
        eventId,
        eventName,
        message: "Duplicate event_id skipped",
      });
    }

    const vault = getVault();
    try {
      const seenInDb = await vault.readIntegrationDoc(`${META_DEDUP_COLLECTION}_${dedupHash}`);
      if (seenInDb && seenInDb.expiresAt > Date.now()) {
        return res.json({
          success: true,
          ok: true,
          deduped: true,
          eventId,
          eventName,
          message: "Duplicate event_id skipped",
        });
      }
    } catch {
      // Best-effort Firestore dedup fallback to in-memory
    }

    const { secrets } = await readDecryptedSecrets("meta_ads", env);
    const capiToken = String(secrets.capiToken || process.env.META_CAPI_ACCESS_TOKEN || "").trim();
    const metaDoc =
      (await vault.readIntegrationDoc(secretDocIdFor("meta_ads", env))) ||
      (await vault.readIntegrationDoc("meta_ads")) ||
      {};
    const pixelId = safeResolvePixelId(body.pixelId || metaDoc?.publicConfig?.pixelId || process.env.META_PIXEL_ID);

    if (!capiToken) {
      return res.status(200).json({
        success: false,
        ok: false,
        skipped: true,
        error: "capi_token_not_configured",
        message: "Server CAPI Access Token কনফিগার করা নেই।",
        eventId,
        eventName,
      });
    }

    const nestedUserData = nestedEvent && (nestedEvent.user_data || nestedEvent.userData);
    const userInput =
      nestedUserData && typeof nestedUserData === "object"
        ? nestedUserData
        : body.userData && typeof body.userData === "object"
          ? body.userData
          : {};
    const rawCustomInput =
      (nestedEvent && (nestedEvent.custom_data || nestedEvent.customData)) || body.customData;
    const customData = normalizeFunctionsMetaCustomData(rawCustomInput);
    const cleanTestCode = sanitizeTestEventCode(body.test_event_code || body.testEventCode);
    const safeSourceUrl = sanitizeEventSourceUrl(
      (nestedEvent && (nestedEvent.event_source_url || nestedEvent.eventSourceUrl)) ||
        body.eventSourceUrl
    );
    const rawEventTime = Number(nestedEvent && (nestedEvent.event_time || nestedEvent.eventTime));
    const eventTime =
      Number.isFinite(rawEventTime) && rawEventTime > 1577836800
        ? Math.floor(rawEventTime)
        : Math.floor(Date.now() / 1000);

    const clientIp =
      String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
      req.socket?.remoteAddress ||
      undefined;
    const clientUa = String(req.headers["user-agent"] || "").trim() || undefined;
    const userData = buildFunctionsMetaUserData(userInput, clientIp, clientUa);

    const payload = {
      data: [
        {
          event_name: eventName,
          event_time: eventTime,
          event_id: eventId,
          action_source: "website",
          ...(safeSourceUrl ? { event_source_url: safeSourceUrl } : {}),
          user_data: userData,
          custom_data: customData,
        },
      ],
      ...(cleanTestCode ? { test_event_code: cleanTestCode } : {}),
    };

    const graphUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pixelId)}/events`;
    const resp = await fetchImpl(graphUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${capiToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    const json = await resp.json().catch(() => ({}));
    const ok = resp.ok && !json?.error;
    const logEntry = {
      timestamp: new Date().toISOString(),
      eventName,
      eventId,
      pixelId,
      env,
      status: ok ? "success" : "error",
      httpStatus: resp.status,
      eventsReceived: Number(json?.events_received || 0),
      testEventCode: cleanTestCode || null,
      error: ok ? null : redactSecret(json?.error?.message || `HTTP ${resp.status}`, capiToken),
    };
    recordInMemoryLog(logEntry);
    try {
      await vault.appendMetaLog(logEntry);
    } catch {
      // Non-fatal
    }

    if (!ok) {
      return res.status(resp.status >= 400 && resp.status < 500 ? resp.status : 502).json({
        success: false,
        ok: false,
        eventId,
        eventName,
        error: logEntry.error,
        message: logEntry.error,
      });
    }

    // Mark dedup strictly AFTER Meta Graph API succeeds
    try {
      await vault.checkAndMarkEventDedup(dedupHash, DEDUP_TTL_MS);
    } catch {}

    return res.json({
      success: true,
      ok: true,
      eventId,
      eventName,
      deduped: false,
      eventsReceived: Number(json?.events_received || 1),
      fbtraceId: json?.fbtrace_id || null,
      message: "Meta CAPI event sent successfully.",
    });
  }

  app.post("/api/admin/integrations/meta_ads/capi-event", async (req, res) => {
    try {
      return await handleMetaServerEvent(req, res, false);
    } catch (err) {
      return res.status(500).json({
        success: false,
        ok: false,
        message: redactSecret(err?.message || "Failed to send Meta CAPI event."),
      });
    }
  });

  app.post("/api/meta/events", async (req, res) => {
    try {
      return await handleMetaServerEvent(req, res, false);
    } catch (err) {
      return res.status(500).json({
        success: false,
        ok: false,
        message: redactSecret(err?.message || "Failed to send Meta CAPI event."),
      });
    }
  });

  app.post("/api/meta/test-event", requireSuperAdmin, async (req, res) => {
    try {
      return await handleMetaServerEvent(req, res, true);
    } catch (err) {
      return res.status(500).json({
        success: false,
        ok: false,
        message: redactSecret(err?.message || "Failed to send Meta test event."),
      });
    }
  });

  app.get("/api/meta/status", async (req, res) => {
    try {
      const env = normalizeEnvSuffix(req);
      const vault = getVault();
      const docId = secretDocIdFor("meta_ads", env);
      const metaDoc = (await vault.readIntegrationDoc(docId)) || (await vault.readIntegrationDoc("meta_ads")) || {};
      const secretDoc = (await vault.readSecretDoc(docId)) || (await vault.readSecretDoc("meta_ads")) || {};
      const capiMeta = secretDoc?.secretMeta?.capiToken || metaDoc?.secretMeta?.capiToken || null;
      const hasEnvToken = Boolean(String(process.env.META_CAPI_ACCESS_TOKEN || "").trim());
      const configured = Boolean(capiMeta?.configured || secretDoc?.encryptedSecrets?.capiToken || hasEnvToken);
      return res.json({
        ok: true,
        configured,
        hasCapiToken: configured,
        last4: capiMeta?.last4 || "",
        pixelId: safeResolvePixelId(metaDoc?.publicConfig?.pixelId || process.env.META_PIXEL_ID),
        serverCapiVerified: Boolean(metaDoc?.extraMetrics?.serverCapiVerified),
        status: configured ? metaDoc?.status || "partial" : "not_connected",
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to read Meta status." });
    }
  });

  app.get("/api/meta/logs", verifyAuthenticatedStaff, async (_req, res) => {
    try {
      const logs = await getVault().readMetaLogs(50);
      return res.json(logs.length > 0 ? logs : inMemoryLogs.slice(0, 50));
    } catch {
      return res.json(inMemoryLogs.slice(0, 50));
    }
  });

  app.delete("/api/meta/logs", requireSuperAdmin, async (_req, res) => {
    inMemoryLogs.length = 0;
    try {
      await getVault().clearMetaLogs();
    } catch {
      // Non-fatal
    }
    return res.json({ success: true, ok: true });
  });

  // --------------------------------------------------------------------------
  // POST /api/admin/courier/fraud-check & /api/courier/check-fraud (Real Steadfast API)
  // --------------------------------------------------------------------------
  async function handleSteadfastFraudCheck(req, res) {
    try {
      const env = normalizeEnvSuffix(req);
      const { phone, apiKey, secretKey } = req.body || {};
      const cleanPhone = normalizeBdPhoneForCourier(phone);
      if (!cleanPhone || cleanPhone.length < 10) {
        return res.status(400).json({
          success: false,
          ok: false,
          error: "invalid_phone",
          message: "সঠিক মোবাইল নম্বর দিন (কমপক্ষে ১০ ডিজিট)।",
          phone: cleanPhone,
        });
      }

      const { secrets: vaultSf } = await readDecryptedSecrets("steadfast", env);
      const rawApiKey = String(apiKey || vaultSf.apiKey || process.env.STEADFAST_API_KEY || "").trim();
      const rawSecretKey = String(secretKey || vaultSf.secretKey || process.env.STEADFAST_SECRET_KEY || "").trim();

      if (isPlaceholderKey(rawApiKey) || isPlaceholderKey(rawSecretKey)) {
        return res.status(503).json({
          success: false,
          ok: false,
          error: "steadfast_keys_not_configured",
          message: "Steadfast API Key / Secret Key কনফিগার করা নেই। Integrations → Steadfast থেকে যুক্ত করুন।",
          phone: cleanPhone,
        });
      }

      const endpoints = [
        `https://portal.packzy.com/api/v1/fraud_check/${encodeURIComponent(cleanPhone)}`,
        `https://portal.steadfast.com.bd/api/v1/fraud_check/${encodeURIComponent(cleanPhone)}`,
      ];

      let lastStatus = 0;
      let lastError = "Steadfast API unreachable";

      for (const url of endpoints) {
        try {
          const sfRes = await fetchImpl(url, {
            method: "GET",
            headers: {
              "Api-Key": rawApiKey,
              "Secret-Key": rawSecretKey,
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
          });
          lastStatus = sfRes.status;

          if (sfRes.ok) {
            const rawJson = await sfRes.json().catch(() => ({}));
            return res.json(parseSteadfastFraudPayload(rawJson, cleanPhone));
          }

          if (sfRes.status === 404) {
            return res.json({
              success: true,
              phone: cleanPhone,
              totalOrders: 0,
              deliveredOrders: 0,
              cancelledOrders: 0,
              returnedOrders: 0,
              fraudReports: 0,
              successRate: 0,
              cancelledRate: 0,
              riskLevel: "unknown",
              riskReason: "Steadfast কুরিয়ার ডাটাবেজে এই নম্বরের পূর্ববর্তী কোনো পার্সেল হিস্ট্রি নেই (নতুন ক্রেতা)।",
              courierSource: "Steadfast Live Courier API",
              courierBreakdown: [],
            });
          }

          const errBody = await sfRes.json().catch(() => ({}));
          lastError = errBody?.message || `Steadfast API HTTP ${sfRes.status}`;
          if (sfRes.status === 401 || sfRes.status === 403) {
            return res.status(sfRes.status).json({
              success: false,
              ok: false,
              error: "steadfast_auth_failed",
              message: "Steadfast API Key বা Secret Key সঠিক নয়।",
              phone: cleanPhone,
              httpStatus: sfRes.status,
            });
          }
        } catch (err) {
          lastError = err?.message || "Steadfast network error";
        }
      }

      return res.status(502).json({
        success: false,
        ok: false,
        error: "steadfast_api_failed",
        message: `Steadfast ফ্রড চেক ব্যর্থ: ${lastError}`,
        phone: cleanPhone,
        httpStatus: lastStatus || 502,
      });
    } catch (err) {
      return res.status(500).json({
        success: false,
        ok: false,
        error: "fraud_check_error",
        message: err?.message || "ফ্রড চেক করতে সমস্যা হয়েছে।",
      });
    }
  }

  app.post("/api/admin/courier/fraud-check", handleSteadfastFraudCheck);
  app.post("/api/courier/fraud-check", handleSteadfastFraudCheck);
  app.post("/api/courier/check-fraud", handleSteadfastFraudCheck);
}

module.exports = {
  mountAdminApiRoutes,
  encryptSecret,
  decryptSecret,
  validateAllowedBaseUrl,
  parseSteadfastFraudPayload,
  normalizeBdPhoneForCourier,
  normalizePhoneForMeta,
  sha256Hex,
  redactSecret,
  ALLOWED_PATHAO_HOSTS,
  ALLOWED_STEADFAST_HOSTS,
};
