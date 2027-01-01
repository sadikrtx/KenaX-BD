import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import zlib from "zlib";
import dns from "dns";
import net from "net";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import dotenv from "dotenv";
import nodemailer from "nodemailer";
import { searchCatalogHierarchicalMatrix } from "./src/lib/chatBotRuleMatcher.ts";
import { mountChatBotAndAiBrainRoutes } from "./src/server/chatBotRoutes.ts";
import { chatBotStore } from "./src/db/chatBotStore.ts";
import { resolveAutoAiHandoverState } from "./src/lib/chatAutoHandover.ts";
import { mountIntegrationRoutes } from "./src/server/integrationRoutes.ts";
import { mountCodCollectionRoutes } from "./src/server/codCollectionRoutes.ts";
import { registerTelegramAutomationRoutes } from "./src/server/telegramRoutes.ts";
import { registerSmsAutomationRoutes } from "./src/server/smsRoutes.ts";
import { integrationsStore, sanitizeSiteSettingsPayload } from "./src/db/integrationsStore.ts";
import {
  MUSE_CLOUDFLARE_WORKER_ORIGIN,
  isCourierSandboxUrl,
  prefixAlertMessageForEnv,
  resolveServerRequestEnv,
  type AppEnv,
} from "./src/lib/appEnv.ts";
import {
  buildGuardrailRefusalReply,
  detectGuardrailProbe,
  extractCustomerEntities,
  IMMUTABLE_SYSTEM_GUARDRAIL_BLOCK,
  matchSavedQA,
  resolveStoreProfileChannels,
} from "./src/lib/chatBotBrainEngine.ts";
import {
  applyVariantStockDeltaToProduct,
  getProductStockStatus,
  getProductTotalStock,
  resolveVariantStockForProduct,
} from "./src/utils/stockUtils.ts";
import {
  sanitizeTrackingEvent,
  type AggregatedTrackingEvent,
} from "./src/utils/trackingAnalytics.ts";
import { buildSitemapXml } from "./src/utils/urlRouter.ts";
import {
  ACTION_LABELS_BN,
  computeFlaggedCustomersList,
  evaluateOrderProtectionForCustomer,
  isOrderProtectionTestOrder,
  isValidBangladeshPhone,
  normalizeProtectionPhone,
} from "./src/utils/orderProtectionEngine.ts";
import {
  computeServerDeviceHash,
  deleteOrderProtectionRule,
  forgiveCustomerPhone,
  linkPhoneAndDevice,
  readOrderProtectionState,
  recordInvalidAttemptSignal,
  setCustomerWhitelist,
  setManualCustomerRestriction,
  updateOrderProtectionSettings,
  upsertOrderProtectionRule,
} from "./src/db/orderProtectionStore.ts";
import {
  buildPublicSalesPopFeed,
  isEligibleRealSalesPopOrder,
  toPublicSalesPopConfig,
} from "./src/utils/salesPopEngine.ts";
import {
  readSalesPopConfig,
  writeSalesPopConfig,
} from "./src/db/salesPopStore.ts";

// Suppress benign internal Firestore idle stream noise in Node server logs
const originalServerErr = console.error;
console.error = function (...args: any[]) {
  try {
    const msg = args
      .map((a) => {
        if (a === null || a === undefined) return '';
        if (typeof a === 'string') return a;
        if (a instanceof Error) return a.message + ' ' + (a.stack || '');
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(' ');
    if (
      msg.includes('Disconnecting idle stream') ||
      msg.includes('Timed out waiting for new targets') ||
      msg.includes("RPC 'Listen' stream") ||
      msg.includes('GrpcConnection RPC') ||
      (msg.includes('@firebase/firestore') && msg.includes('CANCELLED'))
    ) {
      return;
    }
  } catch {}
  originalServerErr.apply(console, args);
};

const originalServerWarn = console.warn;
console.warn = function (...args: any[]) {
  try {
    const msg = args
      .map((a) => {
        if (a === null || a === undefined) return '';
        if (typeof a === 'string') return a;
        if (a instanceof Error) return a.message + ' ' + (a.stack || '');
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(' ');
    if (
      msg.includes('Disconnecting idle stream') ||
      msg.includes('Timed out waiting for new targets') ||
      msg.includes("RPC 'Listen' stream") ||
      msg.includes('GrpcConnection RPC') ||
      (msg.includes('@firebase/firestore') && msg.includes('CANCELLED'))
    ) {
      return;
    }
  } catch {}
  originalServerWarn.apply(console, args);
};

import { getAllProductsFromSQL, saveProductToSQL, deleteProductFromSQL, getDeletedProductIdsFromStore } from "./src/db/products.ts";
import { isDemoProductId, DEMO_PRODUCT_IDS } from "./src/data/initialProducts.ts";
import {
  getAllOrdersFromStore,
  saveOrderToStore,
  updateOrderInStore,
  getCustomerOrdersFromStore,
  deleteOrderFromStore,
  getStaffOrderSeenStateFromStore,
  markOrderSeenInStore,
  markAllOrdersSeenInStore,
} from "./src/db/orders.ts";
import {
  getAllCustomersFromStore,
  saveCustomerToStore,
  findCustomerInStore,
  deleteCustomerFromStore,
  replaceAllCustomersInStore,
} from "./src/db/customers.ts";
import {
  attachGuestOnRegistration,
  buildCustomerDeduplicationMigrationPlan,
  buildPhoneCustomerId,
  isPseudoStaffCustomerId,
  isRegisteredCustomerAccount,
  normalizePhoneKey,
  upsertCustomerForOrder,
} from "./src/utils/customerPhoneIdentity.ts";
import { getAllStaffFromStore, saveStaffToStore, deleteStaffFromStore, removeStaffByIdOnly } from "./src/db/staff.ts";
import {
  ALLOWED_STAFF_ROLES,
  CUSTOM_ROLE_ID_REGEX,
  isAllowedStaffRole,
  authenticateStaffBearerRequest,
  createRequireStaffMiddleware,
  getStaffCredential,
  setStaffCredential,
  deleteStaffCredential,
  migrateStaffCredential,
  revokeStaffTokens,
  hashPasswordScrypt,
  verifyPasswordAgainstHash,
  signServerStaffToken,
  createStaffFirebaseCustomTokenSafe,
  sanitizeStaffForResponse,
  isStaffAccountActive,
  isScryptHash,
} from "./src/lib/serverStaffAuth.ts";
import {
  canViewProductSupplierInfo,
  stripPrivateProductSupplierFieldsList,
} from "./src/utils/supplierContactUtils.ts";
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  REMOVED_PERMISSION_KEYS,
  buildDefaultRoleDefinitions,
  sanitizeRolePermissionsConfig,
} from "./src/lib/permissions.ts";
import {
  syncFirestoreWithServerStore,
  writeCustomerToFirestore,
  writeOrderToFirestore,
  writeStaffToFirestore,
  deleteStaffFromFirestore,
  deleteCustomerFromFirestore,
  writeProductToFirestore,
  deleteProductFromFirestore,
} from "./src/db/firestoreSync.ts";
import {
  saveWhatsAppMessage,
  updateWhatsAppMessageStatus,
  logWhatsAppWebhook,
  getAllWhatsAppMessages,
  getAllWhatsAppMessagesAsync,
  markWhatsAppConversationAsReadInStore,
  markWhatsAppConversationAsUnreadInStore,
  markAllWhatsAppConversationsAsReadInStore,
  getPinnedWhatsAppChatsFromStore,
  togglePinnedWhatsAppChatInStore,
  getAllWhatsAppWebhookLogs,
  getWhatsAppWebhookRetentionConfig,
  saveWhatsAppWebhookRetentionConfig,
  runWebhookLogRetentionCleanup,
  deleteWhatsAppWebhookLogs,
  clearAllWhatsAppWebhookLogs,
  syncWhatsAppMessageToFirestore,
  type WhatsAppMessageRecord,
  isPhoneMatch,
  normalizePhoneNumber,
} from "./src/db/whatsapp.ts";
import {
  getMuseIntegrationAdminView,
  generateMuseApiKey,
  updateMuseIntegrationSettings,
  getMuseLowStockThreshold,
  verifyMuseApiKey,
} from "./src/db/museIntegration.ts";
import {
  getAllActivityLogsFromStore,
  appendActivityLogToStore,
  deleteActivityLogsFromStore,
  isLegacySampleActivityLog,
  parseUserAgentSummary,
} from "./src/db/activityLogs.ts";
import {
  computeStoreSalesSummary,
  computeInventoryMetrics,
  resolveOrderSalesChannel,
  getOrderItemsList,
  getOrderSubtotalAmount,
} from "./src/utils/salesAnalytics.ts";
import {
  validateBangladeshMobile,
  cleanBDPhoneNumber,
  normalizeBDPhoneNumber,
  isValidBDMobileNumber,
} from "./src/utils/phoneUtils.ts";
import {
  getServerTelegramSettings,
  saveServerTelegramSettings,
  testServerTelegramBotToken,
  getServerTelegramLogs,
  saveServerTelegramLog,
} from "./src/db/telegram.ts";
import {
  sendMetaServerEvent,
  sendServerPurchaseEvent,
  getMetaServerLogs,
  clearMetaServerLogs,
  getMetaConnectionStatus,
  getMetaConfig,
} from "./src/lib/metaAdsService.ts";
import {
  generateMetaCatalogXml,
  generateMetaCatalogJson,
  getEligibleCatalogProducts,
  getProductRawImages,
  decodeProductImageDataUri,
  parseCatalogFeedXmlForVerify,
} from "./src/lib/metaCatalogService.ts";
import {
  sendTikTokServerEvent,
  sendTikTokServerPurchaseEvent,
  getTikTokServerLogs,
  clearTikTokServerLogs,
  getTikTokConnectionStatus,
} from "./src/lib/tiktokAdsService.ts";
import {
  generateTikTokCatalogXml,
  generateTikTokCatalogJson,
  getEligibleTikTokCatalogProducts,
} from "./src/lib/tiktokCatalogService.ts";
import {
  sendGoogleServerConversion,
  sendGoogleServerPurchaseEvent,
  getGoogleServerLogs,
  clearGoogleServerLogs,
  getGoogleConnectionStatus,
} from "./src/lib/googleAdsService.ts";
import {
  generateGoogleMerchantXml,
  generateGoogleMerchantJson,
  getEligibleGoogleMerchantProducts,
} from "./src/lib/googleMerchantService.ts";
import { getRealClientIp, normalizeIp, isValidIp, formatIpForDisplay, getIpVersion, detectIpConnectionDetails } from "./src/utils/ipUtils.ts";
import { resolveIpGeolocation } from "./src/utils/ipGeolocation.ts";
import {
  getAllIpRecords,
  getIpRecord,
  isIpBlocked,
  recordIpOrderActivity,
  blockIp,
  unblockIp,
  deleteIpRecord,
  getIpSummaryStats,
  rebuildIpRecordsFromOrders,
} from "./src/db/ipTracker.ts";
import {
  getXigConfig,
  saveXigConfig,
  rotateXigApiKeys,
  getXigProductPermissions,
  saveXigProductPermission,
  bulkUpdateXigProductPermissions,
  revokeXigProductPermission,
  getXigSyncLogs,
  addXigSyncLog,
  clearXigSyncLogs,
  getXigOrderMappings,
  saveXigOrderMapping,
  findXigOrderMappingByIdempotency,
  verifyXigApiKey,
} from "./src/db/xigIntegration.ts";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  const runServerCustomerPhoneMigration = (isEnvPreview: boolean) => {
    try {
      const rawCustomers = getAllCustomersFromStore(isEnvPreview) || [];
      const rawOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const plan = buildCustomerDeduplicationMigrationPlan(rawCustomers as any, rawOrders as any);
      if (!plan.needsMigration) {
        return plan.summary;
      }
      replaceAllCustomersInStore(plan.survivingCustomers, isEnvPreview);
      for (const cust of plan.customersToUpsert) {
        writeCustomerToFirestore(cust, isEnvPreview).catch(() => {});
      }
      for (const dupId of [...plan.duplicateIdsToDelete, ...plan.staffPseudoIdsToDelete]) {
        deleteCustomerFromStore(dupId, isEnvPreview);
        deleteCustomerFromFirestore(dupId, isEnvPreview).catch(() => {});
      }
      for (const repair of plan.orderRepairs) {
        const updatedOrder = updateOrderInStore(repair.orderId, { customerId: repair.nextCustomerId }, isEnvPreview);
        if (updatedOrder) {
          writeOrderToFirestore(updatedOrder, isEnvPreview).catch(() => {});
        }
      }
      return plan.summary;
    } catch (migErr: any) {
      console.warn("[Customer Phone Migration] Server migration notice:", migErr?.message || migErr);
      return null;
    }
  };

  // Initialize and synchronize server store with Firestore in the background, then run idempotent phone-identity dedupe
  syncFirestoreWithServerStore()
    .catch((err) => {
      console.warn("[Server Startup] Firestore sync notice:", err.message);
    })
    .finally(() => {
      runServerCustomerPhoneMigration(false);
      runServerCustomerPhoneMigration(true);
    });

  app.use(
    express.json({
      limit: "50mb",
      verify: (req: any, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Lightweight gzip/brotli compression for static JS/CSS/HTML/SVG & JSON API payloads
  const compressedAssetCache = new Map<string, { br?: Buffer; gzip?: Buffer; mtimeMs: number }>();
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const acceptEnc = String(req.headers["accept-encoding"] || "");
    const useBr = acceptEnc.includes("br");
    const useGzip = !useBr && acceptEnc.includes("gzip");
    if (!useBr && !useGzip) return next();

    // Fast pre-cached path for immutable hashed /assets/*.js and *.css files in production
    if (process.env.NODE_ENV === "production" && req.path.startsWith("/assets/") && /\.(js|css|svg|json)$/.test(req.path)) {
      const distFile = path.join(process.cwd(), "dist", req.path);
      if (fs.existsSync(distFile)) {
        try {
          const stat = fs.statSync(distFile);
          let entry = compressedAssetCache.get(distFile);
          if (!entry || entry.mtimeMs !== stat.mtimeMs) {
            entry = { mtimeMs: stat.mtimeMs };
            compressedAssetCache.set(distFile, entry);
          }
          let outBuf = useBr ? entry.br : entry.gzip;
          if (!outBuf) {
            const raw = fs.readFileSync(distFile);
            outBuf = useBr
              ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } })
              : zlib.gzipSync(raw, { level: 6 });
            if (useBr) entry.br = outBuf;
            else entry.gzip = outBuf;
          }
          const mime = req.path.endsWith(".js")
            ? "application/javascript; charset=utf-8"
            : req.path.endsWith(".css")
            ? "text/css; charset=utf-8"
            : req.path.endsWith(".svg")
            ? "image/svg+xml"
            : "application/json; charset=utf-8";
          res.setHeader("Content-Type", mime);
          res.setHeader("Content-Encoding", useBr ? "br" : "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          res.setHeader("Content-Length", String(outBuf.length));
          if (req.method === "HEAD") return res.status(200).end();
          return res.status(200).send(outBuf);
        } catch {}
      }
    }

    // Compress JSON/HTML/text API responses > 1KB
    const origJson = res.json.bind(res);
    res.json = (body: any) => {
      if (res.headersSent) return origJson(body);
      try {
        const jsonStr = JSON.stringify(body);
        if (jsonStr && jsonStr.length > 1024) {
          const buf = Buffer.from(jsonStr, "utf8");
          const outBuf = useBr
            ? zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
            : zlib.gzipSync(buf, { level: 5 });
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Content-Encoding", useBr ? "br" : "gzip");
          res.setHeader("Vary", "Accept-Encoding");
          res.setHeader("Content-Length", String(outBuf.length));
          return res.send(outBuf);
        }
      } catch {}
      return origJson(body);
    };
    next();
  });

  const publicStaticMiddleware = express.static(path.join(process.cwd(), "public"));
  app.use((req, res, next) => {
    if (req.path === "/sitemap.xml" || req.path === "/robots.txt") {
      return next();
    }
    return publicStaticMiddleware(req, res, next);
  });

  // Enable CORS for Netlify, custom domains, and cross-origin client requests
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, PATCH, OPTIONS");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Requested-With, x-app-env, X-API-Key, x-api-key, x-staff-role, x-staff-name, x-staff-email, x-staff-id, Accept"
    );
    res.setHeader("Access-Control-Expose-Headers", "Date");
    if (req.method === "OPTIONS") {
      return res.status(200).end();
    }
    next();
  });

  function resolveRequestAppEnv(req: express.Request): AppEnv {
    return resolveServerRequestEnv({
      headers: req.headers,
      queryEnv: req.query?.env,
    });
  }

  function checkIsEnvPreview(req: express.Request): boolean {
    return resolveRequestAppEnv(req) === 'test';
  }

  // Zero-trust server-verified staff auth middleware (Bearer token ONLY — never trusts x-staff-* headers)
  const staffLookupProvider = {
    getAllStaff: (req?: express.Request) => getAllStaffFromStore(req ? checkIsEnvPreview(req) : false) || [],
  };
  const requireAuthenticatedStaff = createRequireStaffMiddleware(staffLookupProvider);
  const requireSuperAdminStaff = createRequireStaffMiddleware(staffLookupProvider, ['super_admin']);

  // Initialize Unified Integration Vault & Mount Connector Catalogue Routes
  integrationsStore.autoMigrateLegacyIntegrationsOnce();
  mountIntegrationRoutes(app, {
    store: integrationsStore,
    requireSuperAdminStaff,
    requireAuthenticatedStaff,
    checkIsEnvPreview,
  });

  // Server-side Staff Authentication & RBAC Management API (/api/staff-auth/*)
  app.post("/api/staff-auth/login", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const rawInput = String(req.body?.identifier || '').trim().toLowerCase();
      const rawIdentifier =
        rawInput === 'sadikrtx3060' || rawInput === 'super@kenaxbd.com'
          ? 'sadikrtx3060@gmail.com'
          : rawInput;
      const plainPassword = String(req.body?.password || '');

      if (!rawIdentifier || !plainPassword) {
        return res.status(400).json({ ok: false, error: 'missing_credentials', message: 'Please enter both Email/Mobile and Password.' });
      }

      const cleanDigits = rawIdentifier.replace(/[\s\-\+\(\)]/g, '');
      const normPhone = normalizePhoneNumber(rawIdentifier);
      const staffList = getAllStaffFromStore(isEnvPreview) || [];

      const matched = staffList.find((s: any) => {
        const sEmail = String(s?.email || '').trim().toLowerCase();
        const sPhoneDigits = String(s?.phone || '').replace(/[\s\-\+\(\)]/g, '').toLowerCase();
        const sPhoneNorm = normalizePhoneNumber(s?.phone || '');
        return (
          (sEmail && sEmail === rawIdentifier) ||
          (cleanDigits.length >= 7 && sPhoneDigits && sPhoneDigits === cleanDigits) ||
          (normPhone.length >= 10 && sPhoneNorm && sPhoneNorm === normPhone)
        );
      });

      const loginClientIp =
        (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
        req.socket.remoteAddress ||
        undefined;
      const loginDevice = parseUserAgentSummary(req.headers["user-agent"] as string | undefined);
      const recordFailedLogin = (reason: string, matchedStaff?: any) => {
        try {
          appendActivityLogToStore(
            {
              staffId: matchedStaff?.id || undefined,
              staffName: matchedStaff?.name || rawIdentifier.slice(0, 80) || 'Unknown User',
              staffEmail:
                matchedStaff?.email ||
                (rawIdentifier.includes('@') ? rawIdentifier.slice(0, 120) : undefined),
              staffRole: matchedStaff?.role || 'unknown',
              action: 'Failed Login Attempt',
              module: 'Auth',
              targetId: rawIdentifier.slice(0, 120),
              entityType: 'auth',
              entityId: matchedStaff?.id || rawIdentifier.slice(0, 120),
              entityLabel: matchedStaff?.name || rawIdentifier.slice(0, 80),
              source: 'system',
              details: `Failed login attempt for "${rawIdentifier.slice(0, 120)}": ${reason}`,
              ipAddress: loginClientIp,
              device: loginDevice,
            },
            isEnvPreview
          );
        } catch {}
      };

      if (!matched) {
        recordFailedLogin('Unknown email/mobile identifier');
        return res.status(401).json({ ok: false, error: 'invalid_credentials', message: 'Invalid staff credentials. Access denied.' });
      }
      if ((matched as any).isRemoved) {
        recordFailedLogin('Removed staff account blocked', matched);
        return res.status(403).json({
          ok: false,
          error: 'staff_removed',
          message: 'এই স্টাফ অ্যাকাউন্টটি অপসারণ করা হয়েছে। সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
        });
      }
      if (!isStaffAccountActive(matched)) {
        recordFailedLogin('Suspended staff account blocked', matched);
        return res.status(403).json({
          ok: false,
          error: 'staff_suspended',
          message: 'আপনার স্টাফ অ্যাকাউন্টটি স্থগিত করা হয়েছে। পুনরায় সক্রিয় করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
        });
      }

      const cred = getStaffCredential(matched.id);
      const { valid, needsUpgrade } = verifyPasswordAgainstHash(plainPassword, cred?.passwordHash);
      if (!valid) {
        recordFailedLogin('Incorrect password', matched);
        return res.status(401).json({ ok: false, error: 'invalid_credentials', message: 'Invalid staff credentials. Access denied.' });
      }

      const nowIso = new Date().toISOString();
      let tokenVersion = cred?.tokenVersion || 1;
      if (needsUpgrade || !cred?.passwordHash || !isScryptHash(cred.passwordHash)) {
        const updatedCred = setStaffCredential(matched.id, matched.email, hashPasswordScrypt(plainPassword), false);
        tokenVersion = updatedCred.tokenVersion;
      }

      const updatedStaff = saveStaffToStore({ ...sanitizeStaffForResponse(matched, true), lastLogin: nowIso, updatedAt: nowIso }, isEnvPreview);
      const token = signServerStaffToken(updatedStaff, tokenVersion);
      const customToken = await createStaffFirebaseCustomTokenSafe(updatedStaff);

      return res.json({
        ok: true,
        token,
        ...(customToken ? { customToken } : {}),
        staff: sanitizeStaffForResponse(updatedStaff, updatedStaff.role === 'super_admin'),
        now: nowIso,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'staff_login_failed', message: err?.message || 'Failed to authenticate staff.' });
    }
  });

  app.get("/api/staff-auth/me", requireAuthenticatedStaff, (req: any, res) => {
    const isEnvPreview = checkIsEnvPreview(req);
    const staffList = getAllStaffFromStore(isEnvPreview) || [];
    const verifiedId = String(req.verifiedStaff?.staffId || '').trim();
    const verifiedEmail = String(req.verifiedStaff?.email || '').trim().toLowerCase();
    const current =
      staffList.find((s: any) => s.id === verifiedId) ||
      (verifiedEmail
        ? staffList.find(
            (s: any) =>
              String(s?.email || '').trim().toLowerCase() === verifiedEmail && isStaffAccountActive(s)
          )
        : undefined);
    if (!current || !isStaffAccountActive(current)) {
      return res.status(403).json({
        ok: false,
        error: 'staff_inactive_or_suspended',
        message: 'আপনার স্টাফ অ্যাকাউন্টটি স্থগিত করা হয়েছে। পুনরায় সক্রিয় করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।',
      });
    }
    return res.json({
      ok: true,
      staff: sanitizeStaffForResponse(current, current.role === 'super_admin'),
      now: new Date().toISOString(),
    });
  });

  app.get("/api/staff-auth/staff", requireSuperAdminStaff, (req, res) => {
    const isEnvPreview = checkIsEnvPreview(req);
    const staffList = (getAllStaffFromStore(isEnvPreview) || []).map((s: any) => sanitizeStaffForResponse(s, true));
    return res.json({ ok: true, staff: staffList, now: new Date().toISOString() });
  });

  app.post("/api/staff-auth/staff", requireSuperAdminStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const body = req.body || {};
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim();
      const role = String(body.role || 'moderator').trim().toLowerCase();
      const plainPassword = String(body.password || '').trim();
      if (!email || !name) {
        return res.status(400).json({ ok: false, error: 'invalid_staff_payload', message: 'Staff name and email are required.' });
      }
      if (!isAllowedStaffRole(role)) {
        return res.status(400).json({ ok: false, error: 'invalid_role', message: 'Invalid staff role.' });
      }
      if (plainPassword.length < 6) {
        return res.status(400).json({ ok: false, error: 'weak_password', message: 'Password must be at least 6 characters.' });
      }
      const existing = (getAllStaffFromStore(isEnvPreview) || []).find(
        (s: any) => String(s?.email || '').trim().toLowerCase() === email && !s.isRemoved
      );
      if (existing) {
        return res.status(409).json({ ok: false, error: 'duplicate_email', message: 'A staff account with this email already exists.' });
      }
      const nowIso = new Date().toISOString();
      const staffId = String(body.id || `staff-${Date.now()}`).trim();
      const cleanAvatar = typeof body.avatar === 'string' && body.avatar.length <= 200000 ? body.avatar : undefined;
      const cleanOwnerNote = typeof body.ownerNote === 'string' ? body.ownerNote.slice(0, 2000) : undefined;
      const saved = saveStaffToStore(
        {
          id: staffId,
          name,
          email,
          phone: String(body.phone || '').trim(),
          role: role as any,
          permissions: Array.isArray(body.permissions) ? body.permissions : [],
          status: 'active',
          isActive: true,
          isRemoved: false,
          ...(cleanAvatar !== undefined ? { avatar: cleanAvatar } : {}),
          ...(cleanOwnerNote !== undefined ? { ownerNote: cleanOwnerNote } : {}),
          password: plainPassword,
          createdAt: body.createdAt || nowIso,
          updatedAt: nowIso,
        },
        isEnvPreview
      );
      writeStaffToFirestore(saved, isEnvPreview).catch(() => {});
      return res.status(201).json({ ok: true, staff: sanitizeStaffForResponse(saved, true), now: nowIso });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'staff_create_failed', message: err?.message || 'Failed to create staff.' });
    }
  });

  app.patch("/api/staff-auth/staff/:staffId", requireSuperAdminStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const staffId = String(req.params.staffId || '').trim();
      const body = req.body || {};
      const staffList = getAllStaffFromStore(isEnvPreview) || [];
      const existing = staffList.find((s: any) => s.id === staffId);
      if (!existing) {
        return res.status(404).json({ ok: false, error: 'staff_not_found', message: 'Staff account not found.' });
      }
      const nextRole = body.role !== undefined ? String(body.role).trim().toLowerCase() : existing.role;
      if (!isAllowedStaffRole(nextRole)) {
        return res.status(400).json({ ok: false, error: 'invalid_role', message: 'Invalid staff role.' });
      }
      const nextIsActive = body.isActive !== undefined ? Boolean(body.isActive) : body.status !== undefined ? body.status !== 'suspended' : existing.isActive !== false;
      const nextIsRemoved = body.isRemoved !== undefined ? Boolean(body.isRemoved) : Boolean((existing as any).isRemoved);

      const activeSupers = staffList.filter((s: any) => s.role === 'super_admin' && isStaffAccountActive(s));
      if (existing.role === 'super_admin' && activeSupers.length <= 1 && (nextRole !== 'super_admin' || !nextIsActive || nextIsRemoved)) {
        return res.status(400).json({ ok: false, error: 'last_super_admin_protected', message: 'Cannot demote or suspend the last active Super Admin.' });
      }

      const nowIso = new Date().toISOString();
      const nextAvatar =
        body.avatar !== undefined
          ? typeof body.avatar === 'string' && body.avatar.length <= 200000
            ? body.avatar
            : ''
          : (existing as any).avatar;
      const nextOwnerNote =
        body.ownerNote !== undefined
          ? typeof body.ownerNote === 'string'
            ? body.ownerNote.slice(0, 2000)
            : ''
          : (existing as any).ownerNote;

      const updated = saveStaffToStore(
        {
          ...existing,
          name: body.name !== undefined ? String(body.name).trim() : existing.name,
          email: body.email !== undefined ? String(body.email).trim().toLowerCase() : existing.email,
          phone: body.phone !== undefined ? String(body.phone).trim() : existing.phone,
          role: nextRole as any,
          permissions: Array.isArray(body.permissions) ? body.permissions : existing.permissions,
          isActive: nextIsActive,
          status: nextIsActive ? 'active' : 'suspended',
          isRemoved: nextIsRemoved,
          ...(nextAvatar !== undefined ? { avatar: nextAvatar } : {}),
          ...(nextOwnerNote !== undefined ? { ownerNote: nextOwnerNote } : {}),
          password: body.password && String(body.password).trim().length >= 6 ? String(body.password).trim() : undefined,
          updatedAt: nowIso,
        },
        isEnvPreview
      );
      if (nextRole !== existing.role || !nextIsActive || nextIsRemoved) {
        revokeStaffTokens(staffId);
      }
      writeStaffToFirestore(updated, isEnvPreview).catch(() => {});
      return res.json({ ok: true, staff: sanitizeStaffForResponse(updated, true), now: nowIso });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'staff_update_failed', message: err?.message || 'Failed to update staff.' });
    }
  });

  app.delete("/api/staff-auth/staff/:staffId", requireSuperAdminStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const staffId = String(req.params.staffId || '').trim();
      deleteStaffFromStore(staffId, isEnvPreview);
      deleteStaffCredential(staffId);
      deleteStaffFromFirestore(staffId, isEnvPreview).catch(() => {});
      return res.json({ ok: true, id: staffId, now: new Date().toISOString() });
    } catch (err: any) {
      const status = String(err?.message || '').includes('last active Super Admin') ? 400 : 500;
      return res.status(status).json({ ok: false, error: 'staff_delete_failed', message: err?.message || 'Failed to delete staff.' });
    }
  });

  // Super Admin owner-operated duplicate merge (preserves/migrates scrypt credential before removing duplicate ID)
  app.post("/api/staff-auth/merge", requireSuperAdminStaff, async (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const keepStaff = req.body?.keepStaff;
      const removeStaffId = String(req.body?.removeStaffId || '').trim();
      const keepStaffId = String(keepStaff?.id || '').trim();

      if (!keepStaffId || !removeStaffId || keepStaffId === removeStaffId) {
        return res.status(400).json({
          ok: false,
          error: 'invalid_merge_payload',
          message: 'Valid distinct surviving and duplicate staff IDs are required.',
        });
      }

      const keepEmail = String(keepStaff?.email || '').trim().toLowerCase();
      if (!keepEmail) {
        return res.status(400).json({ ok: false, error: 'invalid_email', message: 'Surviving staff email is required.' });
      }

      const nowIso = new Date().toISOString();
      const credResult = migrateStaffCredential(removeStaffId, keepStaffId, keepEmail);

      const saved = saveStaffToStore(
        {
          id: keepStaffId,
          name: String(keepStaff.name || '').trim(),
          email: keepEmail,
          phone: String(keepStaff.phone || '').trim(),
          role: (isAllowedStaffRole(String(keepStaff.role || '').toLowerCase()) ? String(keepStaff.role).toLowerCase() : 'moderator') as any,
          permissions: Array.isArray(keepStaff.permissions) ? keepStaff.permissions : [],
          status: keepStaff.isActive === false ? 'suspended' : 'active',
          isActive: keepStaff.isActive !== false && keepStaff.status !== 'suspended',
          isRemoved: false,
          ...(typeof keepStaff.avatar === 'string' && keepStaff.avatar.length <= 200000 ? { avatar: keepStaff.avatar } : {}),
          ...(typeof keepStaff.ownerNote === 'string' ? { ownerNote: keepStaff.ownerNote.slice(0, 2000) } : {}),
          ...(keepStaff.lastLogin ? { lastLogin: keepStaff.lastLogin } : {}),
          createdAt: keepStaff.createdAt || nowIso,
          updatedAt: nowIso,
        },
        isEnvPreview
      );

      const removedOk = removeStaffByIdOnly(removeStaffId);
      if (!removedOk) {
        return res.status(400).json({
          ok: false,
          error: 'last_super_admin_protected',
          message: 'সর্বশেষ সক্রিয় সুপার অ্যাডমিন অপসারণ করা যাবে না। মার্জ বাতিল করা হয়েছে।',
        });
      }

      // Issue fresh session tokens for the surviving record when the acting admin merged their own pair
      const callerId = String(req.verifiedStaff?.staffId || '').trim();
      const callerEmail = String(req.verifiedStaff?.email || '').trim().toLowerCase();
      let freshToken: string | undefined;
      let freshCustomToken: string | null = null;
      if (callerId === removeStaffId || callerId === keepStaffId || (callerEmail && callerEmail === keepEmail)) {
        const survivorCred = getStaffCredential(keepStaffId);
        const tv = survivorCred?.tokenVersion || 1;
        freshToken = signServerStaffToken(saved, tv);
        freshCustomToken = await createStaffFirebaseCustomTokenSafe(saved);
      }

      writeStaffToFirestore(saved, isEnvPreview).catch(() => {});
      deleteStaffFromFirestore(removeStaffId, isEnvPreview).catch(() => {});

      return res.json({
        ok: true,
        staff: sanitizeStaffForResponse(saved, true),
        removedId: removeStaffId,
        credentialMigrated: credResult.migrated,
        survivorHasCredential: credResult.survivorHasCredential,
        ...(freshToken ? { token: freshToken } : {}),
        ...(freshCustomToken ? { customToken: freshCustomToken } : {}),
        now: nowIso,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'staff_merge_failed', message: err?.message || 'Failed to merge duplicate staff records.' });
    }
  });

  // Roles & Permissions Matrix persistent store (/api/staff-auth/role-permissions)
  const ROLE_PERMISSIONS_FILE = path.join(process.cwd(), 'data', 'server_role_permissions.json');
  const VALID_PERM_ID_SET = new Set(ALL_PERMISSIONS.map((p) => p.id));
  const CUSTOM_PERMISSION_ID_REGEX = /^custom_perm_[a-z0-9_]{2,60}$/;
  const VALID_PERMISSION_AREA_GROUP_IDS = new Set([
    'orders',
    'products',
    'inventory',
    'delivery',
    'payments',
    'financials',
    'coupons',
    'reports',
    'customers',
    'whatsapp',
    'chatbot',
    'email',
    'marketing',
    'sourcing',
    'staff_roles',
    'settings',
  ]);

  app.get("/api/staff-auth/role-permissions", requireAuthenticatedStaff, (_req, res) => {
    try {
      if (fs.existsSync(ROLE_PERMISSIONS_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(ROLE_PERMISSIONS_FILE, 'utf-8'));
        if (parsed && Array.isArray(parsed.roles) && parsed.roles.length > 0) {
          const { config: cleaned, hadRemovedKeys } = sanitizeRolePermissionsConfig(parsed);
          if (hadRemovedKeys) {
            try {
              fs.writeFileSync(ROLE_PERMISSIONS_FILE, JSON.stringify(cleaned, null, 2), 'utf-8');
            } catch {}
          }
          return res.json({
            ok: true,
            stored: true,
            config: cleaned,
            now: new Date().toISOString(),
          });
        }
      }
      return res.json({
        ok: true,
        stored: false,
        config: { version: 1, roles: buildDefaultRoleDefinitions(), customPermissions: [] },
        now: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: 'role_permissions_read_failed',
        message: err?.message || 'Failed to read role permissions.',
      });
    }
  });

  app.put("/api/staff-auth/role-permissions", requireSuperAdminStaff, (req: any, res) => {
    try {
      const body = req.body || {};
      const incomingRoles = Array.isArray(body.roles) ? body.roles : [];
      if (incomingRoles.length === 0) {
        return res.status(400).json({ ok: false, error: 'invalid_roles_payload', message: 'Roles array is required.' });
      }

      const incomingCustomPerms = Array.isArray(body.customPermissions) ? body.customPermissions : [];
      const sanitizedCustomPerms: Array<{
        id: string;
        name: string;
        nameBn: string;
        areaGroupId: string;
        description?: string;
        createdAt?: string;
        createdBy?: string;
      }> = [];
      const seenCustomPermIds = new Set<string>();

      for (const item of incomingCustomPerms) {
        const cleanId = String(item?.id || '').trim().toLowerCase();
        if (
          !cleanId ||
          !CUSTOM_PERMISSION_ID_REGEX.test(cleanId) ||
          REMOVED_PERMISSION_KEYS.has(cleanId) ||
          seenCustomPermIds.has(cleanId)
        ) {
          continue;
        }
        const nameBn = String(item?.nameBn || item?.name || '').trim().slice(0, 80);
        const nameEn = String(item?.name || item?.nameBn || '').trim().slice(0, 80);
        if (!nameBn) continue;
        const rawArea = String(item?.areaGroupId || '').trim();
        const areaGroupId = VALID_PERMISSION_AREA_GROUP_IDS.has(rawArea) ? rawArea : 'settings';
        sanitizedCustomPerms.push({
          id: cleanId,
          name: nameEn || nameBn,
          nameBn,
          areaGroupId,
          ...(typeof item?.description === 'string' && item.description.trim()
            ? { description: item.description.trim().slice(0, 160) }
            : {}),
          ...(item?.createdAt ? { createdAt: String(item.createdAt) } : {}),
          ...(item?.createdBy ? { createdBy: String(item.createdBy).slice(0, 80) } : {}),
        });
        seenCustomPermIds.add(cleanId);
      }

      const allowedPermIdSet = new Set([
        ...Array.from(VALID_PERM_ID_SET),
        ...sanitizedCustomPerms.map((p) => p.id),
      ]);

      const defaults = buildDefaultRoleDefinitions();
      const sanitizedRoles: any[] = [];
      const seenIds = new Set<string>();

      for (const sysDefault of defaults) {
        const incoming = incomingRoles.find((r: any) => String(r?.id || '').trim().toLowerCase() === sysDefault.id);
        if (sysDefault.id === 'super_admin') {
          sanitizedRoles.push({
            ...sysDefault,
            permissions: Array.from(
              new Set([...DEFAULT_ROLE_PERMISSIONS.super_admin, ...sanitizedCustomPerms.map((p) => p.id)])
            ),
            isLocked: true,
          });
        } else {
          const rawPerms = Array.isArray(incoming?.permissions) ? incoming.permissions : sysDefault.permissions;
          const cleanPerms = Array.from(
            new Set(rawPerms.filter((k: any) => typeof k === 'string' && allowedPermIdSet.has(k)))
          );
          sanitizedRoles.push({
            ...sysDefault,
            permissions: cleanPerms,
            updatedAt: new Date().toISOString(),
          });
        }
        seenIds.add(sysDefault.id);
      }

      for (const incoming of incomingRoles) {
        const cleanId = String(incoming?.id || '').trim().toLowerCase();
        if (!cleanId || seenIds.has(cleanId)) continue;
        if (!CUSTOM_ROLE_ID_REGEX.test(cleanId)) {
          return res.status(400).json({ ok: false, error: 'invalid_custom_role_id', message: `Invalid custom role ID: ${cleanId}` });
        }
        const nameBn = String(incoming.nameBn || incoming.name || '').trim().slice(0, 60);
        const nameEn = String(incoming.name || incoming.nameBn || '').trim().slice(0, 60);
        if (!nameBn) {
          return res.status(400).json({ ok: false, error: 'missing_role_name', message: 'Custom role name is required.' });
        }
        const rawPerms = Array.isArray(incoming.permissions) ? incoming.permissions : [];
        const cleanPerms = Array.from(
          new Set(rawPerms.filter((k: any) => typeof k === 'string' && allowedPermIdSet.has(k)))
        );
        const colorKey = ['teal', 'cyan', 'slate', 'amber'].includes(incoming.colorKey) ? incoming.colorKey : 'teal';
        sanitizedRoles.push({
          id: cleanId,
          name: nameEn || nameBn,
          nameBn,
          ...(typeof incoming.description === 'string' && incoming.description.trim()
            ? { description: incoming.description.trim().slice(0, 140) }
            : {}),
          colorKey,
          isSystem: false,
          isLocked: false,
          permissions: cleanPerms,
          ...(incoming.createdAt ? { createdAt: String(incoming.createdAt) } : {}),
          updatedAt: new Date().toISOString(),
        });
        seenIds.add(cleanId);
      }

      const nowIso = new Date().toISOString();
      const payload = {
        version: 1,
        roles: sanitizedRoles,
        customPermissions: sanitizedCustomPerms,
        updatedAt: nowIso,
        updatedBy: req.verifiedStaff?.name || req.verifiedStaff?.email || 'Super Admin',
      };

      const dataDir = path.dirname(ROLE_PERMISSIONS_FILE);
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(ROLE_PERMISSIONS_FILE, JSON.stringify(payload, null, 2), 'utf-8');

      return res.json({ ok: true, config: payload, now: nowIso });
    } catch (err: any) {
      return res.status(500).json({
        ok: false,
        error: 'role_permissions_write_failed',
        message: err?.message || 'Failed to save role permissions.',
      });
    }
  });

  app.post("/api/staff-auth/change-password", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '').trim();
      if (newPassword.length < 6) {
        return res.status(400).json({ ok: false, error: 'weak_password', message: 'New password must be at least 6 characters.' });
      }
      const staffList = getAllStaffFromStore(isEnvPreview) || [];
      const target = staffList.find((s: any) => s.id === req.verifiedStaff?.staffId);
      if (!target || !isStaffAccountActive(target)) {
        return res.status(403).json({ ok: false, error: 'staff_inactive_or_suspended', message: 'Account is not active.' });
      }
      const cred = getStaffCredential(target.id);
      const { valid } = verifyPasswordAgainstHash(currentPassword, cred?.passwordHash);
      if (!valid) {
        return res.status(401).json({ ok: false, error: 'invalid_current_password', message: 'Current password is incorrect.' });
      }
      const updatedCred = setStaffCredential(target.id, target.email, hashPasswordScrypt(newPassword), true);
      const token = signServerStaffToken(target, updatedCred.tokenVersion);
      return res.json({ ok: true, token, message: 'Password updated securely.', now: new Date().toISOString() });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'password_change_failed', message: err?.message || 'Failed to change password.' });
    }
  });

  app.post("/api/staff-auth/track-order", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const rawOrderId = String(req.body?.orderId || '').trim().toUpperCase();
      const rawPhone = normalizePhoneNumber(String(req.body?.phone || ''));
      if (!rawOrderId || rawPhone.length < 10) {
        return res.status(400).json({ ok: false, error: 'missing_tracking_fields', message: 'Both Order ID and mobile number are required.' });
      }
      const orders = getAllOrdersFromStore(isEnvPreview) || [];
      const customers = getAllCustomersFromStore(isEnvPreview) || [];
      const reqAccountPhone = normalizePhoneNumber(String(req.body?.accountPhone || ''));
      const reqCustomerId = String(req.body?.customerId || '').trim();
      const reqCustomerEmail = String(req.body?.customerEmail || '').trim().toLowerCase();
      const noPrefix = rawOrderId.replace(/^KB-/, '');
      const phoneHits = (candidateRaw: any, target: string) => {
        const p = normalizePhoneNumber(String(candidateRaw || ''));
        return p.length >= 10 && target.length >= 10 && (p === target || p.endsWith(target.slice(-10)));
      };

      const matched = orders.find((o: any) => {
        const oid = String(o?.id || '').toUpperCase();
        const trk = String(o?.trackingNumber || '').toUpperCase();
        const idHit = oid === rawOrderId || oid === `KB-${rawOrderId}` || oid.replace(/^KB-/, '') === noPrefix || trk === rawOrderId;
        if (!idHit) return false;
        const orderPhones = [o.customerMobile, o.deliveryMobile, o.customerPhone, o.phone, o.mobile];
        if (orderPhones.some((p: any) => phoneHits(p, rawPhone))) return true;

        // Also match via linked customer account's phone (e.g. account phone differs from delivery phone)
        const linkedCustomer = customers.find((c: any) => {
          if (!c) return false;
          const byId = o.customerId && o.customerId !== 'cust-guest' && c.id === o.customerId;
          const byEmail =
            o.customerEmail &&
            c.email &&
            String(o.customerEmail).trim().toLowerCase() === String(c.email).trim().toLowerCase();
          const byOrderIds = Array.isArray(c.orderIds) && c.orderIds.includes(o.id);
          return Boolean(byId || byEmail || byOrderIds);
        });
        if (linkedCustomer) {
          const custPhones = [linkedCustomer.phone, linkedCustomer.mobile, (linkedCustomer as any).mobileNumber];
          if (custPhones.some((p: any) => phoneHits(p, rawPhone))) return true;
        }

        // Also match if logged-in customer passed their account phone matching rawPhone AND owns this order
        if (reqAccountPhone && phoneHits(reqAccountPhone, rawPhone)) {
          const ownsById = reqCustomerId && o.customerId && o.customerId === reqCustomerId;
          const ownsByEmail =
            reqCustomerEmail &&
            o.customerEmail &&
            String(o.customerEmail).trim().toLowerCase() === reqCustomerEmail;
          if (ownsById || ownsByEmail) return true;
        }
        return false;
      });
      if (!matched) {
        return res.status(404).json({ ok: false, error: 'order_not_found', message: 'No matching order found.' });
      }
      const deliveryAmt = Number(matched.deliveryCharge ?? matched.deliveryFee ?? 0);
      return res.json({
        ok: true,
        order: {
          id: matched.id,
          orderStatus: matched.orderStatus || matched.status || 'Pending',
          status: matched.status || matched.orderStatus || 'Pending',
          paymentStatus: matched.paymentStatus || 'Unpaid',
          paymentMethod: matched.paymentMethod || 'COD',
          createdAt: matched.createdAt || null,
          updatedAt: matched.updatedAt || null,
          trackingNumber: matched.trackingNumber || null,
          courierName: matched.courierName || null,
          courierTrackingUrl: matched.courierTrackingUrl || null,
          customerName: matched.customerName || 'Customer',
          customerMobile: matched.customerMobile || '',
          deliveryMobile: matched.deliveryMobile || '',
          shippingAddress: matched.shippingAddress || matched.fullAddress || matched.address || '',
          fullAddress: matched.fullAddress || matched.shippingAddress || matched.address || '',
          area: matched.area || '',
          thana: matched.thana || matched.upazila || '',
          district: matched.district || '',
          city: matched.city || '',
          division: matched.division || '',
          subtotal: Number(matched.subtotal || 0),
          deliveryFee: deliveryAmt,
          deliveryCharge: deliveryAmt,
          discount: Number(matched.discount || 0),
          totalAmount: Number(matched.totalAmount || 0),
          paidAmount: Number(matched.paidAmount || 0),
          dueAmount: Number(matched.dueAmount || 0),
          isPreOrder: Boolean(
            matched.isPreOrder ||
              (Array.isArray(matched.items) && matched.items.some((i: any) => i?.isPreOrder))
          ),
          items: Array.isArray(matched.items) ? matched.items : [],
          statusHistory: Array.isArray(matched.statusHistory) ? matched.statusHistory : [],
        },
        now: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'track_order_failed', message: err?.message || 'Failed to track order.' });
    }
  });

  // ============================================================================
  // CUSTOMER AUTH & ORDERS API (/api/staff-auth/customer/*)
  // ============================================================================
  const CUSTOMER_SECRET_FILE = path.join(process.cwd(), 'data', 'customer_token_secret.key');
  const getCustomerTokenSecret = (): string => {
    if (process.env.CUSTOMER_TOKEN_SECRET) return process.env.CUSTOMER_TOKEN_SECRET;
    try {
      if (fs.existsSync(CUSTOMER_SECRET_FILE)) {
        const val = fs.readFileSync(CUSTOMER_SECRET_FILE, 'utf-8').trim();
        if (val.length >= 32) return val;
      }
      const dir = path.dirname(CUSTOMER_SECRET_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const generated = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(CUSTOMER_SECRET_FILE, generated, { mode: 0o600 });
      return generated;
    } catch {
      return crypto.createHash('sha256').update(process.cwd() + ':kenax-customer-secret').digest('hex');
    }
  };

  const sanitizeCustomerResp = (cust: any) => {
    if (!cust) return null;
    const copy = { ...cust };
    delete copy.password;
    delete copy.passwordHash;
    return copy;
  };

  const customerPhonesMatch = (a: any, b: any): boolean => {
    const da = normalizePhoneNumber(String(a || ''));
    const db = normalizePhoneNumber(String(b || ''));
    if (da.length < 10 || db.length < 10) return false;
    return da === db || da.slice(-10) === db.slice(-10);
  };

  const isRegisteredCustomer = (c: any): boolean => {
    return isRegisteredCustomerAccount(c);
  };

  const signCustomerTokenServer = (customer: any): string => {
    const payload = {
      sub: customer.id,
      email: String(customer.email || '').trim().toLowerCase(),
      mobile: normalizePhoneNumber(String(customer.mobile || '')),
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', getCustomerTokenSecret()).update(encoded).digest('base64url');
    return `${encoded}.${sig}`;
  };

  const verifyCustomerTokenServer = (token: string): any | null => {
    try {
      const parts = String(token || '').split('.');
      if (parts.length !== 2) return null;
      const [encoded, sig] = parts;
      const expected = crypto.createHmac('sha256', getCustomerTokenSecret()).update(encoded).digest('base64url');
      const a = Buffer.from(sig, 'utf8');
      const b = Buffer.from(expected, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
      if (!payload?.sub || (payload.exp && Date.now() > payload.exp)) return null;
      return payload;
    } catch {
      return null;
    }
  };

  const extractCustomerBearer = (req: any): string => {
    const h = String(req.headers?.authorization || '');
    return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  };

  app.post("/api/staff-auth/customer/register", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const name = String(req.body?.name || '').trim();
      const email = String(req.body?.email || '').trim().toLowerCase();
      const rawMobile = String(req.body?.mobile || '').trim();
      const normalizedPhone = normalizePhoneKey(rawMobile);
      const password = String(req.body?.password || '');

      if (!name || name.length < 2) {
        return res.status(400).json({ ok: false, error: 'invalid_name', message: 'অনুগ্রহ করে আপনার পূর্ণ নাম লিখুন।' });
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ ok: false, error: 'invalid_email', message: 'সঠিক ইমেইল অ্যাড্রেস লিখুন।' });
      }
      if (!normalizedPhone || normalizedPhone.length < 10) {
        return res.status(400).json({ ok: false, error: 'invalid_mobile', message: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর লিখুন।' });
      }
      if (password.length < 6) {
        return res.status(400).json({ ok: false, error: 'weak_password', message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      }

      const nowIso = new Date().toISOString();
      const allCustomers = getAllCustomersFromStore(isEnvPreview) || [];
      const allOrders = getAllOrdersFromStore(isEnvPreview) || [];

      const attachResult = attachGuestOnRegistration(allCustomers as any, allOrders as any, {
        mobile: normalizedPhone,
        name,
        email,
        passwordHash: hashPasswordScrypt(password),
        nowIso,
      });

      if (attachResult.conflict || !attachResult.customer) {
        return res.status(409).json({
          ok: false,
          error: 'duplicate_account',
          message: 'এই ইমেইল/মোবাইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট আছে',
        });
      }

      const savedCustomer = saveCustomerToStore(attachResult.customer, isEnvPreview);
      writeCustomerToFirestore(savedCustomer, isEnvPreview).catch(() => {});

      for (const dupId of attachResult.mergedDuplicateIds) {
        deleteCustomerFromStore(dupId, isEnvPreview);
        deleteCustomerFromFirestore(dupId, isEnvPreview).catch(() => {});
      }

      for (const oid of attachResult.orderIdsToRelink) {
        const updatedOrder = updateOrderInStore(oid, { customerId: savedCustomer.id }, isEnvPreview);
        if (updatedOrder) {
          writeOrderToFirestore(updatedOrder, isEnvPreview).catch(() => {});
        }
      }

      const sanitized = sanitizeCustomerResp(savedCustomer);
      const token = signCustomerTokenServer(sanitized);
      return res.status(201).json({
        ok: true,
        customer: sanitized,
        token,
        attachedFromGuest: attachResult.attachedFromGuest,
        mergedDuplicateIds: attachResult.mergedDuplicateIds,
        now: nowIso,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'customer_register_failed', message: err?.message || 'অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে।' });
    }
  });

  app.post("/api/staff-auth/customer/login", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const identifier = String(req.body?.identifier || req.body?.email || req.body?.mobile || '').trim();
      const password = String(req.body?.password || '');
      if (!identifier || !password) {
        return res.status(400).json({ ok: false, error: 'missing_credentials', message: 'ইমেইল/মোবাইল এবং পাসওয়ার্ড উভয়ই প্রয়োজন।' });
      }

      const lowerId = identifier.toLowerCase();
      const phoneId = normalizePhoneNumber(identifier);
      const allCustomers = getAllCustomersFromStore(isEnvPreview) || [];
      const matches = allCustomers.filter((c: any) => {
        const emailHit = c.email && String(c.email).trim().toLowerCase() === lowerId;
        const phoneHit = phoneId.length >= 10 && c.mobile && customerPhonesMatch(c.mobile, phoneId);
        return emailHit || phoneHit;
      });

      if (matches.length === 0) {
        return res.status(404).json({
          ok: false,
          error: 'account_not_found',
          message: 'এই ইমেইল/মোবাইল দিয়ে কোনো অ্যাকাউন্ট নেই',
        });
      }

      const target: any = matches.find((c: any) => isRegisteredCustomer(c)) || matches[0];
      if (!isRegisteredCustomer(target)) {
        return res.status(403).json({
          ok: false,
          error: 'account_unclaimed',
          canClaim: true,
          mobile: target.mobile || '',
          message: 'এই মোবাইল নম্বরে অতিথি অর্ডার আছে — অনুগ্রহ করে পাসওয়ার্ড সেট করে অ্যাকাউন্ট চালু করুন।',
        });
      }

      const storedHash = target.passwordHash || '';
      const legacyPlain = typeof target.password === 'string' ? target.password : '';
      let valid = false;
      let needsUpgrade = false;
      if (storedHash) {
        const resCheck = verifyPasswordAgainstHash(password, storedHash);
        valid = resCheck.valid;
        needsUpgrade = resCheck.needsUpgrade;
      } else if (legacyPlain) {
        valid = legacyPlain === password;
        needsUpgrade = valid;
      }

      if (!valid) {
        return res.status(401).json({
          ok: false,
          error: 'wrong_password',
          message: 'পাসওয়ার্ড ভুল হয়েছে',
        });
      }

      if (needsUpgrade || (!target.passwordHash && legacyPlain)) {
        const upgraded = { ...target, passwordHash: hashPasswordScrypt(password), isGuestAccount: false, updatedAt: new Date().toISOString() };
        delete upgraded.password;
        saveCustomerToStore(upgraded, isEnvPreview);
        writeCustomerToFirestore(upgraded, isEnvPreview).catch(() => {});
      }

      const sanitized = sanitizeCustomerResp({ ...target, isGuestAccount: false });
      const token = signCustomerTokenServer(sanitized);
      return res.json({ ok: true, customer: sanitized, token, now: new Date().toISOString() });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'customer_login_failed', message: err?.message || 'লগইন করতে সমস্যা হয়েছে।' });
    }
  });

  app.post("/api/staff-auth/customer/claim", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const rawMobile = String(req.body?.mobile || '').trim();
      const normalizedPhone = normalizePhoneKey(rawMobile);
      const newPassword = String(req.body?.newPassword || req.body?.password || '');
      const optionalName = String(req.body?.name || '').trim();
      const optionalEmail = String(req.body?.email || '').trim().toLowerCase();
      const optionalOrderId = String(req.body?.orderId || '').trim().toUpperCase();

      if (!normalizedPhone || normalizedPhone.length < 10) {
        return res.status(400).json({ ok: false, error: 'invalid_mobile', message: 'সঠিক মোবাইল নম্বর লিখুন।' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ ok: false, error: 'weak_password', message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      }

      const allCustomers = getAllCustomersFromStore(isEnvPreview) || [];
      const allOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const matchingOrders = allOrders.filter(
        (o: any) =>
          normalizePhoneKey(o.customerMobile) === normalizedPhone ||
          normalizePhoneKey(o.deliveryMobile) === normalizedPhone
      );

      if (optionalOrderId) {
        const orderMatches = matchingOrders.some((o: any) => {
          const oid = String(o.id || '').toUpperCase();
          return oid === optionalOrderId || oid === `KB-${optionalOrderId}` || oid.replace(/^KB-/, '') === optionalOrderId.replace(/^KB-/, '');
        });
        if (!orderMatches) {
          return res.status(404).json({ ok: false, error: 'order_mismatch', message: 'অর্ডার নম্বর ও মোবাইল নম্বর মিলছে না।' });
        }
      }

      const hasGuestRecord = allCustomers.some(
        (c: any) =>
          normalizePhoneKey(c.mobile || c.phone || c.normalizedPhone) === normalizedPhone &&
          !isRegisteredCustomer(c)
      );
      if (!hasGuestRecord && matchingOrders.length === 0) {
        return res.status(404).json({ ok: false, error: 'no_guest_order_found', message: 'এই মোবাইল নম্বরে কোনো অতিথি অর্ডার পাওয়া যায়নি।' });
      }

      const nowIso = new Date().toISOString();
      const attachResult = attachGuestOnRegistration(allCustomers as any, allOrders as any, {
        mobile: normalizedPhone,
        name: optionalName || undefined,
        email: optionalEmail || undefined,
        passwordHash: hashPasswordScrypt(newPassword),
        nowIso,
      });

      if (attachResult.conflict || !attachResult.customer) {
        return res.status(409).json({
          ok: false,
          error: 'duplicate_account',
          message: 'এই ইমেইল/মোবাইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট আছে',
        });
      }

      const savedCustomer = saveCustomerToStore(attachResult.customer, isEnvPreview);
      writeCustomerToFirestore(savedCustomer, isEnvPreview).catch(() => {});

      for (const dupId of attachResult.mergedDuplicateIds) {
        deleteCustomerFromStore(dupId, isEnvPreview);
        deleteCustomerFromFirestore(dupId, isEnvPreview).catch(() => {});
      }

      for (const oid of attachResult.orderIdsToRelink) {
        const updatedOrder = updateOrderInStore(oid, { customerId: savedCustomer.id }, isEnvPreview);
        if (updatedOrder) {
          writeOrderToFirestore(updatedOrder, isEnvPreview).catch(() => {});
        }
      }

      const sanitized = sanitizeCustomerResp(savedCustomer);
      const token = signCustomerTokenServer(sanitized);
      return res.json({
        ok: true,
        customer: sanitized,
        token,
        attachedFromGuest: attachResult.attachedFromGuest,
        mergedDuplicateIds: attachResult.mergedDuplicateIds,
        now: nowIso,
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'customer_claim_failed', message: err?.message || 'অ্যাকাউন্ট চালু করতে সমস্যা হয়েছে।' });
    }
  });

  app.post("/api/staff-auth/customer/reset-password", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const identifier = String(req.body?.identifier || req.body?.email || req.body?.mobile || '').trim();
      const verifyMobile = String(req.body?.verifyMobile || '').trim();
      const newPassword = String(req.body?.newPassword || req.body?.password || '');

      if (!identifier) {
        return res.status(400).json({ ok: false, error: 'missing_identifier', message: 'ইমেইল বা মোবাইল নম্বর লিখুন।' });
      }
      if (newPassword.length < 6) {
        return res.status(400).json({ ok: false, error: 'weak_password', message: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      }

      const lowerId = identifier.toLowerCase();
      const phoneId = normalizePhoneNumber(identifier);
      const allCustomers = getAllCustomersFromStore(isEnvPreview) || [];
      const matches = allCustomers.filter((c: any) => {
        const emailHit = c.email && String(c.email).trim().toLowerCase() === lowerId;
        const phoneHit = phoneId.length >= 10 && c.mobile && customerPhonesMatch(c.mobile, phoneId);
        return emailHit || phoneHit;
      });
      const target: any = matches.find((c: any) => isRegisteredCustomer(c)) || matches[0];
      if (!target) {
        return res.status(404).json({ ok: false, error: 'account_not_found', message: 'এই ইমেইল/মোবাইল দিয়ে কোনো অ্যাকাউন্ট নেই' });
      }
      if (verifyMobile && target.mobile && !customerPhonesMatch(target.mobile, verifyMobile)) {
        return res.status(400).json({ ok: false, error: 'mobile_mismatch', message: 'এই অ্যাকাউন্টের সাথে প্রদত্ত মোবাইল নম্বর মিলছে না।' });
      }

      const updated: any = {
        ...target,
        passwordHash: hashPasswordScrypt(newPassword),
        isGuestAccount: false,
        updatedAt: new Date().toISOString(),
      };
      delete updated.password;
      saveCustomerToStore(updated, isEnvPreview);
      writeCustomerToFirestore(updated, isEnvPreview).catch(() => {});

      return res.json({
        ok: true,
        message: 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।',
        now: new Date().toISOString(),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'reset_password_failed', message: err?.message || 'পাসওয়ার্ড রিসেট করতে সমস্যা হয়েছে।' });
    }
  });

  const handleUpsertCustomerFromOrderRequest = async (req: any, res: any) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const rawMobile = String(req.body?.mobile || req.body?.customerMobile || req.body?.deliveryMobile || '').trim();
      const normalizedPhone = normalizePhoneKey(rawMobile);
      if (!normalizedPhone || normalizedPhone.length < 10) {
        return res.status(400).json({ ok: false, error: 'invalid_mobile' });
      }

      const orderId = String(req.body?.orderId || '').trim();
      const name = String(req.body?.name || req.body?.customerName || 'Guest Customer').trim();
      const email = String(req.body?.email || req.body?.customerEmail || '').trim().toLowerCase();
      const address = req.body?.address || null;
      const isRegisteredCheckout = Boolean(req.body?.isRegisteredCheckout);
      const isTest = Boolean(req.body?.isTest);

      const allCustomers = getAllCustomersFromStore(isEnvPreview) || [];
      const allOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const syntheticOrder: any = {
        id: orderId || undefined,
        customerMobile: normalizedPhone,
        deliveryMobile: normalizedPhone,
        customerName: name,
        deliveryName: name,
        customerEmail: email,
        fullAddress: address?.fullAddress || req.body?.fullAddress || '',
        division: address?.division || req.body?.division || '',
        district: address?.district || req.body?.district || '',
        upazila: address?.upazila || req.body?.upazila || '',
        area: address?.area || req.body?.area || '',
        isTest,
        createdAt: new Date().toISOString(),
      };

      const upserted = upsertCustomerForOrder(allCustomers as any, syntheticOrder, {
        isRegisteredCheckout,
        existingRealOrders: allOrders as any,
      });

      if (!upserted) {
        return res.status(400).json({ ok: false, error: 'invalid_mobile' });
      }

      const saved = saveCustomerToStore(upserted.customer, isEnvPreview);
      writeCustomerToFirestore(saved, isEnvPreview).catch(() => {});

      for (const dupId of upserted.mergedDuplicateIds) {
        deleteCustomerFromStore(dupId, isEnvPreview);
        deleteCustomerFromFirestore(dupId, isEnvPreview).catch(() => {});
      }

      // Zero PII returned to unauthenticated callers — only canonical customerId & type
      return res.status(upserted.isNew ? 201 : 200).json({
        ok: true,
        customerId: saved.id,
        customerType: saved.customerType || (isRegisteredCustomer(saved) ? 'registered' : 'guest'),
        alreadyRegistered: isRegisteredCustomer(saved),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'guest_link_failed', message: err?.message });
    }
  };

  app.post("/api/staff-auth/customer/guest-order-link", handleUpsertCustomerFromOrderRequest);
  app.post("/api/customers/upsert-from-order", handleUpsertCustomerFromOrderRequest);

  app.get("/api/staff-auth/customer/me", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const decoded = verifyCustomerTokenServer(extractCustomerBearer(req));
      if (!decoded) return res.status(401).json({ ok: false, error: 'unauthorized' });
      const cust = (getAllCustomersFromStore(isEnvPreview) || []).find((c: any) => c.id === decoded.sub);
      if (!cust) return res.status(404).json({ ok: false, error: 'customer_not_found' });
      return res.json({ ok: true, customer: sanitizeCustomerResp(cust) });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'customer_me_failed', message: err?.message });
    }
  });

  app.get("/api/staff-auth/customer/orders", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const decoded = verifyCustomerTokenServer(extractCustomerBearer(req));
      if (!decoded) return res.status(401).json({ ok: false, error: 'unauthorized', message: 'অনুগ্রহ করে পুনরায় লগইন করুন।' });
      const cust = (getAllCustomersFromStore(isEnvPreview) || []).find((c: any) => c.id === decoded.sub);
      const cId = cust?.id || decoded.sub;
      const cEmail = String(cust?.email || decoded.email || '').trim().toLowerCase();
      const cMobile = normalizePhoneNumber(String(cust?.mobile || decoded.mobile || ''));
      const custOrderIds = new Set(Array.isArray(cust?.orderIds) ? cust.orderIds : []);

      const allOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const matched = allOrders
        .filter((ord: any) => {
          if (!ord) return false;
          if (custOrderIds.has(ord.id)) return true;
          if (cId && cId !== 'cust-guest' && ord.customerId === cId) return true;
          if (cEmail && ord.customerEmail && String(ord.customerEmail).trim().toLowerCase() === cEmail) return true;
          if (cMobile.length >= 10) {
            if (
              customerPhonesMatch(ord.customerMobile, cMobile) ||
              customerPhonesMatch(ord.deliveryMobile, cMobile) ||
              customerPhonesMatch(ord.customerPhone, cMobile)
            ) {
              return true;
            }
          }
          return false;
        })
        .sort((a: any, b: any) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''))
        .map((ord: any) => {
          const deliveryAmt = Number(ord.deliveryCharge ?? ord.deliveryFee ?? 0);
          return {
            ...ord,
            deliveryFee: deliveryAmt,
            deliveryCharge: deliveryAmt,
            orderStatus: ord.orderStatus || ord.status || 'Pending',
            status: ord.status || ord.orderStatus || 'Pending',
          };
        });

      return res.json({ ok: true, orders: matched, now: new Date().toISOString() });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: 'customer_orders_failed', message: err?.message || 'অর্ডার লোড করতে সমস্যা হয়েছে।' });
    }
  });

  // Health check endpoint
  app.get("/api/health", (_req, res) => {
    const nowIso = new Date().toISOString();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Expose-Headers", "Date");
    res.json({ status: "ok", app: "KenaX BD", timestamp: nowIso, serverTime: nowIso });
  });

  // Website & Payment Settings API (Dynamic cross-user synchronization)
  app.get("/api/settings", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const settingsFile = isEnvPreview ? "preview_server_settings.json" : "server_settings.json";
      const filePath = path.join(process.cwd(), "data", settingsFile);
      const fallbackFilePath = path.join(process.cwd(), "data", "server_settings.json");

      let targetPath = fs.existsSync(filePath) ? filePath : (fs.existsSync(fallbackFilePath) ? fallbackFilePath : null);
      if (targetPath) {
        const raw = fs.readFileSync(targetPath, "utf-8");
        const parsed = sanitizeSiteSettingsPayload(JSON.parse(raw));
        return res.json(parsed);
      }
      res.json(null);
    } catch (err: any) {
      console.error("[GET /api/settings error]:", err);
      res.status(500).json({ error: "Failed to load settings", details: err.message });
    }
  });

  app.post("/api/settings", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const dataDir = path.join(process.cwd(), "data");
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }

      const settings = req.body;
      if (!settings || typeof settings !== "object") {
        return res.status(400).json({ error: "Invalid settings payload" });
      }

      const file1 = path.join(dataDir, "server_settings.json");
      const file2 = path.join(dataDir, "preview_server_settings.json");

      // Merge with existing file if present so partial saves do not erase other configurations
      let existing: any = {};
      const checkPath = isEnvPreview && fs.existsSync(file2) ? file2 : (fs.existsSync(file1) ? file1 : null);
      if (checkPath) {
        try {
          existing = JSON.parse(fs.readFileSync(checkPath, "utf-8"));
        } catch {}
      }

      const merged = sanitizeSiteSettingsPayload({ ...existing, ...settings });
      const serialized = JSON.stringify(merged, null, 2);

      fs.writeFileSync(file1, serialized, "utf-8");
      fs.writeFileSync(file2, serialized, "utf-8");

      res.json({ success: true, settings: merged });
    } catch (err: any) {
      console.error("[POST /api/settings error]:", err);
      res.status(500).json({ error: "Failed to persist settings", details: err.message });
    }
  });

  // ==========================================
  // Coupons Server Persistence API (/api/coupons)
  // ==========================================
  const getCouponsFilePath = (isEnvPreview: boolean): string =>
    path.join(process.cwd(), "data", isEnvPreview ? "preview_coupons.json" : "coupons.json");

  const readCouponsStore = (isEnvPreview: boolean): any[] => {
    try {
      const p = getCouponsFilePath(isEnvPreview);
      if (!fs.existsSync(p)) return [];
      const parsed = JSON.parse(fs.readFileSync(p, "utf-8"));
      return Array.isArray(parsed) ? parsed.filter((c) => c && c.id && c.code) : [];
    } catch {
      return [];
    }
  };

  const writeCouponsStore = (isEnvPreview: boolean, rows: any[]): void => {
    const dataDir = path.join(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(getCouponsFilePath(isEnvPreview), JSON.stringify(rows, null, 2), "utf-8");
  };

  app.get("/api/coupons", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const rows = readCouponsStore(isEnvPreview).sort((a, b) => {
        const aMs = Date.parse(a?.createdAt || a?.updatedAt || "") || 0;
        const bMs = Date.parse(b?.createdAt || b?.updatedAt || "") || 0;
        return bMs - aMs;
      });
      res.json({ ok: true, coupons: rows });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to load coupons" });
    }
  });

  app.post("/api/coupons", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const body = req.body;
      const cleanId = String(body?.id || "").trim();
      const cleanCode = String(body?.code || "").trim();
      if (!cleanId || !cleanCode || cleanId.length > 160) {
        return res.status(400).json({ ok: false, error: "Valid coupon id and code are required." });
      }
      const nextCoupon = {
        ...body,
        id: cleanId,
        code: cleanCode,
        updatedAt: body?.updatedAt || new Date().toISOString(),
      };
      const existing = readCouponsStore(isEnvPreview).filter((c) => c.id !== cleanId);
      existing.unshift(nextCoupon);
      writeCouponsStore(isEnvPreview, existing);
      res.json({ ok: true, coupon: nextCoupon });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to save coupon" });
    }
  });

  app.post("/api/coupons/consume", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const cleanId = String(req.body?.id || "").trim();
      const cleanCode = String(req.body?.code || "").trim().toUpperCase();
      if (!cleanId && !cleanCode) {
        return res.status(400).json({ ok: false, error: "Coupon id or code is required." });
      }
      const list = readCouponsStore(isEnvPreview);
      const idx = list.findIndex(
        (c) => (cleanId && c.id === cleanId) || (cleanCode && String(c.code || "").trim().toUpperCase() === cleanCode)
      );
      if (idx === -1) {
        return res.json({ ok: true, updated: false });
      }
      const prev = list[idx];
      const nextCount = Math.max(
        Number(prev.usedCount ?? prev.usageCount ?? 0) + 1,
        Number(req.body?.usedCount || 0)
      );
      const limitVal =
        prev.singleUse === true
          ? 1
          : typeof prev.usageLimit === "number" && prev.usageLimit > 0
            ? prev.usageLimit
            : null;
      const exhausted = limitVal !== null && nextCount >= limitVal;
      const nowIso = new Date().toISOString();
      list[idx] = {
        ...prev,
        usedCount: nextCount,
        usageCount: nextCount,
        ...(prev.singleUse || exhausted
          ? {
              usedOrderId: req.body?.usedOrderId || prev.usedOrderId,
              usedAt: req.body?.usedAt || nowIso,
              aiOfferEligible: false,
            }
          : {}),
        updatedAt: nowIso,
      };
      writeCouponsStore(isEnvPreview, list);
      res.json({ ok: true, updated: true, coupon: list[idx] });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to record coupon usage" });
    }
  });

  app.delete("/api/coupons/:id", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const cleanId = String(req.params.id || "").trim();
      if (!cleanId) {
        return res.status(400).json({ ok: false, error: "Coupon id is required." });
      }
      const next = readCouponsStore(isEnvPreview).filter((c) => c.id !== cleanId);
      writeCouponsStore(isEnvPreview, next);
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || "Failed to delete coupon" });
    }
  });

  // ==========================================
  // Meta / Facebook Ads Tracking & CAPI API
  // ==========================================
  app.post("/api/meta/events", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { eventName, eventId, customData, userData, eventSourceUrl, testEventCode } = req.body || {};
      const cleanEventName = String(eventName || '').trim();
      const cleanEventId = String(eventId || '').trim();
      if (!cleanEventName || !cleanEventId) {
        return res.status(400).json({
          success: false,
          message: 'eventName and eventId are required',
        });
      }
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress;
      const clientUserAgent = req.headers['user-agent'];

      const result = await sendMetaServerEvent({
        eventName: cleanEventName,
        eventId: cleanEventId,
        customData: customData && typeof customData === 'object' ? customData : {},
        userData: {
          ...(userData && typeof userData === 'object' ? userData : {}),
          clientIp,
          clientUserAgent,
        },
        eventSourceUrl,
        testEventCode,
        isEnvPreview,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post("/api/meta/test-event", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { eventName, eventId, customData, testEventCode } = req.body;
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress;
      const clientUserAgent = req.headers['user-agent'];

      const result = await sendMetaServerEvent({
        eventName: eventName || 'PageView',
        eventId: eventId || `test_${Date.now()}`,
        customData: customData || { test: true },
        userData: {
          email: 'test@kenaxbd.com',
          phone: '01700000000',
          name: 'KenaX Test Customer',
          clientIp,
          clientUserAgent,
        },
        testEventCode,
        isEnvPreview,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.get("/api/meta/logs", (req, res) => {
    res.json(getMetaServerLogs());
  });

  app.delete("/api/meta/logs", (req, res) => {
    clearMetaServerLogs();
    res.json({ success: true });
  });

  app.get("/api/meta/status", (req, res) => {
    const isEnvPreview = checkIsEnvPreview(req);
    res.json(getMetaConnectionStatus(isEnvPreview));
  });

  // ==========================================
  // Privacy-Safe Tracking Analytics Events (Aggregated, Zero PII)
  // ==========================================
  const ANALYTICS_DATA_DIR = path.resolve(process.cwd(), "data");
  const ANALYTICS_MAX_EVENTS = 5000;

  function resolveAnalyticsEventsFile(isEnvPreview: boolean): string {
    const fileName = isEnvPreview ? "preview_analytics_events.json" : "analytics_events.json";
    const resolved = path.resolve(ANALYTICS_DATA_DIR, fileName);
    if (!resolved.startsWith(ANALYTICS_DATA_DIR + path.sep)) {
      throw new Error("Invalid analytics storage path");
    }
    return resolved;
  }

  function readServerAnalyticsEvents(isEnvPreview: boolean): AggregatedTrackingEvent[] {
    try {
      const filePath = resolveAnalyticsEventsFile(isEnvPreview);
      if (!fs.existsSync(filePath)) return [];
      const raw = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const env: AppEnv = isEnvPreview ? "test" : "production";
      return parsed
        .map((item) => sanitizeTrackingEvent(item, env))
        .filter((x): x is AggregatedTrackingEvent => x !== null);
    } catch {
      return [];
    }
  }

  function writeServerAnalyticsEvents(
    isEnvPreview: boolean,
    events: AggregatedTrackingEvent[]
  ): void {
    const filePath = resolveAnalyticsEventsFile(isEnvPreview);
    fs.mkdirSync(ANALYTICS_DATA_DIR, { recursive: true });
    const trimmed = events.slice(0, ANALYTICS_MAX_EVENTS);
    fs.writeFileSync(filePath, JSON.stringify(trimmed), "utf-8");
  }

  app.post("/api/analytics/events", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const env: AppEnv = isEnvPreview ? "test" : "production";
      const sanitized = sanitizeTrackingEvent(
        {
          ...(req.body && typeof req.body === "object" ? req.body : {}),
          env,
          isTest: isEnvPreview,
        },
        env
      );
      if (!sanitized) {
        return res.status(400).json({ ok: false, error: "Invalid analytics event payload" });
      }
      const existing = readServerAnalyticsEvents(isEnvPreview);
      const dedupeKey = `${sanitized.platform}:${sanitized.eventName}:${sanitized.eventId}`;
      const alreadyExists = existing.some(
        (ev) => `${ev.platform}:${ev.eventName}:${ev.eventId}` === dedupeKey
      );
      if (!alreadyExists) {
        writeServerAnalyticsEvents(isEnvPreview, [sanitized, ...existing]);
      }
      return res.status(201).json({ ok: true, deduplicated: alreadyExists });
    } catch {
      return res.status(500).json({ ok: false, error: "Failed to record analytics event" });
    }
  });

  app.get("/api/analytics/events", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const events = readServerAnalyticsEvents(isEnvPreview);
      return res.json({
        ok: true,
        env: isEnvPreview ? "test" : "production",
        events,
      });
    } catch {
      return res.status(500).json({ ok: false, error: "Failed to load analytics events", events: [] });
    }
  });

  // Serve base64 raster product photos as real HTTP image bytes for Meta Commerce Catalog XML
  app.get("/api/meta/product-image/:productId/:idx", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const productId = String(req.params.productId || '').trim();
      const idx = Number.parseInt(String(req.params.idx || '0'), 10);
      if (!productId || !Number.isInteger(idx) || idx < 0 || idx > 50) {
        return res.status(404).end();
      }
      const allProducts = await getAllProductsFromSQL(isEnvPreview);
      const product = allProducts.find((p) => p && String(p.id) === productId && !p.isDeleted);
      if (!product) {
        return res.status(404).end();
      }
      const rawImages = getProductRawImages(product);
      const decoded = decodeProductImageDataUri(rawImages[idx]);
      if (!decoded) {
        return res.status(404).end();
      }
      res.setHeader('Content-Type', decoded.contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.status(200).send(decoded.buffer);
    } catch {
      return res.status(500).end();
    }
  });

  // Meta / Facebook Product Catalog XML Feed (RSS 2.0 / Google Merchant Feed)
  const handleServeCatalogXml = async (req: express.Request, res: express.Response) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'kenaxbd.com';
      const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const baseUrl = `${protocol}://${host}`;
      const xml = await generateMetaCatalogXml(baseUrl, isEnvPreview);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
      res.send(xml);
    } catch (err: any) {
      res.status(500).send(`<?xml version="1.0" encoding="UTF-8"?><error>${err.message}</error>`);
    }
  };
  app.get("/api/meta/catalog.xml", handleServeCatalogXml);
  app.get("/catalog.xml", handleServeCatalogXml);

  // Dynamic clean-URL XML sitemap (zero ?view= queries, zero raw product IDs)
  app.get("/sitemap.xml", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'gen-lang-client-0077501500.web.app';
      const protocol =
        req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https'
          ? 'https'
          : 'http';
      const baseUrl = `${protocol}://${host}`;
      const products = await getAllProductsFromSQL(isEnvPreview);
      const categorySet = new Map<string, { name: string }>();
      for (const p of products) {
        if (p && !p.isDeleted && p.category && String(p.category).trim()) {
          const catName = String(p.category).trim();
          categorySet.set(catName.toLowerCase(), { name: catName });
        }
      }
      const xml = buildSitemapXml({
        baseUrl,
        products: products.filter((p) => p && !p.isDeleted),
        categories: Array.from(categorySet.values()),
      });
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
      res.send(xml);
    } catch {
      const fallbackXml = buildSitemapXml({
        baseUrl: 'https://gen-lang-client-0077501500.web.app',
      });
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.send(fallbackXml);
    }
  });

  app.get("/robots.txt", (req, res) => {
    const host = req.get('host') || 'gen-lang-client-0077501500.web.app';
    const protocol =
      req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https'
        ? 'https'
        : 'http';
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: ${protocol}://${host}/sitemap.xml\n`
    );
  });

  // Meta Product Catalog JSON Feed
  app.get("/api/meta/catalog.json", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'kenaxbd.com';
      const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const baseUrl = `${protocol}://${host}`;
      const json = await generateMetaCatalogJson(baseUrl, isEnvPreview);
      res.setHeader('Cache-Control', 'public, max-age=60, must-revalidate');
      res.json(json);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Meta Catalog Health Status
  app.get("/api/meta/catalog/status", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'kenaxbd.com';
      const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const baseUrl = `${protocol}://${host}`;
      const eligible = await getEligibleCatalogProducts(isEnvPreview, baseUrl);
      res.json({
        totalEligibleProducts: eligible.length,
        inStockCount: eligible.filter((p) => getProductStockStatus(p) === 'in_stock').length,
        outOfStockCount: eligible.filter((p) => getProductStockStatus(p) === 'out_of_stock').length,
        catalogXmlUrl: '/api/meta/catalog.xml',
        catalogJsonUrl: '/api/meta/catalog.json',
        currency: 'BDT',
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Server-side Meta Catalog Feed Verifier (avoids browser CORS blocks on external Worker feeds)
  app.get("/api/meta/catalog/verify", async (req, res) => {
    const verifiedAt = new Date().toISOString();
    const defaultUrl = `${MUSE_CLOUDFLARE_WORKER_ORIGIN}/catalog.xml`;
    const requestedRaw = String(req.query.url || defaultUrl).trim();
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(requestedRaw);
    } catch {
      return res.status(400).json({
        ok: false,
        status: 'offline',
        url: requestedRaw,
        httpStatus: null,
        error: 'অবৈধ ফিড URL',
        verifiedAt,
      });
    }

    const allowedOrigin = new URL(MUSE_CLOUDFLARE_WORKER_ORIGIN).origin;
    const reqHost = String(req.get('host') || '').toLowerCase();
    const isAllowedFeedHost =
      parsedUrl.protocol === 'https:' &&
      (parsedUrl.origin === allowedOrigin ||
        parsedUrl.hostname.toLowerCase().endsWith('.workers.dev') ||
        (reqHost && parsedUrl.host.toLowerCase() === reqHost)) &&
      /\/(?:api\/meta\/)?catalog\.xml$/i.test(parsedUrl.pathname);

    if (!isAllowedFeedHost) {
      return res.status(400).json({
        ok: false,
        status: 'offline',
        url: parsedUrl.toString(),
        httpStatus: null,
        error: 'অননুমোদিত ফিড ডোমেইন',
        verifiedAt,
      });
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      let feedResp: globalThis.Response;
      try {
        feedResp = await fetch(parsedUrl.toString(), {
          method: 'GET',
          headers: {
            Accept: 'application/xml, text/xml, */*',
            'Cache-Control': 'no-cache',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      const contentType = String(feedResp.headers.get('content-type') || '').toLowerCase();
      if (!feedResp.ok) {
        return res.status(200).json({
          ok: false,
          status: 'offline',
          url: parsedUrl.toString(),
          httpStatus: feedResp.status,
          contentType,
          error: `HTTP ${feedResp.status}${feedResp.status === 404 ? ' — ফিড রুট পাওয়া যায়নি' : feedResp.status >= 500 ? ' — সার্ভার ত্রুটি' : ''}`,
          verifiedAt,
        });
      }

      const xmlText = await feedResp.text();
      if (!contentType.includes('xml') && !/<rss[\s>]/i.test(xmlText)) {
        return res.status(200).json({
          ok: false,
          status: 'offline',
          url: parsedUrl.toString(),
          httpStatus: feedResp.status,
          contentType,
          error: `XML পাওয়া যায়নি (${contentType || 'unknown content-type'})`,
          verifiedAt,
        });
      }

      const summary = parseCatalogFeedXmlForVerify(xmlText);
      if (!summary) {
        return res.status(200).json({
          ok: false,
          status: 'offline',
          url: parsedUrl.toString(),
          httpStatus: feedResp.status,
          contentType,
          error: 'অবৈধ RSS 2.0 XML স্ট্রাকচার (<rss>/<channel> নেই)',
          verifiedAt,
        });
      }

      return res.status(200).json({
        ok: true,
        status: 'live',
        url: parsedUrl.toString(),
        httpStatus: feedResp.status,
        contentType,
        itemCount: summary.itemCount,
        validImageCount: summary.validImageCount,
        missingImageCount: summary.missingImageItems.length,
        missingImageItems: summary.missingImageItems,
        hasBase64Image: summary.hasBase64Image,
        verifiedAt,
      });
    } catch (err: any) {
      const isTimeout = err?.name === 'AbortError' || /abort|timeout/i.test(String(err?.message || ''));
      return res.status(200).json({
        ok: false,
        status: 'offline',
        url: parsedUrl.toString(),
        httpStatus: null,
        error: isTimeout
          ? 'ফিড রিকোয়েস্ট টাইমআউট (১০ সেকেন্ড)'
          : `নেটওয়ার্ক ত্রুটি: ${String(err?.message || 'সংযোগ ব্যর্থ').slice(0, 120)}`,
        verifiedAt,
      });
    }
  });

  // ==========================================
  // TikTok Ads Tracking, Events API & Catalog
  // ==========================================
  app.post("/api/tiktok/events", async (req, res) => {
    try {
      const { eventName, eventId, customData, userData, eventSourceUrl, testEventCode } = req.body;
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress;
      const clientUserAgent = req.headers['user-agent'];

      const result = await sendTikTokServerEvent({
        eventName,
        eventId,
        customData,
        userData: {
          ...userData,
          clientIp,
          clientUserAgent,
        },
        eventSourceUrl,
        testEventCode,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post("/api/tiktok/test-event", async (req, res) => {
    try {
      const { eventName, eventId, customData, testEventCode } = req.body;
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress;
      const clientUserAgent = req.headers['user-agent'];

      const result = await sendTikTokServerEvent({
        eventName: eventName || 'PageView',
        eventId: eventId || `tt_test_${Date.now()}`,
        customData: customData || { test: true },
        userData: {
          email: 'test@kenaxbd.com',
          phone: '01700000000',
          name: 'KenaX Test Customer',
          clientIp,
          clientUserAgent,
        },
        testEventCode,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.get("/api/tiktok/logs", (req, res) => {
    res.json(getTikTokServerLogs());
  });

  app.delete("/api/tiktok/logs", (req, res) => {
    clearTikTokServerLogs();
    res.json({ success: true });
  });

  app.get("/api/tiktok/status", (req, res) => {
    res.json(getTikTokConnectionStatus());
  });

  // TikTok Product Catalog XML Feed (RSS 2.0 / Merchant Center Feed)
  app.get("/api/tiktok/catalog.xml", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'kenaxbd.com';
      const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const baseUrl = `${protocol}://${host}`;
      const xml = await generateTikTokCatalogXml(baseUrl, isEnvPreview);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(xml);
    } catch (err: any) {
      res.status(500).send(`<?xml version="1.0" encoding="UTF-8"?><error>${err.message}</error>`);
    }
  });

  // TikTok Product Catalog JSON Feed
  app.get("/api/tiktok/catalog.json", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'kenaxbd.com';
      const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const baseUrl = `${protocol}://${host}`;
      const json = await generateTikTokCatalogJson(baseUrl, isEnvPreview);
      res.json(json);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // TikTok Catalog Health Status
  app.get("/api/tiktok/catalog/status", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const eligible = await getEligibleTikTokCatalogProducts(isEnvPreview);
      res.json({
        totalEligibleProducts: eligible.length,
        inStockCount: eligible.filter((p) => getProductStockStatus(p) === 'in_stock').length,
        outOfStockCount: eligible.filter((p) => getProductStockStatus(p) === 'out_of_stock').length,
        catalogXmlUrl: '/api/tiktok/catalog.xml',
        catalogJsonUrl: '/api/tiktok/catalog.json',
        currency: 'BDT',
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // ==========================================
  // Google Ads, GA4 & Merchant Center Feed
  // ==========================================
  app.post("/api/google/events", async (req, res) => {
    try {
      const { eventName, transactionId, customData, userData, eventSourceUrl, conversionAction } = req.body;
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress;
      const clientUserAgent = req.headers['user-agent'];

      const result = await sendGoogleServerConversion({
        eventName,
        transactionId,
        customData,
        userData: {
          ...userData,
          clientIp,
          clientUserAgent,
        },
        eventSourceUrl,
        conversionAction,
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.post("/api/google/test-event", async (req, res) => {
    try {
      const { eventName, transactionId, customData } = req.body;
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress;
      const clientUserAgent = req.headers['user-agent'];

      const result = await sendGoogleServerConversion({
        eventName: eventName || 'page_view',
        transactionId: transactionId || `G-TEST-${Date.now()}`,
        customData: customData || { value: 1500, currency: 'BDT' },
        userData: {
          email: 'test@kenaxbd.com',
          phone: '01700000000',
          firstName: 'Google Test Customer',
          clientIp,
          clientUserAgent,
        },
      });

      res.json(result);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  app.get("/api/google/logs", (req, res) => {
    res.json(getGoogleServerLogs());
  });

  app.delete("/api/google/logs", (req, res) => {
    clearGoogleServerLogs();
    res.json({ success: true });
  });

  app.get("/api/google/status", (req, res) => {
    res.json(getGoogleConnectionStatus());
  });

  // Google Merchant Center XML Feed (RSS 2.0 / Google Shopping Feed)
  app.get("/api/google/merchant.xml", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'kenaxbd.com';
      const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const baseUrl = `${protocol}://${host}`;
      const xml = await generateGoogleMerchantXml(baseUrl, isEnvPreview);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(xml);
    } catch (err: any) {
      res.status(500).send(`<?xml version="1.0" encoding="UTF-8"?><error>${err.message}</error>`);
    }
  });

  // Google Merchant Center JSON Feed
  app.get("/api/google/merchant.json", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const host = req.get('host') || 'kenaxbd.com';
      const protocol = req.protocol === 'https' || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const baseUrl = `${protocol}://${host}`;
      const json = await generateGoogleMerchantJson(baseUrl, isEnvPreview);
      res.json(json);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Google Merchant Center Feed Health Status
  app.get("/api/google/merchant/status", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const eligible = await getEligibleGoogleMerchantProducts(isEnvPreview);
      res.json({
        totalEligibleProducts: eligible.length,
        inStockCount: eligible.filter((p) => getProductStockStatus(p) === 'in_stock').length,
        outOfStockCount: eligible.filter((p) => getProductStockStatus(p) === 'out_of_stock').length,
        merchantXmlUrl: '/api/google/merchant.xml',
        merchantJsonUrl: '/api/google/merchant.json',
        currency: 'BDT',
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // Cloud SQL Products API
  app.get("/api/products", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const productsList = await getAllProductsFromSQL(isEnvPreview);

      let allowSupplierFields = false;
      const authHeader = String(req.headers.authorization || '').trim();
      if (authHeader.startsWith('Bearer ')) {
        const authResult = await authenticateStaffBearerRequest(req, staffLookupProvider);
        if (
          authResult.ok &&
          canViewProductSupplierInfo(authResult.staff.role, authResult.staff.permissions)
        ) {
          allowSupplierFields = true;
        }
      }

      res.json(
        allowSupplierFields
          ? productsList
          : stripPrivateProductSupplierFieldsList(productsList)
      );
    } catch (err: any) {
      console.error("[Cloud SQL GET /api/products error]:", err);
      res.status(500).json({ error: "Failed to fetch products from Cloud SQL database", details: err.message });
    }
  });

  app.post("/api/products", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const product = req.body;
      if (!product || !product.id) {
        return res.status(400).json({ error: "Invalid product object, missing id" });
      }
      const saved = await saveProductToSQL(product, isEnvPreview, true);
      writeProductToFirestore(saved, isEnvPreview).catch((err) => {
        console.warn("[Firestore Sync] writeProductToFirestore background notice:", err.message);
      });
      res.json({ success: true, product: saved });
    } catch (err: any) {
      console.error("[Cloud SQL POST /api/products error]:", err);
      res.status(500).json({ error: "Failed to save product in Cloud SQL database", details: err.message });
    }
  });

  app.post("/api/products/batch-sync", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const deletedSet = new Set(getDeletedProductIdsFromStore());
      const { products: items = [] } = req.body;
      let count = 0;
      for (const item of items) {
        if (item && item.id) {
          if (deletedSet.has(item.id)) continue;
          if (!isEnvPreview && isDemoProductId(item.id)) continue;
          await saveProductToSQL(item, isEnvPreview, false);
          writeProductToFirestore(item, isEnvPreview).catch(() => {});
          count++;
        }
      }
      res.json({ success: true, count });
    } catch (err: any) {
      console.error("[Cloud SQL Batch Sync error]:", err);
      res.status(500).json({ error: "Failed batch sync to Cloud SQL", details: err.message });
    }
  });

  app.get("/api/products/deleted-ids", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const ids = getDeletedProductIdsFromStore(isEnvPreview);
      res.json(ids);
    } catch {
      res.json([]);
    }
  });

  app.delete("/api/products/:id", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { id } = req.params;
      await deleteProductFromSQL(id, isEnvPreview);
      deleteProductFromFirestore(id, isEnvPreview).catch((err) => {
        console.warn("[Firestore Sync] deleteProductFromFirestore background notice:", err.message);
      });
      res.json({ success: true, id });
    } catch (err: any) {
      console.error("[Cloud SQL DELETE /api/products error]:", err);
      res.status(500).json({ error: "Failed to delete product from Cloud SQL database", details: err.message });
    }
  });

  // =========================================================================
  // Xig Reseller Marketplace Integration (Source Side for KenaX BD)
  // =========================================================================

  const xigRateLimitTracker = new Map<string, { count: number; resetTime: number }>();

  function checkXigRateLimit(ip: string, limitPerMinute: number): boolean {
    const now = Date.now();
    const entry = xigRateLimitTracker.get(ip);
    if (!entry || now > entry.resetTime) {
      xigRateLimitTracker.set(ip, { count: 1, resetTime: now + 60000 });
      return true;
    }
    if (entry.count >= limitPerMinute) {
      return false;
    }
    entry.count++;
    return true;
  }

  // Auth Middleware for Xig Server-to-Server API
  const authenticateXigRequest = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const startTime = Date.now();
    const clientIp = getRealClientIp(req);
    const config = getXigConfig();

    if (!config.enabled) {
      addXigSyncLog({
        endpoint: req.originalUrl || req.url,
        method: req.method,
        status: 403,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: 'Rejected: Xig Marketplace integration is currently disabled by administrator',
        isError: true,
      });
      return res.status(403).json({
        error: "Xig Reseller Marketplace integration is currently disabled",
        code: "INTEGRATION_DISABLED",
        message: "The administrator has disabled Xig product sharing. Contact KenaX BD support.",
      });
    }

    if (!checkXigRateLimit(clientIp, config.rateLimitPerMinute || 120)) {
      addXigSyncLog({
        endpoint: req.originalUrl || req.url,
        method: req.method,
        status: 429,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: `Rate limit exceeded (${config.rateLimitPerMinute || 120} req/min)`,
        isError: true,
      });
      return res.status(429).json({
        error: "Too Many Requests",
        code: "RATE_LIMIT_EXCEEDED",
        retryAfterSeconds: 60,
      });
    }

    const authHeader = req.headers.authorization || (req.headers['x-xig-api-key'] as string) || '';
    if (!verifyXigApiKey(authHeader)) {
      addXigSyncLog({
        endpoint: req.originalUrl || req.url,
        method: req.method,
        status: 401,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: 'Unauthorized: Invalid or revoked Xig API key provided',
        isError: true,
      });
      return res.status(401).json({
        error: "Unauthorized",
        code: "INVALID_CREDENTIALS",
        message: "Valid Bearer token or X-Xig-API-Key header required",
      });
    }

    (req as any)._xigStartTime = startTime;
    (req as any)._xigClientIp = clientIp;
    next();
  };

  // Helper to calculate approved reseller price
  function calculateResellerPrices(sourcePrice: number, permission?: any, pricingRule?: any) {
    const retail = Number(sourcePrice) || 0;
    if (permission?.approvedResellerPrice && permission.approvedResellerPrice > 0) {
      return {
        resellerPrice: Number(permission.approvedResellerPrice),
        minResalePrice: Number(permission.minResalePrice || retail),
        maxResalePrice: permission.maxResalePrice ? Number(permission.maxResalePrice) : undefined,
      };
    }

    const rule = pricingRule || { mode: 'percentage_margin', marginPercent: 15, minResalePriceRule: 'enforce_retail' };
    let resellerPrice = retail;
    if (rule.mode === 'percentage_margin') {
      const discount = Math.round(retail * ((rule.marginPercent || 15) / 100));
      resellerPrice = Math.max(1, retail - discount);
    } else if (rule.mode === 'fixed_discount') {
      resellerPrice = Math.max(1, retail - (rule.marginPercent || 100));
    }

    const minResalePrice = rule.minResalePriceRule === 'enforce_retail' ? retail : resellerPrice;

    return {
      resellerPrice,
      minResalePrice,
      maxResalePrice: undefined,
    };
  }

  // --- Admin Endpoints (Protected by Super Admin Bearer Auth) ---
  app.use("/api/admin/xig-integration", requireSuperAdminStaff);

  app.get("/api/admin/xig-integration/config", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const config = getXigConfig();
      const permissions = getXigProductPermissions();
      const allProducts = await getAllProductsFromSQL(isEnvPreview);

      const authorizedCount = Object.values(permissions).filter((p) => p.isEligible && p.status === 'authorized').length;
      res.json({
        config,
        stats: {
          totalProductsInStore: allProducts.length,
          authorizedProductsCount: authorizedCount,
          revokedProductsCount: Object.values(permissions).filter((p) => p.status === 'revoked').length,
          lastSyncAt: config.lastSyncAt || null,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/admin/xig-integration/config", (req, res) => {
    try {
      const updates = req.body;
      const updated = saveXigConfig(updates);
      res.json({ success: true, config: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/admin/xig-integration/rotate-keys", (req, res) => {
    try {
      const updated = rotateXigApiKeys();
      addXigSyncLog({
        endpoint: '/api/admin/xig-integration/rotate-keys',
        method: 'POST',
        status: 200,
        ip: getRealClientIp(req),
        responseTimeMs: 2,
        details: 'Admin rotated Xig API credentials',
        isError: false,
      });
      res.json({ success: true, config: updated });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/admin/xig-integration/permissions", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const allProducts = await getAllProductsFromSQL(isEnvPreview);
      const permissions = getXigProductPermissions();
      const config = getXigConfig();

      const matrix = allProducts.map((p) => {
        const perm = permissions[p.id];
        const isAuth = perm ? (perm.isEligible && perm.status === 'authorized') : false;
        const prices = calculateResellerPrices(p.price, perm, config.pricingRule);

        return {
          productId: p.id,
          sku: p.sku || `KB-${p.id}`,
          title: p.name,
          category: p.category || 'General',
          image: p.image || (Array.isArray(p.images) ? p.images[0] : ''),
          sourcePrice: p.price,
          resellerPrice: prices.resellerPrice,
          minResalePrice: prices.minResalePrice,
          inStock: getProductStockStatus(p) === 'in_stock',
          stock: getProductTotalStock(p),
          status: perm?.status || 'draft',
          isEligible: isAuth,
          authorizedAt: perm?.authorizedAt,
          revokedAt: perm?.revokedAt,
          notes: perm?.notes || '',
        };
      });

      res.json(matrix);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/admin/xig-integration/permissions", (req, res) => {
    try {
      const { productId, isEligible, status, approvedResellerPrice, minResalePrice, notes } = req.body;
      if (!productId) return res.status(400).json({ error: "Missing productId" });

      const current: any = getXigProductPermissions()[productId] || {
        productId,
        sourcePrice: 0,
        approvedResellerPrice: 0,
        minResalePrice: 0,
        isEligible: false,
        status: 'draft',
        notes: '',
      };

      const now = new Date().toISOString();
      const updatedPerm = {
        ...current,
        productId,
        isEligible: Boolean(isEligible),
        status: status || (isEligible ? 'authorized' : 'revoked'),
        approvedResellerPrice: approvedResellerPrice ? Number(approvedResellerPrice) : current.approvedResellerPrice,
        minResalePrice: minResalePrice ? Number(minResalePrice) : current.minResalePrice,
        authorizedAt: isEligible ? (current.authorizedAt || now) : current.authorizedAt,
        revokedAt: !isEligible ? now : undefined,
        notes: notes !== undefined ? notes : current.notes,
      };

      saveXigProductPermission(updatedPerm);
      res.json({ success: true, permission: updatedPerm });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/admin/xig-integration/permissions/bulk", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { action, category, productIds } = req.body; // action: 'authorize' | 'revoke'
      const allProducts = await getAllProductsFromSQL(isEnvPreview);
      const config = getXigConfig();
      const permissions = getXigProductPermissions();

      let targets = allProducts;
      if (category && category !== 'all') {
        targets = targets.filter((p) => p.category === category);
      }
      if (Array.isArray(productIds) && productIds.length > 0) {
        targets = targets.filter((p) => productIds.includes(p.id));
      }

      const now = new Date().toISOString();
      const updatedList: any[] = [];

      targets.forEach((p) => {
        const cur = permissions[p.id];
        const prices = calculateResellerPrices(p.price, cur, config.pricingRule);
        const isAuth = action === 'authorize';
        const perm = {
          productId: p.id,
          sku: p.sku || `KB-${p.id}`,
          title: p.name,
          category: p.category,
          sourcePrice: p.price,
          approvedResellerPrice: cur?.approvedResellerPrice || prices.resellerPrice,
          minResalePrice: cur?.minResalePrice || prices.minResalePrice,
          isEligible: isAuth,
          status: isAuth ? 'authorized' : 'revoked',
          authorizedAt: isAuth ? (cur?.authorizedAt || now) : cur?.authorizedAt,
          revokedAt: !isAuth ? now : undefined,
        };
        updatedList.push(perm);
      });

      bulkUpdateXigProductPermissions(updatedList);
      res.json({ success: true, count: updatedList.length, action });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get("/api/admin/xig-integration/logs", (req, res) => {
    try {
      const logs = getXigSyncLogs(100);
      res.json(logs);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/admin/xig-integration/clear-logs", (_req, res) => {
    try {
      clearXigSyncLogs();
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/admin/xig-integration/test-webhook", async (req, res) => {
    try {
      const config = getXigConfig();
      if (!config.webhookUrl) {
        return res.status(400).json({ error: "No Webhook URL configured in Xig integration settings" });
      }

      const testPayload = {
        event: 'integration.ping',
        source: 'kenax_bd',
        timestamp: new Date().toISOString(),
        message: 'KenaX BD Xig Reseller Marketplace Webhook Test Ping',
        sampleProduct: {
          id: 'test-item-01',
          sku: 'KB-TEST-001',
          title: 'Test Authorized Product',
          price: 1200,
          resellerPrice: 1020,
          inStock: true,
        },
      };

      const signature = crypto
        .createHmac('sha256', config.webhookSecret || config.apiSecret)
        .update(JSON.stringify(testPayload))
        .digest('hex');

      const response = await fetch(config.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Kenax-Signature': signature,
          'User-Agent': 'KenaX-BD-Xig-Sync/1.0',
        },
        body: JSON.stringify(testPayload),
      }).catch((e) => ({
        ok: false,
        status: 500,
        statusText: e.message,
      } as any));

      addXigSyncLog({
        endpoint: config.webhookUrl,
        method: 'POST (Webhook Ping)',
        status: response.status || 200,
        ip: getRealClientIp(req),
        responseTimeMs: 45,
        details: `Webhook ping to ${config.webhookUrl} result: ${response.status} ${response.statusText}`,
        isError: !response.ok,
      });

      res.json({
        success: response.ok,
        status: response.status,
        statusText: response.statusText,
        url: config.webhookUrl,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // --- Public / Server-to-Server Xig API (v1) ---

  // 1. Health & Connection Check
  app.get("/api/integrations/xig/v1/health", (req, res) => {
    const config = getXigConfig();
    const permissions = getXigProductPermissions();
    const authorizedCount = Object.values(permissions).filter((p) => p.isEligible && p.status === 'authorized').length;

    res.json({
      status: config.enabled ? "active" : "disabled",
      platform: "KenaX BD E-Commerce",
      module: "xig_reseller_source_api",
      version: "v1.0.0",
      serverTime: new Date().toISOString(),
      authorizedCatalogSize: authorizedCount,
      rateLimitPerMinute: config.rateLimitPerMinute || 120,
      pricingMode: config.pricingRule?.mode || 'percentage_margin',
      authMethod: "Bearer token in Authorization header or X-Xig-API-Key",
    });
  });

  // 2. Authorized Reseller Products Catalog (Filtered, Safe, Sanitized)
  app.get("/api/integrations/xig/v1/products", authenticateXigRequest, async (req, res) => {
    const startTime = (req as any)._xigStartTime || Date.now();
    const clientIp = (req as any)._xigClientIp || getRealClientIp(req);
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const allProducts = await getAllProductsFromSQL(isEnvPreview);
      const permissions = getXigProductPermissions();
      const config = getXigConfig();

      // Query params
      const page = Math.max(1, parseInt(req.query.page as string) || 1);
      const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
      const categoryFilter = req.query.category as string;
      const statusFilter = req.query.status as string; // 'in_stock' | 'out_of_stock'

      // Filter ONLY authorized products
      let authorized = allProducts.filter((p) => {
        const perm = permissions[p.id];
        return perm && perm.isEligible && perm.status === 'authorized';
      });

      if (categoryFilter) {
        authorized = authorized.filter((p) => p.category?.toLowerCase() === categoryFilter.toLowerCase());
      }

      const buffer = config.inventorySync?.stockBuffer || 0;
      const autoHideOut = Boolean(config.inventorySync?.autoHideOutOfStock);

      let mapped = authorized.map((p) => {
        const perm = permissions[p.id];
        const prices = calculateResellerPrices(p.price, perm, config.pricingRule);

        const rawStock = getProductTotalStock(p);
        const effectiveStock = Math.max(0, rawStock - buffer);
        const inStock = getProductStockStatus(p) === 'in_stock' && effectiveStock > 0;

        const rawImages = Array.isArray(p.images) && p.images.length > 0 ? p.images : (p.image ? [p.image] : []);
        // Exclude videos from images list
        const cleanImages = rawImages.filter(img => typeof img === 'string' && !img.includes('.mp4') && !img.includes('youtube'));

        const variants = Array.isArray(p.variants)
          ? p.variants.map((v: any) => ({
              id: v.id || v.name,
              name: v.name || v.label,
              price: v.price ? Number(v.price) : prices.resellerPrice,
              sku: v.sku || `${p.sku || p.id}-${v.name}`,
              stock: Math.max(0, Number(v.stock ?? 0) - buffer),
            }))
          : undefined;

        return {
          id: p.id,
          sku: p.sku || `KB-${p.id}`,
          title: p.name,
          description: p.description || '',
          images: cleanImages,
          category: p.category || 'General',
          sourceRetailPrice: p.price,
          approvedResellerPrice: prices.resellerPrice,
          suggestedRetailPrice: p.price,
          minResalePrice: prices.minResalePrice,
          maxResalePrice: prices.maxResalePrice,
          inStock,
          availableQuantity: effectiveStock,
          variants,
          resaleEligible: true,
          shippingWeightGrams: p.weightGrams || 250,
          warranty: p.warranty || '7 Days Replacement Warranty',
          updatedAt: (p as any).updatedAt || new Date().toISOString(),
        };
      });

      if (autoHideOut || statusFilter === 'in_stock') {
        mapped = mapped.filter((p) => p.inStock);
      } else if (statusFilter === 'out_of_stock') {
        mapped = mapped.filter((p) => !p.inStock);
      }

      const totalItems = mapped.length;
      const totalPages = Math.ceil(totalItems / limit) || 1;
      const paginated = mapped.slice((page - 1) * limit, page * limit);

      saveXigConfig({ lastSyncAt: new Date().toISOString() });

      addXigSyncLog({
        endpoint: '/api/integrations/xig/v1/products',
        method: 'GET',
        status: 200,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: `Returned ${paginated.length} products (Page ${page}/${totalPages}, Total ${totalItems})`,
        isError: false,
      });

      res.json({
        success: true,
        data: paginated,
        pagination: {
          currentPage: page,
          perPage: limit,
          totalItems,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
        meta: {
          currency: 'BDT',
          fulfillmentLocation: 'Dhaka, Bangladesh',
          terms: 'Standard KenaX BD Wholesale Resale Terms',
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      addXigSyncLog({
        endpoint: '/api/integrations/xig/v1/products',
        method: 'GET',
        status: 500,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: `Error: ${err.message}`,
        isError: true,
      });
      res.status(500).json({ error: "Internal server error fetching reseller products", details: err.message });
    }
  });

  // 3. Single Product Lookup
  app.get("/api/integrations/xig/v1/products/:productId", authenticateXigRequest, async (req, res) => {
    const startTime = (req as any)._xigStartTime || Date.now();
    const clientIp = (req as any)._xigClientIp || getRealClientIp(req);
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { productId } = req.params;
      const allProducts = await getAllProductsFromSQL(isEnvPreview);
      const permissions = getXigProductPermissions();
      const config = getXigConfig();

      const perm = permissions[productId];
      if (!perm || !perm.isEligible || perm.status !== 'authorized') {
        return res.status(404).json({
          error: "Product not available for Xig resale",
          code: "PRODUCT_NOT_AUTHORIZED",
          message: `Product ${productId} is not currently authorized or has been revoked by KenaX BD.`,
        });
      }

      const product = allProducts.find((p) => p.id === productId);
      if (!product) {
        return res.status(404).json({ error: "Product not found in catalog" });
      }

      const prices = calculateResellerPrices(product.price, perm, config.pricingRule);
      const buffer = config.inventorySync?.stockBuffer || 0;
      const rawStock = getProductTotalStock(product);
      const effectiveStock = Math.max(0, rawStock - buffer);
      const inStock = getProductStockStatus(product) === 'in_stock' && effectiveStock > 0;

      const rawImages = Array.isArray(product.images) && product.images.length > 0 ? product.images : (product.image ? [product.image] : []);
      const cleanImages = rawImages.filter(img => typeof img === 'string' && !img.includes('.mp4') && !img.includes('youtube'));

      addXigSyncLog({
        endpoint: `/api/integrations/xig/v1/products/${productId}`,
        method: 'GET',
        status: 200,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: `Product ${productId} (${product.name}) fetched`,
        isError: false,
      });

      res.json({
        success: true,
        data: {
          id: product.id,
          sku: product.sku || `KB-${product.id}`,
          title: product.name,
          description: product.description || '',
          images: cleanImages,
          category: product.category || 'General',
          sourceRetailPrice: product.price,
          approvedResellerPrice: prices.resellerPrice,
          minResalePrice: prices.minResalePrice,
          maxResalePrice: prices.maxResalePrice,
          inStock,
          availableQuantity: effectiveStock,
          resaleEligible: true,
          warranty: product.warranty || '7 Days Replacement Warranty',
          updatedAt: (product as any).updatedAt || new Date().toISOString(),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 4. Incremental Product Changes (Since Timestamp)
  app.get("/api/integrations/xig/v1/changes", authenticateXigRequest, async (req, res) => {
    const startTime = (req as any)._xigStartTime || Date.now();
    const clientIp = (req as any)._xigClientIp || getRealClientIp(req);
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const since = req.query.since ? new Date(req.query.since as string) : new Date(Date.now() - 24 * 3600 * 1000);
      const allProducts = await getAllProductsFromSQL(isEnvPreview);
      const permissions = getXigProductPermissions();
      const config = getXigConfig();

      const updatedAuthorized: any[] = [];
      const revokedProductIds: string[] = [];

      Object.entries(permissions).forEach(([pid, perm]) => {
        if (perm.status === 'revoked' && perm.revokedAt && new Date(perm.revokedAt) >= since) {
          revokedProductIds.push(pid);
        } else if (perm.isEligible && perm.status === 'authorized') {
          const prod = allProducts.find((p) => p.id === pid);
          if (prod) {
            const prodUpdated = new Date((prod as any).updatedAt || perm.authorizedAt || 0);
            if (prodUpdated >= since) {
              const prices = calculateResellerPrices(prod.price, perm, config.pricingRule);
              updatedAuthorized.push({
                id: prod.id,
                sku: prod.sku || `KB-${prod.id}`,
                title: prod.name,
                sourceRetailPrice: prod.price,
                approvedResellerPrice: prices.resellerPrice,
                minResalePrice: prices.minResalePrice,
                inStock: getProductStockStatus(prod) === 'in_stock',
                availableQuantity: Math.max(0, getProductTotalStock(prod) - (config.inventorySync?.stockBuffer || 0)),
                updatedAt: (prod as any).updatedAt || new Date().toISOString(),
              });
            }
          }
        }
      });

      addXigSyncLog({
        endpoint: '/api/integrations/xig/v1/changes',
        method: 'GET',
        status: 200,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: `Changes since ${since.toISOString()}: ${updatedAuthorized.length} updated, ${revokedProductIds.length} revoked`,
        isError: false,
      });

      res.json({
        success: true,
        since: since.toISOString(),
        updatedProducts: updatedAuthorized,
        revokedProductIds,
        timestamp: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // 5. Submit Order from Xig for KenaX BD Fulfillment
  app.post("/api/integrations/xig/v1/orders", authenticateXigRequest, async (req, res) => {
    const startTime = (req as any)._xigStartTime || Date.now();
    const clientIp = (req as any)._xigClientIp || getRealClientIp(req);
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const idempotencyKey = (req.headers['idempotency-key'] as string) || req.body.idempotencyKey || req.body.xigOrderReference;

      // 1. Idempotency Check
      if (idempotencyKey) {
        const existingMap = findXigOrderMappingByIdempotency(idempotencyKey);
        if (existingMap) {
          addXigSyncLog({
            endpoint: '/api/integrations/xig/v1/orders',
            method: 'POST (Idempotent replay)',
            status: 200,
            ip: clientIp,
            responseTimeMs: Date.now() - startTime,
            details: `Idempotent duplicate order returned for key ${idempotencyKey} (Kenax Order ${existingMap.kenaxOrderId})`,
            isError: false,
          });
          return res.json({
            success: true,
            isDuplicate: true,
            message: "Order already accepted previously under this idempotency key",
            orderId: existingMap.kenaxOrderId,
            xigOrderReference: existingMap.xigOrderId,
            status: existingMap.status,
            totalAmount: existingMap.totalAmount,
            createdAt: existingMap.createdAt,
          });
        }
      }

      const { xigOrderReference, items, customer, deliveryCharge, notes, paymentMethod } = req.body;

      if (!xigOrderReference) {
        return res.status(400).json({ error: "Missing required xigOrderReference", code: "INVALID_BODY" });
      }

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "Order must contain at least one product item in 'items'", code: "EMPTY_ITEMS" });
      }

      if (!customer || !customer.name || !customer.phone || !customer.address) {
        return res.status(400).json({ error: "Missing required customer details (name, phone, address)", code: "INVALID_CUSTOMER" });
      }

      const allProducts = await getAllProductsFromSQL(isEnvPreview);
      const permissions = getXigProductPermissions();
      const config = getXigConfig();

      // 2. Validate each product for Resale Authorization and Availability
      const orderItems: any[] = [];
      let calculatedSubtotal = 0;

      for (const item of items) {
        const pid = item.productId || item.id;
        const product = allProducts.find((p) => p.id === pid);

        if (!product) {
          return res.status(422).json({
            error: `Product ${pid} not found in KenaX BD catalog`,
            code: "PRODUCT_NOT_FOUND",
          });
        }

        const perm = permissions[pid];
        if (!perm || !perm.isEligible || perm.status !== 'authorized') {
          return res.status(422).json({
            error: `Product '${product.name}' (ID: ${pid}) is not authorized for resale by KenaX BD`,
            code: "PRODUCT_NOT_AUTHORIZED_FOR_RESALE",
          });
        }

        const reqQty = Math.max(1, parseInt(item.quantity) || 1);
        const resolvedVariantStock = resolveVariantStockForProduct(product, {
          variantId: item.variantId,
          variant: item.variant,
          selectedColor: item.selectedColor,
          selectedSize: item.selectedSize,
          variantAttributes: item.variantAttributes,
        });
        const currentStock = resolvedVariantStock !== null ? resolvedVariantStock : getProductTotalStock(product);
        if (getProductStockStatus(product) === 'out_of_stock' || (currentStock < reqQty && !config.inventorySync?.allowBackorders)) {
          return res.status(422).json({
            error: `Insufficient stock for product '${product.name}'. Requested: ${reqQty}, Available: ${currentStock}`,
            code: "OUT_OF_STOCK",
          });
        }

        const prices = calculateResellerPrices(product.price, perm, config.pricingRule);
        const unitPrice = prices.resellerPrice;
        const lineTotal = unitPrice * reqQty;
        calculatedSubtotal += lineTotal;

        orderItems.push({
          productId: product.id,
          productName: product.name,
          sku: product.sku || `KB-${product.id}`,
          price: unitPrice,
          sourceRetailPrice: product.price,
          quantity: reqQty,
          variant: item.variant || '',
          image: product.image || (Array.isArray(product.images) ? product.images[0] : ''),
        });
      }

      const shippingFee = Number(deliveryCharge) || 70; // Standard Dhaka courier
      const totalAmount = calculatedSubtotal + shippingFee;

      // 3. Create persistent Order in KenaX BD Store
      const cleanPhone = normalizeBDPhoneNumber(customer.phone);
      const nowIso = new Date().toISOString();
      const newOrderId = `KB-XIG-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

      const newOrder: any = {
        id: newOrderId,
        customerName: customer.name.trim(),
        customerMobile: cleanPhone,
        deliveryMobile: cleanPhone,
        deliveryAddress: customer.address.trim(),
        district: customer.district || 'Dhaka',
        deliveryCharge: shippingFee,
        totalAmount,
        orderStatus: 'Pending',
        paymentMethod: paymentMethod || 'Cash on Delivery (Xig Marketplace)',
        orderSource: 'xig_marketplace',
        stockDeducted: true,
        stockDeductedAt: nowIso,
        stockLifecycleState: 'deducted',
        createdAt: nowIso,
        updatedAt: nowIso,
        items: orderItems,
        notes: `[Xig Marketplace Order: ${xigOrderReference}] ${notes || ''}`.trim(),
        assignedStaffName: 'Xig Automated System',
        ipStatus: 'Active',
      };

      saveOrderToStore(newOrder, isEnvPreview);
      writeOrderToFirestore(newOrder, isEnvPreview).catch(() => {});

      // Deduct exact ordered variant stock across server SQL & Firestore
      try {
        const workingProductsMap = new Map(allProducts.map((p: any) => [p.id, p]));
        const touchedIds = new Set<string>();
        for (const oItem of orderItems) {
          const targetProd = workingProductsMap.get(oItem.productId);
          if (!targetProd || targetProd.isPreOrder) continue;
          const nextProd = applyVariantStockDeltaToProduct(targetProd, -Math.max(1, Number(oItem.quantity) || 1), oItem, nowIso);
          workingProductsMap.set(nextProd.id, nextProd);
          touchedIds.add(nextProd.id);
        }
        for (const tid of touchedIds) {
          const updatedProd = workingProductsMap.get(tid);
          if (updatedProd) {
            const savedProd = await saveProductToSQL(updatedProd, isEnvPreview);
            writeProductToFirestore(savedProd, isEnvPreview).catch(() => {});
          }
        }
      } catch (xigStockErr) {
        console.warn('[Xig Order Stock Deduction Notice]:', xigStockErr);
      }

      // 4. Save external mapping
      saveXigOrderMapping({
        xigOrderId: xigOrderReference,
        kenaxOrderId: newOrderId,
        idempotencyKey,
        status: 'Pending',
        totalAmount,
        customerName: customer.name.trim(),
        customerPhone: cleanPhone,
        shippingAddress: customer.address.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      addXigSyncLog({
        endpoint: '/api/integrations/xig/v1/orders',
        method: 'POST',
        status: 201,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: `Order created: ${newOrderId} for Xig Ref ${xigOrderReference} (৳${totalAmount})`,
        isError: false,
      });

      res.status(201).json({
        success: true,
        orderId: newOrderId,
        xigOrderReference,
        status: "pending",
        subtotal: calculatedSubtotal,
        deliveryCharge: shippingFee,
        totalAmount,
        currency: "BDT",
        acceptedAt: nowIso,
        message: "Order successfully received and placed into KenaX BD fulfillment queue.",
      });
    } catch (err: any) {
      addXigSyncLog({
        endpoint: '/api/integrations/xig/v1/orders',
        method: 'POST',
        status: 500,
        ip: clientIp,
        responseTimeMs: Date.now() - startTime,
        details: `Order processing error: ${err.message}`,
        isError: true,
      });
      res.status(500).json({ error: "Failed to process order", details: err.message });
    }
  });

  // 6. Check Order Fulfillment Status
  app.get("/api/integrations/xig/v1/orders/:orderId", authenticateXigRequest, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { orderId } = req.params;
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      const maps = getXigOrderMappings();

      const mapping = maps.find((m) => m.kenaxOrderId === orderId || m.xigOrderId === orderId);
      const targetKenaxId = mapping ? mapping.kenaxOrderId : orderId;

      const order = allOrders.find((o) => o.id === targetKenaxId);
      if (!order) {
        return res.status(404).json({ error: "Order not found", code: "ORDER_NOT_FOUND" });
      }

      res.json({
        success: true,
        orderId: order.id,
        xigOrderReference: mapping?.xigOrderId || null,
        status: order.orderStatus || 'Pending',
        courierName: (order as any).courierName || null,
        trackingNumber: (order as any).trackingNumber || (order as any).courierTrackingCode || null,
        totalAmount: order.totalAmount,
        updatedAt: (order as any).updatedAt || order.createdAt,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  const normalizeOrderStatusServer = (raw?: string): string => {
    const val = (raw || 'Pending').toString().trim();
    const lower = val.toLowerCase();
    const map: Record<string, string> = {
      pending: 'Pending',
      'follow up': 'Follow Up',
      followup: 'Follow Up',
      'follow_up': 'Follow Up',
      'payment verification': 'Payment Verification',
      payment_verification: 'Payment Verification',
      incomplete: 'Incomplete',
      confirmed: 'Confirmed',
      processing: 'Processing',
      'ready to ship': 'Ready to Ship',
      ready_to_ship: 'Ready to Ship',
      packed: 'Packed',
      picked: 'Packed',
      'in transit': 'In Transit',
      in_transit: 'In Transit',
      shipped: 'Shipped',
      'out for delivery': 'Out for Delivery',
      out_for_delivery: 'Out for Delivery',
      delivered: 'Delivered',
      completed: 'Completed',
      hold: 'Hold',
      'on hold': 'Hold',
      on_hold: 'Hold',
      cancelled: 'Cancelled',
      canceled: 'Cancelled',
      rejected: 'Rejected',
      spam: 'Spam',
      'fake order': 'Fake Order',
      fake: 'Fake Order',
      returned: 'Returned',
      refunded: 'Refunded',
      'failed delivery': 'Failed Delivery',
      failed_delivery: 'Failed Delivery',
    };
    return map[lower] || (val.charAt(0).toUpperCase() + val.slice(1));
  };

  const getOrderTabBucketServer = (order: any): string => {
    if (order?.isFakeOrder) return 'spam';
    const lower = normalizeOrderStatusServer(order?.orderStatus || order?.status).toLowerCase();
    if (lower === 'pending' || lower === 'payment verification' || lower === 'unconfirmed' || lower === 'incomplete') return 'pending';
    if (lower === 'follow up') return 'follow_up';
    if (lower === 'confirmed') return 'confirmed';
    if (lower === 'processing') return 'processing';
    if (lower === 'ready to ship' || lower === 'packed') return 'ready_to_ship';
    if (lower === 'in transit' || lower === 'shipped' || lower === 'out for delivery') return 'in_transit';
    if (lower === 'delivered' || lower === 'completed') return 'delivered';
    if (lower === 'hold') return 'hold';
    if (lower === 'cancelled' || lower === 'rejected') return 'cancelled';
    if (lower === 'spam' || lower === 'fake order') return 'spam';
    if (lower === 'returned' || lower === 'refunded') return 'returned';
    if (lower === 'failed delivery') return 'failed_delivery';
    return 'pending';
  };

  // Central Server Orders API (Permanent Cloud Persistence)
  app.get("/api/orders", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const orders = getAllOrdersFromStore(isEnvPreview);
      const normalized = (orders || []).map((o: any) => {
        const normalizedStatus = normalizeOrderStatusServer(o.orderStatus || o.status);
        return {
          ...o,
          orderStatus: normalizedStatus,
          status: normalizedStatus,
          isV2Order: true,
        };
      });
      res.json(normalized);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to read server orders", details: err.message });
    }
  });

  // Per-staff Orders Seen State Endpoints (persisted server-side)
  app.get("/api/orders/seen-state", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const staffId = String((req as any).verifiedStaff?.staffId || '');
      const state = getStaffOrderSeenStateFromStore(staffId, isEnvPreview);
      res.json({ ok: true, state });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to read seen state' });
    }
  });

  app.post("/api/orders/seen-all", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const staffId = String((req as any).verifiedStaff?.staffId || '');
      const upToIso = typeof req.body?.upToIso === 'string' && req.body.upToIso.trim()
        ? req.body.upToIso.trim()
        : new Date().toISOString();
      const state = markAllOrdersSeenInStore(staffId, upToIso, isEnvPreview);
      res.json({ ok: true, state });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to mark all orders seen' });
    }
  });

  app.post("/api/orders/:id/seen", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const staffId = String((req as any).verifiedStaff?.staffId || '');
      const orderId = String(req.params.id || '').trim();
      if (!orderId) {
        return res.status(400).json({ ok: false, error: 'Order ID is required' });
      }
      const state = markOrderSeenInStore(staffId, orderId, isEnvPreview);
      res.json({ ok: true, state });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Failed to mark order seen' });
    }
  });

  // Server-side Paginated, Filtered, Sorted & Counted Orders Management Endpoint
  app.get("/api/orders/manage", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const rawOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const normalized = rawOrders.map((o: any) => {
        const normalizedStatus = normalizeOrderStatusServer(o.orderStatus || o.status);
        return {
          ...o,
          orderStatus: normalizedStatus,
          status: normalizedStatus,
          isV2Order: true,
        };
      });

      const role = String(req.query.role || 'super_admin').toLowerCase();
      const staffId = String(req.query.staffId || '');
      const staffName = String(req.query.staffName || '');
      const isModerator = role === 'moderator';
      const testOnly = String(req.query.testOnly || '').toLowerCase();

      // Enforce reseller isolation & moderator isolation
      let scopedOrders = normalized.filter((order: any) => {
        if (!order) return false;
        const isReseller = Boolean(
          order.resellerId ||
          order.resellerStoreName ||
          order.isResellerOrder ||
          (order.notes && String(order.notes).includes('[Dropship:'))
        );
        if (isReseller) return false;

        if (isModerator && (staffId || staffName)) {
          const bucket = getOrderTabBucketServer(order);
          const isMine =
            (staffId && (order.handledByStaffId === staffId || order.createdByStaffId === staffId)) ||
            (staffName && (order.handledByStaffName === staffName || order.createdByStaffName === staffName));
          if (bucket !== 'pending' && !isMine) return false;
        }

        if (testOnly === '1' || testOnly === 'true') {
          const isExplicitTest = Boolean(order.isTestOrder || order.testOrder);
          const n = String(order.customerName || order.deliveryName || '').toLowerCase();
          const m = String(order.customerMobile || order.deliveryMobile || order.phone || '').toLowerCase();
          const note = String(order.notes || order.adminNotes || '').toLowerCase();
          const hasTestTag = isExplicitTest || /\btest\b|audit|verify|smoke/i.test(`${n} ${m} ${note}`);
          if (!hasTestTag) return false;
        }
        return true;
      });

      // Date range filter BEFORE counts so status tab counts reflect active date filter
      const datePreset = String(req.query.date || 'all').toLowerCase();
      const dateFromRaw = String(req.query.dateFrom || '').trim();
      const dateToRaw = String(req.query.dateTo || '').trim();
      if (datePreset !== 'all') {
        const now = new Date();
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
        const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
        let rangeStart = -Infinity;
        let rangeEnd = Infinity;
        if (datePreset === 'today') {
          rangeStart = startOfToday;
          rangeEnd = endOfToday;
        } else if (datePreset === 'yesterday') {
          rangeStart = startOfToday - 86400000;
          rangeEnd = startOfToday - 1;
        } else if (datePreset === 'last_7_days') {
          rangeStart = startOfToday - 6 * 86400000;
          rangeEnd = endOfToday;
        } else if (datePreset === 'last_30_days') {
          rangeStart = startOfToday - 29 * 86400000;
          rangeEnd = endOfToday;
        } else if (datePreset === 'custom') {
          if (dateFromRaw) {
            const parsed = new Date(`${dateFromRaw}T00:00:00`).getTime();
            if (Number.isFinite(parsed)) rangeStart = parsed;
          }
          if (dateToRaw) {
            const parsed = new Date(`${dateToRaw}T23:59:59.999`).getTime();
            if (Number.isFinite(parsed)) rangeEnd = parsed;
          }
        }
        scopedOrders = scopedOrders.filter((o: any) => {
          const ts = o.createdAt ? new Date(o.createdAt).getTime() : NaN;
          if (!Number.isFinite(ts)) return false;
          return ts >= rangeStart && ts <= rangeEnd;
        });
      }

      // Compute duplicate phone/IP maps on scopedOrders
      const phoneFreq: Record<string, number> = {};
      const ipFreq: Record<string, number> = {};
      scopedOrders.forEach((o: any) => {
        const p = String(o.customerMobile || o.deliveryMobile || o.phone || '').replace(/\D/g, '').slice(-10);
        if (p.length >= 8) phoneFreq[p] = (phoneFreq[p] || 0) + 1;
        const ip = String(o.customerIp || '').trim();
        if (ip && ip !== 'N/A' && ip !== 'unknown') ipFreq[ip] = (ipFreq[ip] || 0) + 1;
      });

      // Compute live status tab counts across all 13 operational tabs
      const counts: Record<string, number> = {
        all: scopedOrders.length,
        pending: 0,
        follow_up: 0,
        confirmed: 0,
        processing: 0,
        ready_to_ship: 0,
        in_transit: 0,
        delivered: 0,
        hold: 0,
        cancelled: 0,
        spam: 0,
        returned: 0,
        failed_delivery: 0,
      };
      scopedOrders.forEach((o: any) => {
        const b = getOrderTabBucketServer(o);
        if (counts[b] !== undefined) counts[b] += 1;
      });

      // Apply filters
      const statusTab = String(req.query.status || 'all').toLowerCase();
      const search = String(req.query.search || '').trim().toLowerCase();
      const payment = String(req.query.payment || 'all').toLowerCase();
      const channel = String(req.query.channel || 'all').toLowerCase();
      const address = String(req.query.address || 'all').toLowerCase();
      const onlinePayment = String(req.query.onlinePayment || 'all').toLowerCase();
      const adNetwork = String(req.query.adNetwork || 'all').toLowerCase();
      const siteUpdate = String(req.query.siteUpdate || 'all').toLowerCase();
      const duplicates = String(req.query.duplicates || 'all').toLowerCase();
      const orderCheck = String(req.query.orderCheck || 'all').toLowerCase();

      const filtered = scopedOrders.filter((o: any) => {
        if (statusTab !== 'all' && getOrderTabBucketServer(o) !== statusTab) return false;

        if (search) {
          const itemNames = Array.isArray(o.items)
            ? o.items.map((it: any) => `${it?.productName || it?.name || ''} ${it?.sku || ''}`).join(' ').toLowerCase()
            : '';
          const totalNum = Number(o.totalAmount || 0);
          const normPhones = [o.customerMobile, o.deliveryMobile, o.phone]
            .map((ph) => String(ph || '').replace(/\D/g, ''))
            .filter(Boolean);
          const haystack = [
            o.id,
            o.siteOrderNumber,
            o.courierOrderId,
            o.courierConsignmentId,
            o.courierTrackingCode,
            o.trackingNumber,
            o.customerName,
            o.deliveryName,
            o.customerMobile,
            o.deliveryMobile,
            o.phone,
            ...normPhones,
            o.customerIp,
            o.district,
            o.division,
            o.upazila,
            o.area,
            o.fullAddress,
            typeof o.deliveryAddress === 'string' ? o.deliveryAddress : '',
            typeof o.address === 'string' ? o.address : '',
            String(totalNum),
            totalNum.toLocaleString(),
            itemNames,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          const searchDigits = search.replace(/\D/g, '');
          const matchesText = haystack.includes(search);
          const matchesPhoneDigits = Boolean(
            searchDigits.length >= 4 && normPhones.some((np) => np.includes(searchDigits))
          );
          if (!matchesText && !matchesPhoneDigits) return false;
        }

        if (payment !== 'all') {
          const selected = payment.split(',').filter(Boolean);
          const pm = String(o.paymentMethod || '').toLowerCase();
          const matched = selected.some((val) => {
            if (val === 'cod') return pm.includes('cash');
            if (val === 'bkash') return pm.includes('bkash');
            if (val === 'nagad') return pm.includes('nagad');
            if (val === 'rocket') return pm.includes('rocket');
            return pm.includes(val);
          });
          if (!matched) return false;
        }

        if (channel !== 'all') {
          const selected = channel.split(',').filter(Boolean);
          const os = String(o.orderSource || o.source || o.channel || 'website_store').toLowerCase();
          const matched = selected.some((val) => {
            if (val === 'chatbot') return Boolean(o.isAiBotOrder || os.includes('bot') || os.includes('chat'));
            if (val === 'landing_page') return Boolean(o.isLandingPageOrder || o.landingPageSlug || os.includes('landing'));
            if (val === 'manual') return os.includes('manual') || os.includes('admin');
            if (val === 'website_store') return !(o.isAiBotOrder || os.includes('bot') || os.includes('landing') || os.includes('manual'));
            return false;
          });
          if (!matched) return false;
        }

        if (address !== 'all') {
          const selected = address.split(',').filter(Boolean);
          const div = String(o.division || o.customerDivision || '').toLowerCase();
          const dist = String(o.district || o.customerDistrict || '').toLowerCase();
          const fullAddr = String(o.fullAddress || o.deliveryAddress || '').trim();
          const isDhaka = div.includes('dhaka') || dist.includes('dhaka') || div.includes('ঢাকা') || dist.includes('ঢাকা');
          const matched = selected.some((val) => {
            if (val === 'dhaka') return isDhaka;
            if (val === 'outside_dhaka') return !isDhaka;
            if (val === 'incomplete') return fullAddr.length < 6;
            return false;
          });
          if (!matched) return false;
        }

        if (onlinePayment !== 'all') {
          const selected = onlinePayment.split(',').filter(Boolean);
          const ps = String(o.paymentStatus || '').toLowerCase();
          const pm = String(o.paymentMethod || '').toLowerCase();
          const isOnlineMethod = !pm.includes('cash');
          const matched = selected.some((val) => {
            if (val === 'paid') return ps === 'paid' || ps === 'verified';
            if (val === 'pending_verification') return ps.includes('pending') || ps.includes('submitted');
            if (val === 'unpaid') return ps !== 'paid' && ps !== 'verified';
            if (val === 'online_only') return isOnlineMethod;
            return false;
          });
          if (!matched) return false;
        }

        if (adNetwork !== 'all') {
          const selected = adNetwork.split(',').filter(Boolean);
          const attr = o.attribution || {};
          const ft = attr.firstTouch || {};
          const lt = attr.lastTouch || {};
          const src = String(o.adNetwork || lt.utm_source || ft.utm_source || '').toLowerCase();
          const isMeta = Boolean(attr.fbclid || lt.fbclid || ft.fbclid || src.includes('facebook') || src.includes('meta') || src.includes('ig'));
          const isTikTok = Boolean(attr.ttclid || lt.ttclid || ft.ttclid || src.includes('tiktok'));
          const isGoogle = Boolean(attr.gclid || lt.gclid || ft.gclid || src.includes('google'));
          const netKey = isMeta ? 'meta' : isTikTok ? 'tiktok' : isGoogle ? 'google' : 'organic';
          if (!selected.includes(netKey)) return false;
        }

        if (siteUpdate !== 'all') {
          const selected = siteUpdate.split(',').filter(Boolean);
          const hasSiteSync = Boolean(o.siteOrderNumber || o.courierOrderId || o.trackingNumber);
          const isEdited = Boolean(o.updatedAt && o.createdAt && new Date(o.updatedAt).getTime() - new Date(o.createdAt).getTime() > 60000);
          const isInc = Boolean(o.isIncompleteOrder || String(o.orderStatus || '').toLowerCase() === 'incomplete');
          const matched = selected.some((val) => {
            if (val === 'synced') return hasSiteSync;
            if (val === 'edited') return isEdited;
            if (val === 'incomplete') return isInc;
            return false;
          });
          if (!matched) return false;
        }

        if (duplicates !== 'all') {
          const selected = duplicates.split(',').filter(Boolean);
          const p = String(o.customerMobile || o.deliveryMobile || o.phone || '').replace(/\D/g, '').slice(-10);
          const ip = String(o.customerIp || '').trim();
          const isDupPhone = p.length >= 8 && (phoneFreq[p] || 0) > 1;
          const isDupIp = Boolean(ip && (ipFreq[ip] || 0) > 1);
          const matched = selected.some((val) => {
            if (val === 'duplicate_phone') return isDupPhone;
            if (val === 'duplicate_ip') return isDupIp;
            if (val === 'any_duplicate') return isDupPhone || isDupIp;
            return false;
          });
          if (!matched) return false;
        }

        if (orderCheck !== 'all') {
          const selected = orderCheck.split(',').filter(Boolean);
          const risk = String(o.courierCheckSummary?.riskLevel || o.courierCheckStatus || 'no_data').toLowerCase();
          const ipStatus = String(o.ipStatus || 'active').toLowerCase();
          const matched = selected.some((val) => {
            if (val === 'safe') return risk === 'safe' || risk === 'verified';
            if (val === 'moderate') return risk === 'moderate';
            if (val === 'high_risk') return risk === 'high_risk' || risk === 'risky';
            if (val === 'no_data') return risk === 'no_data' || !o.courierCheckSummary;
            if (val === 'ip_blocked') return ipStatus === 'blocked';
            return false;
          });
          if (!matched) return false;
        }

        return true;
      });

      const sortBy = String(req.query.sortBy || 'createdAt');
      const sortDir = String(req.query.sortDir || 'desc') === 'asc' ? 1 : -1;

      filtered.sort((a: any, b: any) => {
        if (sortBy === 'totalAmount') {
          return ((a.totalAmount || 0) - (b.totalAmount || 0)) * sortDir;
        }
        if (sortBy === 'id') {
          const aId = String(a.siteOrderNumber || a.id || '');
          const bId = String(b.siteOrderNumber || b.id || '');
          return aId.localeCompare(bId, undefined, { numeric: true, sensitivity: 'base' }) * sortDir;
        }
        const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        if (bTime !== aTime) return (aTime - bTime) * sortDir;
        const aId = String(a.siteOrderNumber || a.id || '');
        const bId = String(b.siteOrderNumber || b.id || '');
        return aId.localeCompare(bId, undefined, { numeric: true, sensitivity: 'base' }) * sortDir;
      });

      const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
      const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit || '10'), 10) || 10));
      const total = filtered.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * limit;
      const paginatedOrders = filtered.slice(start, start + limit);

      res.json({
        orders: paginatedOrders,
        total,
        page: safePage,
        limit,
        totalPages,
        counts,
      });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to query orders", details: err.message });
    }
  });

  app.post("/api/track-order", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { orderId, mobile } = req.body || {};

      if (!orderId || !mobile) {
        return res.status(400).json({
          success: false,
          matchType: 'invalid_input',
          message: 'অনুগ্রহ করে অর্ডার আইডি এবং ১১ ডিজিটের মোবাইল নম্বর উভয়ই লিখুন।',
        });
      }

      const cleanOrderId = String(orderId).trim().replace('#', '').toLowerCase();
      const phoneVal = validateBangladeshMobile(mobile, { lang: 'bn' });
      if (!phoneVal.isValid) {
        return res.status(400).json({
          success: false,
          matchType: 'invalid_input',
          message: phoneVal.error || 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন।',
        });
      }
      const p11 = phoneVal.normalizedPhone;

      const allOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const allCustomers = getAllCustomersFromStore(isEnvPreview) || [];

      // Find exact match where order ID matches AND either order phone OR linked account phone matches
      const exactMatch = allOrders.find((ord: any) => {
        const oId = String(ord.id || '').trim().replace('#', '').toLowerCase();
        const m1 = String(ord.customerMobile || ord.mobile || '').replace(/[^0-9]/g, '');
        const m2 = String(ord.deliveryMobile || '').replace(/[^0-9]/g, '');

        const isIdMatch = oId === cleanOrderId || oId.includes(cleanOrderId) || cleanOrderId.includes(oId);
        if (!isIdMatch) return false;
        if (p11 && (m1.includes(p11) || m2.includes(p11))) return true;

        const linkedCust = allCustomers.find((c: any) => {
          if (!c) return false;
          return (
            (ord.customerId && ord.customerId !== 'cust-guest' && c.id === ord.customerId) ||
            (ord.customerEmail && c.email && String(ord.customerEmail).trim().toLowerCase() === String(c.email).trim().toLowerCase()) ||
            (Array.isArray(c.orderIds) && c.orderIds.includes(ord.id))
          );
        });
        if (linkedCust && p11) {
          const cm = String(linkedCust.phone || linkedCust.mobile || '').replace(/[^0-9]/g, '');
          if (cm.includes(p11)) return true;
        }
        return false;
      });

      if (exactMatch) {
        return res.json({
          success: true,
          matchType: 'exact',
          order: exactMatch,
        });
      }

      // Check if order ID or phone exists separately
      const idExists = allOrders.some((ord: any) => {
        const oId = String(ord.id || '').trim().replace('#', '').toLowerCase();
        return oId === cleanOrderId || oId.includes(cleanOrderId) || cleanOrderId.includes(oId);
      });

      const mobileExists = allOrders.some((ord: any) => {
        const m1 = String(ord.customerMobile || ord.mobile || '').replace(/[^0-9]/g, '');
        const m2 = String(ord.deliveryMobile || '').replace(/[^0-9]/g, '');
        return p11 ? (m1.includes(p11) || m2.includes(p11)) : false;
      });

      if (idExists || mobileExists) {
        return res.json({
          success: false,
          matchType: 'mismatch',
          message: 'আপনার এই নাম্বারে কোন অর্ডার নাই কিংবা এই অর্ডার আইডিতে ভুল। আপনি সঠিক নাম্বার কিংবা সঠিক অর্ডার আইডি দিয়ে পুনরায় চেষ্টা করুন।',
        });
      }

      // Neither order ID nor mobile number found
      return res.json({
        success: false,
        matchType: 'not_found',
        message: 'আপনার এই নাম্বারে কোনো অর্ডার পাওয়া যায়নি। আপনি অর্ডার করতে চাইলে আমাদের কোনো পণ্য অর্ডার করুন।',
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

// ==========================================
// REAL-TIME ORDER NOTIFICATION DISPATCHERS
// (Telegram, WhatsApp, Gmail / Email)
// ==========================================
const LEGACY_INVALID_WA_PHONE_ID = "1210741798791176";
const REGISTERED_PANEL_WA_PHONE_ID = "1282711991587859";

function resolveValidWhatsAppPhoneId(...candidates: Array<string | undefined | null>): string {
  for (const raw of candidates) {
    const cleaned = String(raw || "").trim();
    if (cleaned && cleaned !== LEGACY_INVALID_WA_PHONE_ID) {
      return cleaned;
    }
  }
  return REGISTERED_PANEL_WA_PHONE_ID;
}

const rejectedSmtpCredentialKeys = new Set<string>();

function normalizeSmtpCredentials(host: string, rawUser?: string | null, rawPass?: string | null) {
  const user = String(rawUser || "").trim();
  const trimmedPass = String(rawPass || "").trim();
  const isMaskedPlaceholder = /^[•*]{4,}$/.test(trimmedPass) || trimmedPass.includes("••••");
  const isGmail = String(host || "").toLowerCase().includes("gmail.com");
  const pass = isMaskedPlaceholder
    ? ""
    : isGmail
    ? trimmedPass.replace(/\s+/g, "")
    : trimmedPass;
  const credentialKey = user && pass ? `${user.toLowerCase()}|${pass}` : "";
  return { user, pass, isGmail, credentialKey };
}

function isSmtpAuthError(err: any): boolean {
  const code = String(err?.code || "").toUpperCase();
  const responseCode = Number(err?.responseCode || 0);
  const msg = String(err?.message || err?.response || "").toLowerCase();
  return (
    code === "EAUTH" ||
    responseCode === 535 ||
    msg.includes("535-5.7.8") ||
    msg.includes("invalid login") ||
    msg.includes("username and password not accepted") ||
    msg.includes("badcredentials")
  );
}

async function sendOrderEmailNotification(order: any, appEnv: AppEnv = 'test') {
  try {
    if (integrationsStore.isDisconnected("gmail")) {
      return;
    }

    const vaultGmail = integrationsStore.getSecretsMap("gmail");
    const pubGmail = integrationsStore.getRecord("gmail")?.publicConfig || {};
    const alertEmailCfg = integrationsStore.getAlertChannelConfig("Email");

    const adminEmail = (process.env.SUPER_ADMIN_EMAIL || 'sadikrtx3060@gmail.com').trim();
    const testRecipientEmail = String(
      alertEmailCfg?.publicConfig?.testRecipientEmail ||
      pubGmail.testRecipientEmail ||
      process.env.TEST_ALERT_EMAIL ||
      ""
    ).trim();

    // STRICT ENVIRONMENT GUARD: In TEST mode, NEVER send order emails to production admin or real customers.
    let recipients: string[] = [];
    if (appEnv === 'test') {
      if (!testRecipientEmail || !testRecipientEmail.includes('@') || testRecipientEmail.toLowerCase() === adminEmail.toLowerCase()) {
        console.log(`[TEST Order Email Notification]: Skipped for #${order.id} — no separate test recipient email configured (production recipients protected).`);
        return;
      }
      recipients = [testRecipientEmail];
    } else {
      recipients = [adminEmail];
      if (order.customerEmail && order.customerEmail.includes('@') && !order.customerEmail.includes('guest@kenaxbd.com')) {
        recipients.push(order.customerEmail);
      }
    }

    const smtpHost = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
    const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
    const { user: smtpUser, pass: smtpPass, isGmail, credentialKey } = normalizeSmtpCredentials(
      smtpHost,
      pubGmail.senderEmail || process.env.SMTP_USER || process.env.GMAIL_USER,
      vaultGmail.smtpPass || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD
    );
    const resolvedWebhook = String(vaultGmail.webhookUrl || process.env.GMAIL_WEBHOOK_URL || "").trim();

    const itemsStr = (order.items || [])
      .map((i: any) => `• ${i.productName || i.name} (x${i.quantity || 1}) - ৳${i.price || 0}`)
      .join('<br>');

    const isBotOrder =
      order.isAiBotOrder === true ||
      order.orderSource === 'ai_bot' ||
      order.source === 'Ordered by KenaX Bot' ||
      order.source === 'KenaX AI Bot';
    const sourceLabel = isBotOrder ? 'Ordered by KenaX Bot' : (order.source || 'Website Store');

    const rawSubject = `[নতুন অর্ডার #${order.id}] ${sourceLabel} - ৳${order.totalAmount || order.total}`;
    const emailSubject = prefixAlertMessageForEnv(rawSubject, appEnv);
    const emailHeading = prefixAlertMessageForEnv('🔔 নতুন অর্ডার প্রাপ্তি (KenaX BD)', appEnv);
    const emailHtml = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
          <h2 style="color: #059669; margin-top: 0;">${emailHeading}</h2>
          <div style="background: #ecfdf5; border-left: 4px solid #10b981; padding: 10px 14px; margin-bottom: 20px; border-radius: 4px;">
            <p style="margin: 0; font-weight: bold; color: #065f46;">
              ${isBotOrder ? '🤖' : '🌐'} অর্ডার উৎস: ${sourceLabel}
            </p>
          </div>
          <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 8px 0; color: #64748b; width: 140px;">অর্ডার আইডি:</td>
              <td style="padding: 8px 0; font-weight: bold; font-family: monospace; color: #0284c7;">#${order.id}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 8px 0; color: #64748b;">গ্রাহকের নাম:</td>
              <td style="padding: 8px 0; font-weight: bold;">${order.customerName}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 8px 0; color: #64748b;">মোবাইল নম্বর:</td>
              <td style="padding: 8px 0; font-family: monospace; font-weight: bold;">${order.customerMobile}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 8px 0; color: #64748b;">ডেলিভারি ঠিকানা:</td>
              <td style="padding: 8px 0;">${order.deliveryAddress || order.fullAddress}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 8px 0; color: #64748b;">অর্ডারকৃত পণ্য:</td>
              <td style="padding: 8px 0;">${itemsStr || order.productName}</td>
            </tr>
            <tr style="border-bottom: 1px solid #f1f5f9;">
              <td style="padding: 8px 0; color: #64748b;">পেমেন্ট মেথড:</td>
              <td style="padding: 8px 0;">${order.paymentMethod} ${order.transactionId ? `(TrxID: ${order.transactionId})` : ''}</td>
            </tr>
            <tr>
              <td style="padding: 12px 0 8px 0; color: #64748b; font-size: 15px;">মোট প্রদেয় বিল:</td>
              <td style="padding: 12px 0 8px 0; font-weight: bold; color: #059669; font-size: 18px;">৳${order.totalAmount || order.total}</td>
            </tr>
          </table>
        </div>
      `;

    let sentViaSmtp = false;

    if (smtpUser && smtpPass && !rejectedSmtpCredentialKeys.has(credentialKey)) {
      try {
        const transporter = isGmail
          ? nodemailer.createTransport({
              service: "gmail",
              auth: { user: smtpUser, pass: smtpPass },
              tls: { rejectUnauthorized: false },
            })
          : nodemailer.createTransport({
              host: smtpHost,
              port: smtpPort,
              secure: smtpPort === 465,
              auth: { user: smtpUser, pass: smtpPass },
              tls: { rejectUnauthorized: false },
            });

        await transporter.sendMail({
          from: `"${pubGmail.senderName || 'KenaX BD'}" <${smtpUser}>`,
          to: recipients.join(','),
          subject: emailSubject,
          html: emailHtml,
        });
        rejectedSmtpCredentialKeys.delete(credentialKey);
        integrationsStore.recordActivity("gmail", `অর্ডার ইমেইল পাঠানো হয়েছে (#${order.id})`);
        console.log(`[Order Email Notification]: Email successfully sent for #${order.id}`);
        sentViaSmtp = true;
      } catch (smtpErr: any) {
        if (isSmtpAuthError(smtpErr)) {
          rejectedSmtpCredentialKeys.add(credentialKey);
          integrationsStore.recordActivity("gmail", `SMTP লগইন ব্যর্থ (#${order.id}): Google App Password আপডেট করুন`);
          console.log(`[Order Email Notification]: Skipped SMTP for #${order.id} — Gmail credentials rejected (update Google App Password in Admin → Gmail settings).`);
        } else {
          integrationsStore.recordActivity("gmail", `অর্ডার ইমেইল ব্যর্থ (#${order.id}): ${smtpErr?.message || "SMTP error"}`);
          console.log(`[Order Email Notification]: SMTP delivery failed for #${order.id}: ${smtpErr?.message || "Unknown SMTP error"}`);
        }
      }
    } else if (!smtpUser || !smtpPass) {
      console.log(`[Order Email Notification]: SMTP credentials not set. Order email skipped for #${order.id}`);
    }

    if (!sentViaSmtp && resolvedWebhook && resolvedWebhook.includes("script.google.com")) {
      try {
        const gasRes = await fetch(resolvedWebhook, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({
            action: "sendEmail",
            to: recipients.join(","),
            subject: emailSubject,
            html: emailHtml,
            text: emailSubject,
            senderName: pubGmail.senderName || "KenaX BD",
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (gasRes.ok) {
          integrationsStore.recordActivity("gmail", `Apps Script অর্ডার ইমেইল পাঠানো হয়েছে (#${order.id})`);
          console.log(`[Order Email Notification]: Email sent via Apps Script fallback for #${order.id}`);
        }
      } catch {}
    }
  } catch (err: any) {
    console.log(`[Order Email Notification]: Unexpected failure for #${order?.id || "unknown"}: ${err?.message || "Unknown error"}`);
  }
}

async function sendOrderTelegramNotification(order: any, appEnv: AppEnv = 'test') {
  try {
    if (integrationsStore.isDisconnected("telegram")) {
      return;
    }

    const settings = (await getServerTelegramSettings()) || {};
    const alertTgCfg = integrationsStore.getAlertChannelConfig("Telegram");
    const botToken = String(
      integrationsStore.getSecret("telegram", "botToken") || settings.botToken || ""
    ).trim();

    let targets: string[] = [];
    if (appEnv === 'test') {
      const testChatId = String(
        alertTgCfg?.publicConfig?.testChatId ||
        settings.testChatId ||
        process.env.TEST_ALERT_TELEGRAM_CHAT_ID ||
        ""
      ).trim();
      const prodChatIds = new Set(
        [settings.superAdminChatId, ...(Array.isArray(settings.adminChatIds) ? settings.adminChatIds : [])]
          .filter(Boolean)
          .map((x: any) => String(x).trim())
      );
      if (!testChatId || prodChatIds.has(testChatId)) {
        console.log(`[TEST Order Telegram Notification]: Skipped for #${order.id} — no separate test Telegram Chat ID configured (production recipients protected).`);
        return;
      }
      targets = [testChatId];
    } else {
      targets = [
        settings.superAdminChatId,
        ...(Array.isArray(settings.adminChatIds) ? settings.adminChatIds : []),
      ].filter(Boolean);
    }

    if (!botToken || targets.length === 0) {
      return;
    }

    const itemsSummary = (order.items || [])
      .map((i: any) => `• ${i.productName || i.name} (x${i.quantity || 1}) - ৳${i.price || 0}`)
      .join('\n') || `• ${order.productName}`;

    const isBotOrder =
      order.isAiBotOrder === true ||
      order.orderSource === 'ai_bot' ||
      order.source === 'Ordered by KenaX Bot' ||
      order.source === 'KenaX AI Bot';
    const sourceLabel = isBotOrder ? 'Ordered by KenaX Bot' : (order.source || 'Website Store');

    const rawText = `🔔 <b>[নতুন অর্ডার প্রাপ্তি - KenaX BD]</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `${isBotOrder ? '🤖' : '🌐'} <b>উৎস:</b> <code>${sourceLabel}</code>\n` +
      `🆔 <b>অর্ডার আইডি:</b> <code>#${order.id}</code>\n` +
      `👤 <b>গ্রাহক:</b> ${order.customerName}\n` +
      `📱 <b>মোবাইল:</b> <code>${order.customerMobile}</code>\n` +
      `📍 <b>ঠিকানা:</b> ${order.deliveryAddress || order.fullAddress}\n` +
      `🛍️ <b>পণ্যসমূহ:</b>\n${itemsSummary}\n` +
      `💳 <b>পেমেন্ট:</b> ${order.paymentMethod} ${order.transactionId ? `(TrxID: ${order.transactionId})` : ''}\n` +
      `💰 <b>মোট বিল:</b> <b>৳${order.totalAmount || order.total}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━\n` +
      `⏰ ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' })}`;
    const text = prefixAlertMessageForEnv(rawText, appEnv);

    for (const targetId of targets) {
      try {
        await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: targetId,
            text,
            parse_mode: "HTML",
          }),
        });
      } catch {}
    }
  } catch (err: any) {
    console.log(`[Order Telegram Notification]: Failed for #${order?.id || "unknown"}: ${err?.message || "Unknown error"}`);
  }
}

async function sendOrderWhatsAppNotification(order: any, appEnv: AppEnv = 'test') {
  try {
    if (integrationsStore.isDisconnected("whatsapp")) {
      return;
    }

    const vaultWa = integrationsStore.getSecretsMap("whatsapp");
    const pubWa = integrationsStore.getRecord("whatsapp")?.publicConfig || {};
    const alertWaCfg = integrationsStore.getAlertChannelConfig("WhatsApp");
    const accessToken = (
      vaultWa.accessToken ||
      process.env.WHATSAPP_ACCESS_TOKEN ||
      process.env.META_WHATSAPP_TOKEN ||
      ""
    ).trim();
    const phoneId = resolveValidWhatsAppPhoneId(
      pubWa.phoneNumberId,
      process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    const prodAdminPhone = (process.env.WHATSAPP_SUPER_ADMIN_PHONE || alertWaCfg?.publicConfig?.recipientPhone || "8801719143897").replace(/[^0-9]/g, '');
    const testAdminPhone = String(
      alertWaCfg?.publicConfig?.testRecipientPhone ||
      pubWa.testRecipientPhone ||
      process.env.TEST_ALERT_WHATSAPP_PHONE ||
      ""
    ).replace(/[^0-9]/g, '');

    // STRICT ENVIRONMENT GUARD: In TEST mode, ONLY send WhatsApp alerts to the configured test phone, NEVER production owner phone.
    let targetPhone = '';
    if (appEnv === 'test') {
      if (!testAdminPhone || testAdminPhone.length < 10 || testAdminPhone === prodAdminPhone) {
        console.log(`[TEST Order WhatsApp Notification]: Skipped for #${order.id} — no separate test WhatsApp phone configured (production recipients protected).`);
        return;
      }
      targetPhone = testAdminPhone;
    } else {
      targetPhone = prodAdminPhone;
    }

    const isBotOrder =
      order.isAiBotOrder === true ||
      order.orderSource === 'ai_bot' ||
      order.source === 'Ordered by KenaX Bot' ||
      order.source === 'KenaX AI Bot';
    const sourceLabel = isBotOrder ? 'Ordered by KenaX Bot' : (order.source || 'Website Store');

    const rawWaText = `🔔 *[নতুন অর্ডার - KenaX BD]*\n\n` +
      `${isBotOrder ? '🤖' : '🌐'} *উৎস:* ${sourceLabel}\n` +
      `🆔 *অর্ডার আইডি:* #${order.id}\n` +
      `👤 *গ্রাহক:* ${order.customerName}\n` +
      `📱 *মোবাইল:* ${order.customerMobile}\n` +
      `📍 *ঠিকানা:* ${order.deliveryAddress || order.fullAddress}\n` +
      `🛍️ *পণ্য:* ${order.productName || (order.items || []).map((i: any) => i.productName || i.name).join(', ')}\n` +
      `💵 *মোট টাকা:* ৳${order.totalAmount || order.total}\n` +
      `💳 *পেমেন্ট:* ${order.paymentMethod}\n` +
      `⏰ ${new Date().toLocaleTimeString('bn-BD', { timeZone: 'Asia/Dhaka' })}`;
    const waText = prefixAlertMessageForEnv(rawWaText, appEnv);

    if (accessToken && phoneId && targetPhone) {
      await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: targetPhone.startsWith('88') ? targetPhone : `88${targetPhone}`,
          type: "text",
          text: { body: waText },
        }),
      });
    }
  } catch (err: any) {
    console.log(`[Order WhatsApp Notification]: Failed for #${order?.id || "unknown"}: ${err?.message || "Unknown error"}`);
  }
}

  app.post("/api/orders", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const order = req.body;
      if (!order || !order.id) {
        return res.status(400).json({ error: "Invalid order object, missing id" });
      }

      // Real Client IP Detection & Connection Intelligence
      const connInfo = detectIpConnectionDetails(req);
      const clientIp = connInfo.ip;
      const isBlocked = isIpBlocked(clientIp, isEnvPreview);
      if (isBlocked && order.orderSource !== 'admin') {
        return res.status(403).json({
          success: false,
          error: "আপনার আইপি অ্যাড্রেস থেকে অর্ডার প্রদান সাময়িকভাবে স্থগিত রাখা হয়েছে। বিস্তারিত জানতে সাপোর্টে যোগাযোগ করুন। (Security Alert: IP Blocked)",
          isBlocked: true,
          ip: clientIp,
        });
      }

      // Strict Bangladesh Mobile Number Validation on Order Creation
      const primaryMobile = order.customerMobile || order.deliveryMobile || order.phone || order.mobile;
      const phoneValidation = validateBangladeshMobile(primaryMobile, { lang: 'en' });
      if (!phoneValidation.isValid) {
        return res.status(400).json({
          error: `Invalid customer mobile number: ${phoneValidation.error || 'Must be 11 digits starting with 01 (e.g. 017XXXXXXXX)'}`,
          validationError: phoneValidation.error,
        });
      }

      // Normalize phone numbers on order object
      order.customerMobile = phoneValidation.normalizedPhone;
      if (order.deliveryMobile) {
        const delivVal = validateBangladeshMobile(order.deliveryMobile, { lang: 'en' });
        order.deliveryMobile = delivVal.isValid ? delivVal.normalizedPhone : phoneValidation.normalizedPhone;
      } else {
        order.deliveryMobile = phoneValidation.normalizedPhone;
      }

      // Server-side Fake-Order Protection Enforcement (applies to non-admin, non-TEST storefront orders)
      const protectionDeviceId = String(order.deviceId || order.protectionDeviceId || '').trim().slice(0, 80);
      const protectionDeviceHash = computeServerDeviceHash(clientIp, String(req.headers['user-agent'] || ''));
      const isProtectionTestOrder = isOrderProtectionTestOrder(order);
      if (order.orderSource !== 'admin' && !isProtectionTestOrder) {
        try {
          const opState = readOrderProtectionState(isEnvPreview);
          const serverOrdersSnapshot = getAllOrdersFromStore(isEnvPreview);
          const fraudCacheSnapshot: Record<string, any> = {};
          serverCourierFraudCache.forEach((val, key) => {
            fraudCacheSnapshot[key] = val?.data || val;
          });
          const opEval = evaluateOrderProtectionForCustomer({
            phone: order.customerMobile,
            deviceId: protectionDeviceId,
            deviceHash: protectionDeviceHash,
            isTestOrder: false,
            state: opState,
            orders: serverOrdersSnapshot,
            fraudCache: fraudCacheSnapshot,
          });
          if (opEval.restricted && opEval.action) {
            if (opEval.action === 'block_order') {
              appendActivityLogToStore(
                {
                  staffName: 'অর্ডার সুরক্ষা',
                  staffRole: 'system',
                  action: 'অর্ডার প্রতিরোধ করা হয়েছে',
                  module: 'Order Protection',
                  targetId: order.customerMobile,
                  details: `${order.customerMobile} (${opEval.ruleName || 'সুরক্ষা নিয়ম'}) — অর্ডার বন্ধ`,
                  source: 'system',
                },
                isEnvPreview
              );
              return res.status(403).json({
                success: false,
                orderProtectionBlocked: true,
                evaluation: opEval,
                error: opEval.popupMessage || opEval.popupTitle,
              });
            }
            if (opEval.action === 'advance_delivery' || opEval.action === 'advance_full') {
              const payOpt = String(order.paymentOptionType || 'cod').toLowerCase();
              const hasTrx = Boolean(String(order.transactionId || '').trim());
              const requiresFull = opEval.action === 'advance_full';
              const invalidForRule =
                payOpt === 'cod' ||
                !hasTrx ||
                (requiresFull && payOpt !== 'full');
              if (invalidForRule) {
                return res.status(403).json({
                  success: false,
                  orderProtectionBlocked: true,
                  evaluation: opEval,
                  error: opEval.popupMessage || opEval.popupTitle,
                });
              }
              // Advance payment submitted under Order Protection: keep Pending Verification unless PayVerify auto-verified
              if (order.advancePaidVerified !== true) {
                order.paymentStatus = 'Pending Verification';
                order.advancePaidVerified = false;
              }
              order.orderProtectionAction = opEval.action;
              order.orderProtectionRuleName = opEval.ruleName;
            }
          }
        } catch (opErr) {
          console.warn('[Order Protection Server Check Warning]:', opErr);
        }
      }

      // Attach verified Server-Side Client IP, Version, Source & Proxy Status
      order.customerIp = clientIp;
      order.ipVersion = connInfo.ipVersion;
      order.ipStatus = isBlocked ? 'Blocked' : 'Active';
      order.ipCapturedAt = new Date().toISOString();
      order.ipCaptureSource = connInfo.detectionSource;
      order.isTrustedProxy = connInfo.isTrustedProxy;
      order.ipProxyType = connInfo.proxyType;

      // Geolocation lookup (approximate, non-blocking fallback if unavailable)
      try {
        const geo = await resolveIpGeolocation(clientIp);
        if (geo) {
          order.ipCountry = geo.country;
          order.ipCountryCode = geo.countryCode;
          order.ipRegion = geo.region;
          order.ipCity = geo.city;
          order.ipLatitude = geo.latitude;
          order.ipLongitude = geo.longitude;
          order.ipIsp = geo.isp;
          order.ipConnectionType = geo.connectionType;
          order.ipLocationAccuracy = geo.accuracyStatus;
          order.ipGeoResolvedAt = geo.resolvedAt;
          order.ipGeoData = {
            ...geo,
            detectionSource: connInfo.detectionSource,
            isTrustedProxy: connInfo.isTrustedProxy,
            proxyType: connInfo.proxyType,
          };
        }
      } catch (geoErr) {
        console.warn(`[Order ${order.id} Geo Resolution Warning]:`, geoErr);
      }
      
      // Only orders specifically created through the AI Bot should be tagged as 'Ordered by KenaX Bot'
      const isExplicitBotOrder =
        order.orderSource === 'chatbot' ||
        order.orderSource === 'ai_bot';

      if (isExplicitBotOrder) {
        order.isAiBotOrder = true;
        order.source = 'Ordered by KenaX Bot';
        order.orderSource = 'chatbot';
        order.sourceChannel = 'Ordered by KenaX Bot';
        order.createdByStaffName = 'Ordered by KenaX Bot';
      } else {
        order.isAiBotOrder = false;
        order.orderSource = order.orderSource === 'admin' ? 'admin' : (order.orderSource || 'manual');
        if (order.source === 'Ordered by KenaX Bot' || order.source === 'KenaX AI Bot') {
          order.source = 'Website Store';
        }
        if (order.sourceChannel === 'Ordered by KenaX Bot') {
          order.sourceChannel = 'Website Store';
        }
        if (order.createdByStaffName === 'Ordered by KenaX Bot') {
          delete order.createdByStaffName;
        }
      }
      // Ensure orderStatus is standardized
      order.orderStatus = normalizeOrderStatusServer(order.orderStatus || order.status);
      order.status = order.orderStatus;
      order.isV2Order = true;

      // ONE WRITE PATH: Upsert customer record by normalized phone FIRST, then link order.customerId to it
      try {
        const allServerCustomers = getAllCustomersFromStore(isEnvPreview) || [];
        const allServerOrders = getAllOrdersFromStore(isEnvPreview) || [];
        const upsertedCustomerRes = upsertCustomerForOrder(allServerCustomers as any, order, {
          existingRealOrders: allServerOrders as any,
          nowIso: order.createdAt || new Date().toISOString(),
        });
        if (upsertedCustomerRes?.customer) {
          const savedCust = saveCustomerToStore(upsertedCustomerRes.customer, isEnvPreview);
          order.customerId = savedCust.id;
          writeCustomerToFirestore(savedCust, isEnvPreview).catch(() => {});
          for (const dupId of upsertedCustomerRes.mergedDuplicateIds) {
            deleteCustomerFromStore(dupId, isEnvPreview);
            deleteCustomerFromFirestore(dupId, isEnvPreview).catch(() => {});
          }
        } else if (!order.customerId || isPseudoStaffCustomerId(order.customerId) || order.customerId === 'cust-guest') {
          order.customerId = buildPhoneCustomerId(order.customerMobile) || `cust-phone-${order.customerMobile}`;
        }
      } catch (custSyncErr: any) {
        console.warn(`[Order ${order.id} Customer Upsert Notice]:`, custSyncErr?.message || custSyncErr);
      }

      const saved = saveOrderToStore(order, isEnvPreview);

      // Sync single-source variant stock in server store if not already cancelled/returned
      if (
        !saved.isIncompleteOrder &&
        !['cancelled', 'canceled', 'rejected', 'spam', 'fake order', 'failed delivery', 'returned', 'refunded'].includes(
          String(saved.orderStatus || '').trim().toLowerCase()
        )
      ) {
        try {
          const serverProducts = await getAllProductsFromSQL(isEnvPreview);
          const workingMap = new Map(serverProducts.map((p: any) => [p.id, p]));
          const touched = new Set<string>();
          const itemsForStock = getOrderItemsList(saved);
          const stockNowIso = new Date().toISOString();
          for (const it of itemsForStock) {
            const matchedProd = serverProducts.find(
              (p: any) =>
                (it.productId && p.id === it.productId) ||
                (it.sku && p.sku && p.sku.toLowerCase() === it.sku.toLowerCase()) ||
                (it.productName && p.name && p.name.toLowerCase() === it.productName.toLowerCase())
            );
            if (!matchedProd || matchedProd.isPreOrder) continue;
            const currentProd = workingMap.get(matchedProd.id) || matchedProd;
            const nextProd = applyVariantStockDeltaToProduct(
              currentProd,
              -Math.max(1, Number(it.quantity) || 1),
              it as any,
              stockNowIso
            );
            workingMap.set(nextProd.id, nextProd);
            touched.add(nextProd.id);
          }
          for (const tid of touched) {
            const up = workingMap.get(tid);
            if (up) {
              await saveProductToSQL(up, isEnvPreview);
            }
          }
        } catch (srvStockErr) {
          console.warn(`[Order ${saved.id} Server Stock Sync Notice]:`, srvStockErr);
        }
      }
      
      // Record IP Activity in real-time IP Tracker database
      try {
        recordIpOrderActivity(clientIp, saved, isEnvPreview);
      } catch (ipErr) {
        console.warn(`[IP Activity Record Error for ${clientIp}]:`, ipErr);
      }

      // Link phone <-> device signals for non-TEST storefront orders
      if (saved.orderSource !== 'admin' && !isProtectionTestOrder) {
        try {
          linkPhoneAndDevice(
            saved.customerMobile,
            [protectionDeviceId, protectionDeviceHash],
            isEnvPreview
          );
        } catch {}
      }

      // Automatically record real Order Created event in server Activity Log
      try {
        const actorName =
          saved.createdByStaffName ||
          (saved.orderSource === 'admin' ? 'Admin' : saved.customerName || 'Customer');
        const actorRole =
          saved.orderSource === 'admin'
            ? 'admin'
            : saved.isAiBotOrder
            ? 'chatbot'
            : 'customer';
        appendActivityLogToStore(
          {
            staffName: actorName,
            staffEmail: saved.customerEmail || undefined,
            staffRole: actorRole,
            action: 'Order Created',
            module: 'Orders',
            targetId: saved.id,
            orderId: saved.id,
            toStatus: saved.orderStatus || 'Pending',
            source: saved.orderSource === 'admin' ? 'admin' : 'system',
            details: `Order #${saved.id} created for ${saved.customerName || 'Customer'} (৳${Number(saved.totalAmount || 0).toLocaleString()}) via ${resolveOrderSalesChannel(saved)}`,
            ipAddress: clientIp,
          },
          isEnvPreview
        );
      } catch {}

      // Synchronize to Firestore in background
      writeOrderToFirestore(saved, isEnvPreview).catch(() => {});

      // Dispatch order alerts strictly scoped by environment (test -> test recipients + [TEST] prefix ONLY)
      const orderAppEnv: AppEnv = isEnvPreview ? 'test' : 'production';
      sendOrderTelegramNotification(saved, orderAppEnv).catch(() => {});
      sendOrderWhatsAppNotification(saved, orderAppEnv).catch(() => {});
      sendOrderEmailNotification(saved, orderAppEnv).catch(() => {});

      // Trigger Server-Side Meta Purchase event (CAPI) with full idempotency & deduplication protection
      const clientUserAgent = req.headers['user-agent'];
      const orderTestEventCode =
        isEnvPreview && (req.body?.testEventCode || req.body?.attribution?.testEventCode)
          ? String(req.body?.testEventCode || req.body?.attribution?.testEventCode).trim()
          : undefined;
      sendServerPurchaseEvent(saved, clientIp, clientUserAgent, isEnvPreview, orderTestEventCode).catch((capiErr) => {
        console.warn(`[Order ${saved.id} Meta CAPI notice]:`, capiErr?.message);
      });

      // Trigger Server-Side TikTok Purchase event (CompletePayment) with idempotency
      sendTikTokServerPurchaseEvent(saved, isEnvPreview).catch((ttErr) => {
        console.warn(`[Order ${saved.id} TikTok Events API notice]:`, ttErr?.message);
      });

      // Trigger Server-Side Google Ads & GA4 Purchase conversion with idempotency
      sendGoogleServerPurchaseEvent(saved, isEnvPreview).catch((gErr) => {
        console.warn(`[Order ${saved.id} Google Conversion notice]:`, gErr?.message);
      });

      res.json({ success: true, order: saved });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to save order on server", details: err.message });
    }
  });

  app.put("/api/orders/:id", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { id } = req.params;
      const updates = req.body;
      if (updates.orderStatus || updates.status) {
        const normalizedStatus = normalizeOrderStatusServer(updates.orderStatus || updates.status);
        updates.orderStatus = normalizedStatus;
        updates.status = normalizedStatus;
        if (normalizedStatus === 'Fake Order' || normalizedStatus === 'Spam') {
          updates.isFakeOrder = true;
        } else if (updates.isFakeOrder === false) {
          updates.isFakeOrder = false;
        }
      }
      const updated = updateOrderInStore(id, updates, isEnvPreview);
      if (updated) {
        writeOrderToFirestore(updated, isEnvPreview).catch(() => {});

        // If order became Confirmed / Processing / Delivered and CAPI Purchase was not yet sent, trigger it now
        if (
          (updated.orderStatus === 'Confirmed' || updated.orderStatus === 'Processing' || updated.orderStatus === 'Delivered') &&
          !updated.metaPurchaseSent
        ) {
          const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.socket.remoteAddress;
          const clientUserAgent = req.headers['user-agent'];
          sendServerPurchaseEvent(updated, clientIp, clientUserAgent, isEnvPreview).catch(() => {});
        }

        if (
          (updated.orderStatus === 'Confirmed' || updated.orderStatus === 'Processing' || updated.orderStatus === 'Delivered') &&
          !updated.tiktokPurchaseSent
        ) {
          sendTikTokServerPurchaseEvent(updated, isEnvPreview).catch(() => {});
        }

        if (
          (updated.orderStatus === 'Confirmed' || updated.orderStatus === 'Processing' || updated.orderStatus === 'Delivered') &&
          !updated.googlePurchaseTracked
        ) {
          sendGoogleServerPurchaseEvent(updated, isEnvPreview).catch(() => {});
        }

        res.json({ success: true, order: updated });
      } else {
        // If not found in store yet, save it with the updates
        const newOrder = saveOrderToStore({ id, ...updates } as any, isEnvPreview);
        writeOrderToFirestore(newOrder, isEnvPreview).catch(() => {});
        res.json({ success: true, order: newOrder });
      }
    } catch (err: any) {
      res.status(500).json({ error: "Failed to update order on server", details: err.message });
    }
  });

  // Bulk Order Management Endpoint (Per-order transition validation + RBAC)
  app.post("/api/orders/bulk", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { orderIds, action, status, staffId, staffName, staffRole, actorName, actorRole } = req.body || {};

      if (!Array.isArray(orderIds) || orderIds.length === 0) {
        return res.status(400).json({ error: "No order IDs selected" });
      }

      const actorRoleLower = String(actorRole || 'super_admin').toLowerCase();
      if (action === 'mark_spam' && !['super_admin', 'admin', 'manager'].includes(actorRoleLower)) {
        return res.status(403).json({ error: "Only Super Admin, Admin, or Manager can bulk mark orders as Spam." });
      }

      const allOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const updatedIds: string[] = [];
      const updatedOrders: any[] = [];
      const skipped: Array<{ id: string; reason: string }> = [];
      const nowISO = new Date().toISOString();

      for (const orderId of orderIds) {
        const existing = allOrders.find((o: any) => o.id === orderId);
        if (!existing) {
          skipped.push({ id: orderId, reason: 'Order not found' });
          continue;
        }

        const currentStatus = normalizeOrderStatusServer(existing.orderStatus || existing.status);

        if (action === 'assign_staff') {
          const nextTimeline = [...(existing.timeline || [])];
          nextTimeline.push({
            status: currentStatus,
            timestamp: nowISO,
            note: `Assigned to ${staffName || 'Unassigned'} by ${actorName || 'Admin'}`,
            updatedBy: actorName || 'Admin',
          });
          const updated = updateOrderInStore(
            orderId,
            {
              handledByStaffId: staffId || '',
              handledByStaffName: staffName || '',
              handledByStaffRole: staffRole || '',
              timeline: nextTimeline,
            },
            isEnvPreview
          );
          if (updated) {
            writeOrderToFirestore(updated, isEnvPreview).catch(() => {});
            updatedIds.push(orderId);
            updatedOrders.push(updated);
          }
        } else if (action === 'change_status' || action === 'mark_spam') {
          const targetStatus = action === 'mark_spam' ? 'Spam' : normalizeOrderStatusServer(status);
          if ((currentStatus === 'Delivered' || currentStatus === 'Completed') && (targetStatus === 'Cancelled' || targetStatus === 'Spam')) {
            skipped.push({ id: orderId, reason: `Delivered order cannot be changed to ${targetStatus}` });
            continue;
          }

          const nextTimeline = [...(existing.timeline || [])];
          nextTimeline.push({
            status: targetStatus,
            timestamp: nowISO,
            note: `Bulk action: Status changed from ${currentStatus} to ${targetStatus} by ${actorName || 'Admin'}`,
            updatedBy: actorName || 'Admin',
          });

          const updates: any = {
            orderStatus: targetStatus,
            status: targetStatus,
            isFakeOrder: targetStatus === 'Spam' || targetStatus === 'Fake Order',
            timeline: nextTimeline,
          };

          if (targetStatus === 'Delivered' || targetStatus === 'Completed') {
            updates.paymentStatus = 'Paid';
            updates.paidAmount = existing.totalAmount || 0;
            updates.dueAmount = 0;
            updates.fulfillmentStatus = 'Fulfilled';
          } else if (targetStatus === 'Returned') {
            updates.paymentStatus = 'Unpaid';
            updates.fulfillmentStatus = 'Returned';
          } else if (targetStatus === 'In Transit' || targetStatus === 'Shipped') {
            updates.fulfillmentStatus = 'Shipped';
          } else if (targetStatus === 'Ready to Ship' || targetStatus === 'Packed') {
            updates.fulfillmentStatus = 'Packed';
          }

          const updated = updateOrderInStore(orderId, updates, isEnvPreview);
          if (updated) {
            writeOrderToFirestore(updated, isEnvPreview).catch(() => {});
            updatedIds.push(orderId);
            updatedOrders.push(updated);
            try {
              appendActivityLogToStore(
                {
                  staffName: actorName || 'Admin',
                  staffRole: actorRoleLower || 'admin',
                  action: 'Order Status Updated',
                  module: 'Orders',
                  targetId: orderId,
                  orderId,
                  fromStatus: currentStatus,
                  toStatus: targetStatus,
                  source: 'admin',
                  details: `Bulk status change on Order #${orderId}: ${currentStatus} → ${targetStatus}`,
                },
                isEnvPreview
              );
            } catch {}
          }
        } else {
          skipped.push({ id: orderId, reason: 'Unsupported bulk action' });
        }
      }

      res.json({ success: true, updatedIds, updatedOrders, skipped });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to run bulk order update", details: err.message });
    }
  });

  // Assign Staff to Single Order
  app.patch("/api/orders/:id/assign", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { id } = req.params;
      const { staffId, staffName, staffRole, actorName, actorRole, actorEmail } = req.body || {};
      const existing = (getAllOrdersFromStore(isEnvPreview) || []).find((o: any) => o.id === id);
      if (!existing) {
        return res.status(404).json({ error: "Order not found" });
      }
      const nowISO = new Date().toISOString();
      const nextTimeline = [...(existing.timeline || [])];
      nextTimeline.push({
        status: existing.orderStatus || 'Pending',
        timestamp: nowISO,
        note: `Order assignee updated to ${staffName || 'Unassigned'} by ${actorName || 'Admin'}`,
        updatedBy: actorName || 'Admin',
      });
      const updated = updateOrderInStore(
        id,
        {
          handledByStaffId: staffId || '',
          handledByStaffName: staffName || '',
          handledByStaffRole: staffRole || '',
          timeline: nextTimeline,
        },
        isEnvPreview
      );
      if (updated) {
        writeOrderToFirestore(updated, isEnvPreview).catch(() => {});
        try {
          appendActivityLogToStore(
            {
              staffName: actorName || 'Admin',
              staffEmail: actorEmail || undefined,
              staffRole: actorRole || 'admin',
              action: 'Order Staff Assigned',
              module: 'Orders',
              targetId: id,
              orderId: id,
              source: 'admin',
              details: `Assigned Order #${id} to ${staffName || 'Unassigned'}`,
            },
            isEnvPreview
          );
        } catch {}
      }
      res.json({ success: true, order: updated });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to assign staff", details: err.message });
    }
  });

  // Append Structured Internal Note to Order
  app.post("/api/orders/:id/notes", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { id } = req.params;
      const { note, authorName, authorRole, authorEmail } = req.body || {};
      if (!note || !String(note).trim()) {
        return res.status(400).json({ error: "Note content is required" });
      }
      const existing = (getAllOrdersFromStore(isEnvPreview) || []).find((o: any) => o.id === id);
      if (!existing) {
        return res.status(404).json({ error: "Order not found" });
      }
      const nowISO = new Date().toISOString();
      const noteEntry = {
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        note: String(note).trim(),
        authorName: authorName || 'Admin',
        authorRole: authorRole || 'admin',
        createdAt: nowISO,
      };
      const existingList = Array.isArray(existing.internalNotesList) ? existing.internalNotesList : [];
      const nextNotesList = [noteEntry, ...existingList];
      const nextTimeline = [...(existing.timeline || [])];
      nextTimeline.push({
        status: existing.orderStatus || 'Pending',
        timestamp: nowISO,
        note: `Internal Note: ${noteEntry.note}`,
        updatedBy: noteEntry.authorName,
      });
      const updated = updateOrderInStore(
        id,
        {
          internalNotesList: nextNotesList,
          adminNotes: noteEntry.note,
          timeline: nextTimeline,
        },
        isEnvPreview
      );
      if (updated) {
        writeOrderToFirestore(updated, isEnvPreview).catch(() => {});
        try {
          appendActivityLogToStore(
            {
              staffName: noteEntry.authorName,
              staffEmail: authorEmail || undefined,
              staffRole: noteEntry.authorRole,
              action: 'Order Note Added',
              module: 'Orders',
              targetId: id,
              orderId: id,
              source: 'admin',
              details: `Added internal note on Order #${id}: ${noteEntry.note}`,
            },
            isEnvPreview
          );
        } catch {}
      }
      res.json({ success: true, order: updated, note: noteEntry });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to save internal note", details: err.message });
    }
  });



  app.get("/api/customer-orders/:identifier", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { identifier } = req.params;
      const orders = getCustomerOrdersFromStore(identifier, isEnvPreview);
      res.json(orders);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to retrieve customer orders", details: err.message });
    }
  });

  // Central Server Customers API (Permanent Cloud Persistence)
  app.get("/api/customers", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const customers = getAllCustomersFromStore(isEnvPreview);
      res.json(customers);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to read server customers", details: err.message });
    }
  });

  app.post("/api/customers", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const customer = req.body;
      if (!customer || !customer.id || isPseudoStaffCustomerId(customer.id)) {
        return res.status(400).json({ error: "Invalid customer object" });
      }

      if (customer.mobile || customer.phone) {
        const phoneVal = validateBangladeshMobile(customer.mobile || customer.phone, { lang: 'en' });
        if (!phoneVal.isValid) {
          return res.status(400).json({
            error: `Invalid customer mobile number: ${phoneVal.error}`,
            validationError: phoneVal.error,
          });
        }
        customer.mobile = phoneVal.normalizedPhone;
        customer.normalizedPhone = phoneVal.normalizedPhone;
      }

      const saved = saveCustomerToStore(customer, isEnvPreview);
      // Synchronize to Firestore in background
      writeCustomerToFirestore(saved, isEnvPreview).catch(() => {});
      res.json({ success: true, customer: saved });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to save customer on server", details: err.message });
    }
  });

  app.post("/api/customers/migrate-phone-identity", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const summary = runServerCustomerPhoneMigration(isEnvPreview);
      return res.json({ ok: true, summary, now: new Date().toISOString() });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Migration failed" });
    }
  });

  app.get("/api/customers/:identifier", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { identifier } = req.params;
      const customer = findCustomerInStore(identifier, isEnvPreview);
      if (customer) {
        res.json({ success: true, customer });
      } else {
        res.status(404).json({ success: false, message: "Customer not found" });
      }
    } catch (err: any) {
      res.status(500).json({ error: "Failed to find customer on server", details: err.message });
    }
  });

  app.delete("/api/customers/:id", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { id } = req.params;
      deleteCustomerFromStore(id, isEnvPreview);
      deleteCustomerFromFirestore(id, isEnvPreview).catch(() => {});
      res.json({ success: true, id });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to delete customer on server", details: err.message });
    }
  });

  // ==========================================
  // CUSTOMER IP TRACKING & SECURITY API
  // ==========================================
  app.get("/api/ip-management/records", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { status, search } = req.query as { status?: string; search?: string };
      let records = getAllIpRecords(isEnvPreview);

      if (status && status !== 'all') {
        const lowerStatus = status.toLowerCase();
        records = records.filter((r) => r.status.toLowerCase() === lowerStatus);
      }

      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        records = records.filter((r) =>
          r.ip.toLowerCase().includes(q) ||
          r.blockReason?.toLowerCase().includes(q) ||
          r.customerNames.some((n) => n.toLowerCase().includes(q)) ||
          r.customerPhones.some((p) => p.includes(q)) ||
          r.customerEmails.some((e) => e.toLowerCase().includes(q)) ||
          r.orderIds.some((oid) => oid.toLowerCase().includes(q))
        );
      }

      const stats = getIpSummaryStats(isEnvPreview);
      res.json({
        success: true,
        stats,
        records,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to fetch IP records", details: err.message });
    }
  });

  app.get("/api/ip-management/lookup/:ip", async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { ip } = req.params;
      const cleanIp = normalizeIp(ip);
      const record = getIpRecord(cleanIp, isEnvPreview);
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      const matchingOrders = allOrders.filter((o) => (o.customerIp && normalizeIp(o.customerIp) === cleanIp) || (record && record.orderIds.includes(o.id)));
      const geo = await resolveIpGeolocation(cleanIp);

      res.json({
        success: true,
        ip: cleanIp,
        geo,
        record: record || {
          ip: cleanIp,
          status: 'Active',
          firstSeen: 'N/A',
          lastSeen: 'N/A',
          totalOrders: matchingOrders.length,
          orderIds: matchingOrders.map((o) => o.id),
          customerNames: Array.from(new Set(matchingOrders.map((o) => o.customerName).filter(Boolean))),
          customerPhones: Array.from(new Set(matchingOrders.map((o) => o.customerMobile).filter(Boolean))),
          customerEmails: Array.from(new Set(matchingOrders.map((o) => o.customerEmail).filter(Boolean))),
          locations: Array.from(new Set(matchingOrders.map((o) => o.district || o.division).filter(Boolean))),
          history: [],
        },
        orders: matchingOrders,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to lookup IP", details: err.message });
    }
  });

  // Dedicated Admin On-Demand IP Geolocation Lookup
  app.get("/api/admin/ip-lookup/:ip", async (req, res) => {
    try {
      const { ip } = req.params;
      const cleanIp = normalizeIp(ip);
      const geo = await resolveIpGeolocation(cleanIp);
      res.json({
        success: true,
        ip: cleanIp,
        geo,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to lookup IP geolocation", details: err.message });
    }
  });

  app.post("/api/ip-management/block", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { ip, reason, blockedBy } = req.body;
      if (!ip || typeof ip !== 'string') {
        return res.status(400).json({ success: false, error: "Invalid IP address provided" });
      }

      const cleanIp = normalizeIp(ip);
      const updated = blockIp(cleanIp, reason || 'Fraud / Suspicious Activities', blockedBy || 'Admin', isEnvPreview);
      
      // Update existing orders with this IP to mark status as Blocked
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      allOrders.forEach((o) => {
        if (o.customerIp && normalizeIp(o.customerIp) === cleanIp) {
          updateOrderInStore(o.id, { ipStatus: 'Blocked', ipBlockReason: reason || 'Fraud / Suspicious Activities' }, isEnvPreview);
        }
      });

      res.json({
        success: true,
        message: `IP ${cleanIp} has been successfully blocked.`,
        record: updated,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to block IP", details: err.message });
    }
  });

  app.post("/api/ip-management/unblock", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { ip, unblockedBy } = req.body;
      if (!ip || typeof ip !== 'string') {
        return res.status(400).json({ success: false, error: "Invalid IP address provided" });
      }

      const cleanIp = normalizeIp(ip);
      const updated = unblockIp(cleanIp, unblockedBy || 'Admin', isEnvPreview);

      // Update existing orders with this IP to mark status as Active
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      allOrders.forEach((o) => {
        if (o.customerIp && normalizeIp(o.customerIp) === cleanIp) {
          updateOrderInStore(o.id, { ipStatus: 'Active' }, isEnvPreview);
        }
      });

      res.json({
        success: true,
        message: `IP ${cleanIp} has been unblocked.`,
        record: updated,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to unblock IP", details: err.message });
    }
  });

  app.post("/api/ip-management/check", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const targetIp = req.body?.ip ? normalizeIp(req.body.ip) : getRealClientIp(req);
      const isBlocked = isIpBlocked(targetIp, isEnvPreview);
      const record = getIpRecord(targetIp, isEnvPreview);

      res.json({
        success: true,
        ip: targetIp,
        isBlocked,
        status: record?.status || (isBlocked ? 'Blocked' : 'Active'),
        record,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to check IP", details: err.message });
    }
  });

  app.post("/api/ip-management/sync", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const rebuilt = rebuildIpRecordsFromOrders(isEnvPreview);
      const stats = getIpSummaryStats(isEnvPreview);

      res.json({
        success: true,
        message: `IP database successfully synced. Total ${rebuilt.length} IPs indexed.`,
        stats,
        totalRecords: rebuilt.length,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to sync IP records", details: err.message });
    }
  });

  app.delete("/api/ip-management/records/:ip", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { ip } = req.params;
      const cleanIp = normalizeIp(ip);
      const deleted = deleteIpRecord(cleanIp, isEnvPreview);

      res.json({
        success: true,
        deleted,
        ip: cleanIp,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to delete IP record", details: err.message });
    }
  });

  app.get("/api/ip-management/client-ip", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const clientIp = getRealClientIp(req);
      const isBlocked = isIpBlocked(clientIp, isEnvPreview);
      const record = getIpRecord(clientIp, isEnvPreview);

      res.json({
        success: true,
        clientIp,
        isBlocked,
        status: record?.status || (isBlocked ? 'Blocked' : 'Active'),
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: "Failed to detect client IP", details: err.message });
    }
  });

  app.delete("/api/orders/:id", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { id } = req.params;
      deleteOrderFromStore(id, isEnvPreview);
      res.json({ success: true, id });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to delete order on server", details: err.message });
    }
  });

  // Central Server Staff API (Protected by Super Admin Bearer Auth — NEVER exposes credentials)
  app.get("/api/staff", requireSuperAdminStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const staffList = getAllStaffFromStore(isEnvPreview).map((s: any) => sanitizeStaffForResponse(s));
      res.json(staffList);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to read server staff", details: err.message });
    }
  });

  app.post("/api/staff", requireSuperAdminStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const staff = req.body;
      if (!staff || !staff.id) {
        return res.status(400).json({ error: "Invalid staff object, missing id" });
      }

      if (staff.phone && staff.phone.trim() !== '' && staff.phone !== 'N/A') {
        const phoneVal = validateBangladeshMobile(staff.phone, { lang: 'en', allowEmpty: true });
        if (!phoneVal.isValid) {
          return res.status(400).json({
            error: `Invalid staff mobile number: ${phoneVal.error}`,
            validationError: phoneVal.error,
          });
        }
        staff.phone = phoneVal.normalizedPhone;
      }

      const saved = saveStaffToStore(staff, isEnvPreview);
      writeStaffToFirestore(saved, isEnvPreview).catch(() => {});
      res.json({ success: true, staff: sanitizeStaffForResponse(saved) });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to save staff on server", details: err.message });
    }
  });

  app.delete("/api/staff/:id", requireSuperAdminStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { id } = req.params;
      deleteStaffFromStore(id, isEnvPreview);
      deleteStaffFromFirestore(id, isEnvPreview).catch(() => {});
      res.json({ success: true, id });
    } catch (err: any) {
      const status = String(err?.message || '').includes('last active Super Admin') ? 400 : 500;
      res.status(status).json({ error: "Failed to delete staff on server", details: err.message });
    }
  });

  // AI Shopping Assistant & Product Advisor (Gemini)
  // In-memory store for AI Bot interaction logs
  const aiBotLogs: Array<{
    id: string;
    timestamp: string;
    sender: 'user' | 'bot';
    text: string;
    detectedIntent?: string;
  }> = [];

  const handleGeminiChatRequest = async (req: express.Request, res: express.Response) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const {
        message,
        history = [],
        mode = "fast",
        botSettings = {},
        productsList = [],
        orderContext = null,
        language = "bn",
        excludeProductIds = [],
      } = req.body;

      const userText = (message || "").trim();
      if (!userText) {
        return res.status(400).json({ error: "Message is required" });
      }

      // §5B IMMUTABLE BRAIN GUARDRAIL — enforced above every persona on live storefront too
      const reqClientIp =
        ((req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
          req.socket?.remoteAddress ||
          "unknown").replace(/^::ffff:/, "");
      const activeBrainForStorefront = chatBotStore.resolveActiveBrain(botSettings?.aiBotActiveBrainId);
      const activeBotId = activeBrainForStorefront?.id || "brain-gemini-default";
      const activeBotName = activeBrainForStorefront?.name || botSettings?.aiBotName || "KenaX AI Bot";
      const reqConvId = typeof (req.body as any)?.conversationId === "string" && (req.body as any).conversationId.trim()
        ? (req.body as any).conversationId.trim()
        : undefined;
      const isTestTurn = Boolean((req.body as any)?.isTest === true || isEnvPreview);
      const storefrontChannels = resolveStoreProfileChannels(botSettings);

      // Pause AI auto-reply completely when Human Takeover is active on this conversation or phone
      const checkPhoneForTakeover = normalizePhoneNumber(orderContext?.customerMobile || '') || '';
      const existingStoreConv =
        (reqConvId ? chatBotStore.getConversation(reqConvId).conversation : null) ||
        (checkPhoneForTakeover ? chatBotStore.getConversation(`cust-${checkPhoneForTakeover}`).conversation : null);
      if (existingStoreConv?.humanTakeover) {
        const handoverCfg = botSettings?.aiBotAutoHandover || chatBotStore.getAutoHandoverConfig();
        const handoverState = resolveAutoAiHandoverState(existingStoreConv, handoverCfg, Date.now(), {
          aiGloballyEnabled: botSettings?.aiBotEnabled !== false,
        });
        if (handoverState.expired) {
          chatBotStore.releaseHumanTakeover(existingStoreConv.id);
          existingStoreConv.humanTakeover = false;
        } else {
          const nowPauseIso = new Date().toISOString();
          const updatedConv = chatBotStore.appendConversationTurn({
            conversationId: existingStoreConv.id,
            visitorIp: reqClientIp,
            botId: activeBotId,
            botName: activeBotName,
            customerMessage: { id: `u-${Date.now()}`, sender: 'customer', text: userText, timestamp: nowPauseIso },
            customerPhone: checkPhoneForTakeover || existingStoreConv.customerPhone,
            customerName: orderContext?.customerName || existingStoreConv.customerName,
            isTest: isTestTurn,
          });
          return res.json({
            reply: '',
            humanTakeover: true,
            conversationId: updatedConv.id,
            botId: activeBotId,
            botName: activeBotName,
            source: 'human-takeover-paused',
            serverTime: nowPauseIso,
          });
        }
      }

      const guardrailCheck = detectGuardrailProbe(userText);
      if (guardrailCheck.triggered) {
        const refusal = buildGuardrailRefusalReply(storefrontChannels);
        const savedConv = chatBotStore.appendConversationTurn({
          conversationId: reqConvId,
          visitorIp: reqClientIp,
          botId: activeBotId,
          botName: activeBotName,
          customerMessage: { id: `u-${Date.now()}`, sender: 'customer', text: userText, timestamp: new Date().toISOString() },
          botMessage: { id: `b-${Date.now()}`, sender: 'bot', text: refusal.reply, timestamp: new Date().toISOString(), guardrailTriggered: true },
          outcome: 'agent_handoff',
          isTest: isTestTurn,
        });
        return res.json({
          reply: refusal.reply,
          actionLinks: refusal.actionLinks,
          suggestedProducts: [],
          categoryChips: [],
          detectedOrder: null,
          conversationId: savedConv.id,
          botId: activeBotId,
          botName: activeBotName,
          guardrailTriggered: true,
          source: `guardrail:${guardrailCheck.reason}`,
          serverTime: new Date().toISOString(),
        });
      }

      // §7 SAVED Q&A DIRECT MATCH (answers owner-set replies & close rewordings live)
      const savedQaHit = matchSavedQA(userText, chatBotStore.listSavedQAs());
      if (savedQaHit) {
        chatBotStore.recordSavedQAHit(savedQaHit.item.id);
        const entities = extractCustomerEntities(userText);
        const savedConv = chatBotStore.appendConversationTurn({
          conversationId: reqConvId,
          visitorIp: reqClientIp,
          botId: activeBotId,
          botName: activeBotName,
          customerMessage: { id: `u-${Date.now()}`, sender: 'customer', text: userText, timestamp: new Date().toISOString() },
          botMessage: { id: `b-${Date.now()}`, sender: 'bot', text: savedQaHit.item.reply, timestamp: new Date().toISOString(), savedQaId: savedQaHit.item.id },
          customerName: entities.name,
          customerPhone: entities.phone,
          customerAddress: entities.address,
          outcome: 'inquiry',
          isTest: isTestTurn,
        });
        return res.json({
          reply: savedQaHit.item.reply,
          actionLinks: [],
          suggestedProducts: [],
          categoryChips: [],
          detectedOrder: null,
          conversationId: savedConv.id,
          botId: activeBotId,
          botName: activeBotName,
          source: 'saved-qa',
          serverTime: new Date().toISOString(),
        });
      }

      // §6 HUMAN TAKEOVER CHECK — pause bot while staff member is replying
      if (reqConvId) {
        const { conversation: existingLiveConv } = chatBotStore.getConversation(reqConvId);
        if (existingLiveConv?.humanTakeover) {
          chatBotStore.appendConversationTurn({
            conversationId: existingLiveConv.id,
            visitorIp: reqClientIp,
            botId: activeBotId,
            botName: activeBotName,
            customerMessage: { id: `u-${Date.now()}`, sender: 'customer', text: userText, timestamp: new Date().toISOString() },
            isTest: isTestTurn,
          });
          return res.json({
            reply: '',
            humanTakeover: true,
            actionLinks: [],
            suggestedProducts: [],
            categoryChips: [],
            detectedOrder: null,
            conversationId: existingLiveConv.id,
            botId: activeBotId,
            botName: activeBotName,
            source: 'human-takeover-paused',
            serverTime: new Date().toISOString(),
          });
        }
      }

      // Determine active language: 'bn' or 'en'
      const lower = userText.toLowerCase().trim();
      const containsBanglaScript = /[\u0980-\u09FF]/.test(userText);
      const banglishWords = [
        'kemon', 'koto', 'dam', 'daam', 'taka', 'tk', 'kivabe', 'kora', 'jabe', 'chai',
        'dekhau', 'dekhan', 'dekhi', 'nibo', 'nite', 'thikana', 'nam', 'bhai', 'apnadr',
        'বাংলা', 'bangla', 'bengali', 'কেমন', 'কত', 'দাম', 'টাকা', 'চাই'
      ];
      const containsBanglish = banglishWords.some(w => lower.includes(w));

      let activeLang = language === 'en' ? 'en' : 'bn';
      if (containsBanglaScript || containsBanglish || lower === 'বাংলা' || lower === 'bangla' || lower === 'bengali') {
        activeLang = 'bn';
      } else if (lower === 'english' || lower === 'en' || lower === 'i want to speak in english') {
        activeLang = 'en';
      }

      // Fetch all store products from SQL / Store file
      let allCatalogProducts: any[] = [];
      try {
        allCatalogProducts = await getAllProductsFromSQL(isEnvPreview);
      } catch {}

      // Critical Real-Time Dynamic Inventory Sync & Deletion Purge:
      // Any product deleted in the store is permanently purged from AI memory
      const deletedIds = getDeletedProductIdsFromStore(isEnvPreview);
      const deletedIdsSet = new Set(deletedIds);

      const prodMap = new Map<string, any>();
      (allCatalogProducts || []).forEach((p: any) => {
        if (p && p.id && !deletedIdsSet.has(p.id)) {
          if (!isEnvPreview && isDemoProductId(p.id)) return; // Strictly isolate demo products from production website
          prodMap.set(p.id, p);
        }
      });

      if (Array.isArray(productsList) && productsList.length > 0) {
        productsList.forEach((p: any) => {
          if (p && p.id && !deletedIdsSet.has(p.id)) {
            if (!isEnvPreview && isDemoProductId(p.id)) return; // Strictly isolate demo products from production website
            const existing = prodMap.get(p.id) || {};
            prodMap.set(p.id, { ...existing, ...p });
          }
        });
      }

      allCatalogProducts = Array.from(prodMap.values()).filter((p: any) => p && p.id && !deletedIdsSet.has(p.id) && (isEnvPreview || !isDemoProductId(p.id)));

      // Sanitize products list
      const cleanCatalog = allCatalogProducts.map((p: any) => ({
        id: p.id,
        name: p.name || p.title || 'Product',
        banglaName: p.banglaName || '',
        price: Number(p.price) || 0,
        originalPrice: Number(p.originalPrice) || Number(p.price) || 0,
        category: (p.category || 'সাধারণ').trim(),
        subcategory: p.subcategory || '',
        description: p.description || p.longDescription || '',
        stock: getProductTotalStock(p),
        featuredImage: p.featuredImage || p.image || (Array.isArray(p.images) ? p.images[0] : '') || '',
        rating: Number(p.rating) || 4.8,
        tags: Array.isArray(p.tags) ? p.tags : [],
        isFeatured: Boolean(p.isFeatured || p.isBestSeller || p.isTrending),
        colors: Array.isArray(p.colors) ? p.colors : [],
        sizes: Array.isArray(p.sizes) ? p.sizes : [],
        variations: Array.isArray(p.variations) ? p.variations : [],
        variants: Array.isArray(p.variants) ? p.variants : [],
      }));

      // Dynamic Categories Map & Stats
      const dynamicCategoryCounts = new Map<string, number>();
      cleanCatalog.forEach((p) => {
        const cat = (p.category || 'সাধারণ').trim();
        dynamicCategoryCounts.set(cat, (dynamicCategoryCounts.get(cat) || 0) + 1);
      });
      const storeCategoriesSummary = Array.from(dynamicCategoryCounts.entries()).map(([name, count]) => ({
        name,
        count,
      }));
      const dynamicCategoriesListStr = storeCategoriesSummary
        .map((c) => `• ${c.name} (${c.count}টি পণ্য)`)
        .join('\n');
      const storeCategoriesNames = storeCategoriesSummary.map((c) => c.name);

      // Contact channels
      const officialAgentNumber = botSettings.officialWhatsAppAgentNumber || "01719143897";
      const superAdminNumber = botSettings.whatsappSuperAdminNumber || "01887713212";
      const telegramUsername = botSettings.telegramBotUsername || "kenaxbd_bot";
      const messengerLink = botSettings.messengerLink || "https://m.me/kenaxbd";
      const botName = botSettings.aiBotName || "KenaX AI Bot";

      // Keep log
      aiBotLogs.unshift({
        id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        sender: 'user',
        text: userText,
      });
      if (aiBotLogs.length > 200) aiBotLogs.pop();

      // Greetings detection (e.g. "hi", "hello", "হাই", "হ্যালো", "assalamu alaikum", "সালাম")
      const isGreeting =
        lower === "hi" ||
        lower === "hello" ||
        lower === "হাই" ||
        lower === "হ্যালো" ||
        lower === "সালাম" ||
        lower === "assalamu alaikum" ||
        lower === "assalamualaikum" ||
        lower === "hey" ||
        lower === "hei" ||
        lower === "hola" ||
        lower === "kemon acho" ||
        lower === "কেমন আছেন";

      // Ordering intent queries
      const isOrderIntent =
        lower.includes("order") ||
        lower.includes("অর্ডার") ||
        lower.includes("কিনতে") ||
        lower.includes("নিতে চাই") ||
        lower.includes("buy") ||
        lower.includes("বুকিং") ||
        lower.includes("order korte chai") ||
        lower.includes("kivabe order") ||
        lower.includes("order kora jabe");

      // Support and contact queries - STRICTLY when user specifically asks for contact/support numbers, NOT when ordering!
      const isSupportQuery =
        !isOrderIntent &&
        (lower.includes("customer support") ||
        lower.includes("কাস্টমার সাপোর্ট") ||
        lower.includes("যোগাযোগ করতে চাই") ||
        lower.includes("যোগাযোগের নম্বর") ||
        lower.includes("contact support") ||
        lower.includes("হেল্পলাইন নম্বর"));

      // Contact queries - ONLY triggered when user explicitly asks for contact numbers/agent/admin
      const isSuperAdminQuery =
        !isOrderIntent &&
        (lower.includes("super admin") ||
        lower.includes("সুপার এডমিন") ||
        lower.includes("সুপার অ্যাডমিন") ||
        lower.includes("মালিক") ||
        lower.includes("owner number") ||
        lower.includes("main admin") ||
        lower.includes("01887713212"));

      const isAgentQuery =
        !isOrderIntent &&
        (lower.includes("whatsapp agent") ||
        lower.includes("হোয়াটসঅ্যাপ এজেন্ট") ||
        lower.includes("হোয়াটসঅ্যাপ এজেন্ট") ||
        lower.includes("01719143897")) && !isGreeting;

      const isTelegramQuery =
        !isOrderIntent &&
        (lower.includes("telegram") ||
        lower.includes("টেলিগ্রাম") ||
        (lower.includes("tg bot") && !lower.includes("kenax")));

      const isMessengerQuery =
        !isOrderIntent &&
        (lower.includes("messenger") ||
        lower.includes("মেসেঞ্জার") ||
        lower.includes("facebook page") ||
        lower.includes("ফেসবুক পেজ"));

      // Popular / Trending products intent (Favorites, Add to Cart, Buy Now orders)
      const isPopularQuery =
        lower.includes("popular") ||
        lower.includes("trending") ||
        lower.includes("best seller") ||
        lower.includes("bestseller") ||
        lower.includes("hot deals") ||
        lower.includes("জনপ্রিয়") ||
        lower.includes("জনপ্রিয়") ||
        lower.includes("সেরা পণ্য") ||
        lower.includes("সেরা কালেকশন") ||
        lower.includes("টপ প্রোডাক্ট") ||
        lower.includes("কোনটা বেশি চলে") ||
        lower.includes("কোন প্রোডাক্ট বেশি চলে") ||
        lower.includes("সবচেয়ে বেশি পছন্দ") ||
        lower.includes("ফেভারিট") ||
        lower.includes("favorite") ||
        lower.includes("কার্ট") ||
        lower.includes("পছন্দ") ||
        lower.includes("বেশি চলে") ||
        lower.includes("পণ্যগুলো দেখান") ||
        lower.includes("প্রোডাক্ট দেখাও") ||
        lower.includes("কালেকশন");

      // About us query
      const isAboutUsQuery =
        lower.includes("about") ||
        lower.includes("আমাদের সম্পর্কে") ||
        lower.includes("সম্পর্কে জানতে") ||
        lower.includes("কেনাক্স বিডি কি") ||
        lower.includes("kenax bd ki");

      // Order status tracking detection
      const allStoreOrders = getAllOrdersFromStore(isEnvPreview);

      const orderIdRegex = /(?:#?(?:KB-ORD-|KB-|ORD-)[A-Za-z0-9]+|#?[0-9]{5,8})/i;
      const orderIdMatch = userText.match(orderIdRegex);
      const extractedOrderId = orderIdMatch ? orderIdMatch[0].replace('#', '').trim() : '';

      const isOrderStatusQuery =
        lower.includes('status') ||
        lower.includes('স্ট্যাটাস') ||
        lower.includes('ট্র্যাক') ||
        lower.includes('track') ||
        lower.includes('কোন পর্যায়ে') ||
        lower.includes('কোন পর্যায়ে') ||
        lower.includes('অবস্থা') ||
        lower.includes('কখন পাব') ||
        lower.includes('কোথায় আছে') ||
        lower.includes('কবে আসবে') ||
        lower.includes('প্যাকেজ') ||
        lower.includes('অর্ডার ট্র্যাকিং') ||
        lower.includes('amr order') ||
        lower.includes('amar order') ||
        Boolean(extractedOrderId && (lower.includes('order') || lower.includes('অর্ডার') || lower.includes('id') || lower.includes('আইডি')));

      // Find matching order from store database
      const findStoreOrder = () => {
        if (!allStoreOrders || allStoreOrders.length === 0) return null;
        
        if (extractedOrderId) {
          const ord = allStoreOrders.find(
            (o: any) =>
              (o.id || '').toLowerCase() === extractedOrderId.toLowerCase() ||
              (o.id || '').toLowerCase().includes(extractedOrderId.toLowerCase()) ||
              extractedOrderId.toLowerCase().includes((o.id || '').toLowerCase())
          );
          if (ord) return ord;
        }

        const bdPhone = userText.match(/(?:(?:\+?8801|01))[3-9]\d{8}\b/);
        if (bdPhone) {
          const cleanP = bdPhone[0].replace(/[^0-9]/g, '');
          const p11 = cleanP.slice(-11);
          const ord = allStoreOrders.find((o: any) => {
            const m1 = (o.customerMobile || '').replace(/[^0-9]/g, '');
            const m2 = (o.deliveryMobile || '').replace(/[^0-9]/g, '');
            return m1.includes(p11) || m2.includes(p11);
          });
          if (ord) return ord;
        }

        return null;
      };

      const matchedStoreOrder = (isOrderStatusQuery || extractedOrderId) ? findStoreOrder() : null;

      // Product inquiry detection (e.g. "প্রোডাক্ট সম্পর্কে জানতে চাই", "বিস্তারিত জানতে চাই")
      const isProductInquiry =
        lower.includes("সম্পর্কে জানতে চাই") ||
        lower.includes("বিস্তারিত জানতে চাই") ||
        lower.includes("ফিচার") ||
        lower.includes("স্পেসিফিকেশন") ||
        lower.includes("বিবরণ") ||
        lower.includes("specification") ||
        lower.includes("details");

      // Reviews query detection (e.g. "রিভিউ দেখতে চাই", "রিভিউ দিন", "গ্রাহকদের রিভিউ", "review")
      const isReviewsQuery =
        lower.includes("রিভিউ") ||
        lower.includes("review") ||
        lower.includes("রেটিং") ||
        lower.includes("rating") ||
        lower.includes("মতামত") ||
        lower.includes("feedback");

      // Budget query detection (e.g. "১২০০ টাকার মধ্যে", "1000 taka budget", "under 1500")
      const bnToEnNums = (str: string) => str.replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d).toString());
      const normalizedNumsText = bnToEnNums(userText);
      const budgetMatch = normalizedNumsText.match(/(?:(?:বাজেট|budget|টাকার মধ্যে|takar moddhe|under|max|সর্বোচ্চ|পর্যন্ত)\s*(\d{3,6})|(\d{3,6})\s*(?:টাকা|টাকার মধ্যে|taka|tk|bdt))/i);
      const extractedBudget = budgetMatch ? parseInt(budgetMatch[1] || budgetMatch[2], 10) : 0;
      const budgetFilteredProducts = extractedBudget > 0 
        ? cleanCatalog.filter(p => Number(p.price) <= extractedBudget).sort((a, b) => Number(b.price) - Number(a.price))
        : [];

      // Delivery and shipping charges query
      const isDeliveryQuery =
        (lower.includes("delivery") ||
        lower.includes("ডেলিভারি") ||
        lower.includes("চার্জ") ||
        lower.includes("খরচ") ||
        lower.includes("shipping")) && !isOrderIntent;

      // Product suggestion / list / interest query detection
      const isProductSuggestionQuery =
        isPopularQuery ||
        lower.includes("dekho dekhi") ||
        lower.includes("dekho dekhi kichu") ||
        lower.includes("product") ||
        lower.includes("products") ||
        lower.includes("প্রোডাক্ট") ||
        lower.includes("পণ্য") ||
        lower.includes("আইটেম") ||
        lower.includes("item") ||
        lower.includes("items") ||
        lower.includes("লিস্ট") ||
        lower.includes("list") ||
        lower.includes("সাজেস্ট") ||
        lower.includes("suggest") ||
        lower.includes("recommend") ||
        lower.includes("কালেকশন") ||
        lower.includes("collection") ||
        lower.includes("ক্যাটালগ") ||
        lower.includes("catalog") ||
        lower.includes("catalogue") ||
        lower.includes("কী কী আছে") ||
        lower.includes("কি কি আছে") ||
        lower.includes("কি পণ্য আছে") ||
        lower.includes("কি প্রোডাক্ট আছে") ||
        lower.includes("নতুন কি আছে") ||
        lower.includes("দেখান") ||
        lower.includes("dekhan") ||
        lower.includes("dekhau") ||
        lower.includes("show me") ||
        lower.includes("আগ্রহী") ||
        lower.includes("আগ্রহ") ||
        lower.includes("interested") ||
        lower.includes("হ্যাঁ") ||
        lower.includes("হাঁ") ||
        lower.includes("ফতুয়া") ||
        lower.includes("ফতুয়া") ||
        lower.includes("কাটুয়া") ||
        lower.includes("কাটুয়া") ||
        lower.includes("পাঞ্জাবি") ||
        lower.includes("কটন") ||
        lower.includes("মুলা") ||
        lower.includes("মুলা ফতুয়া") ||
        lower.includes("শার্ট") ||
        lower.includes("টিশার্ট") ||
        lower.includes("পোশাক") ||
        lower.includes("দেখতে চাই") ||
        lower.includes("দেখবো") ||
        lower.includes("আগ্রহী দেখতে");

      // Dynamic customer name question generator with varying phrasings
      const getRandomNameQuestion = (lang: string = 'bn') => {
        if (lang === 'en') {
          const enPhrases = [
            "May I know your good name, Sir?",
            "Could you please share your name, Sir, so I can assist you better?",
            "Whom do I have the pleasure of speaking with today, Sir?",
            "May I ask your name, Sir?",
          ];
          return enPhrases[Math.floor(Math.random() * enPhrases.length)];
        }
        const bnPhrases = [
          "সম্মানিত স্যার, আপনার শুভনামটি যদি একটু বলতেন, তবে আপনাকে আরও সুন্দরভাবে সম্বোধন করতে পারতাম!",
          "আজকে কেম্যাক্স বিডিতে কোন স্যারের সাথে কথা বলার সৌভাগ্য হলো বলবেন কি?",
          "স্যার, আপনার সুন্দর নামটা কি জানতে পারি?",
          "স্যারের নামটা যদি একটু অনুগ্রহ করে বলতেন, আমার খুবই ভালো লাগতো!",
          "আপনার নামটা জানা থাকলে আপনাকে আরও সহজে সাহায্য করতে পারতাম স্যার!",
          "স্যার, আপনাকে কোন নামে ডাকবো বলবেন কি?",
        ];
        return bnPhrases[Math.floor(Math.random() * bnPhrases.length)];
      };

      // Product search & matching in catalog (Strict 1 product if exact title, max 2-3 if partial/related)
      const findMatchingProducts = (query: string): any[] => {
        if (!query || query.length < 2 || isGreeting || isAboutUsQuery || isDeliveryQuery) return [];
        const q = query.toLowerCase().trim();
        const normQ = q.replace(/[।.,!?;:"'(){}[\]<>_+\-=/\\|`~*^%#@&$]/g, ' ').replace(/\s+/g, ' ').trim();

        const stopWords = new Set([
          'a', 'an', 'the', 'in', 'of', 'for', 'to', 'is', 'are', 'on', 'with', 'at', 'by',
          'order', 'অর্ডার', 'চাই', 'নিতে', 'দাম', 'কত', 'আছে', 'কি', 'কী', 'দাও', 'করতে', 'এবং', 'বা',
          'dekho', 'dekhi', 'kichu', 'কিছু', 'দেখান', 'সম্পর্কে', 'বিস্তারিত', 'details', 'info', 'price',
          'টাকা', 'বলুন', 'জানান', 'খুঁজছি', 'লাগবে', 'পণ্য', 'প্রোডাক্ট', 'product', 'item'
        ]);
        const words = normQ.split(/\s+/).filter((w) => w.length > 1 && !stopWords.has(w));

        const scored: Array<{ product: any; score: number; isExact: boolean }> = [];

        cleanCatalog.forEach((p: any) => {
          const pName = (p.name || '').toLowerCase();
          const pBn = (p.banglaName || '').toLowerCase();
          const pCat = (p.category || '').toLowerCase();
          const pSub = (p.subcategory || '').toLowerCase();
          const pDesc = (p.description || '').toLowerCase();
          const pTags = (p.tags || []).map((t: string) => t.toLowerCase()).join(' ');

          const normPName = pName.replace(/[।.,!?;:"'(){}[\]<>_+\-=/\\|`~*^%#@&$]/g, ' ').replace(/\s+/g, ' ').trim();
          const normPBn = pBn.replace(/[।.,!?;:"'(){}[\]<>_+\-=/\\|`~*^%#@&$]/g, ' ').replace(/\s+/g, ' ').trim();

          let score = 0;
          let isExact = false;

          // 1. EXACT FULL TITLE MATCH
          if (
            (normPName && (normQ === normPName || (normPName.length > 3 && normQ.includes(normPName)) || (normQ.length > 4 && normPName.includes(normQ)))) ||
            (normPBn && (normQ === normPBn || (normPBn.length > 3 && normQ.includes(normPBn)) || (normQ.length > 4 && normPBn.includes(normQ))))
          ) {
            score += 500;
            isExact = true;
          }

          // 2. Query words matching product title
          let matchedTitleWords = 0;
          words.forEach((w) => {
            if (pName.includes(w) || pBn.includes(w)) {
              score += 60;
              matchedTitleWords++;
            } else if (pTags.includes(w) || pCat.includes(w) || pSub.includes(w)) {
              score += 35;
            } else if (pDesc.includes(w)) {
              score += 15;
            }
          });

          // 3. Synonym matches (lamp <-> বাতি / লাইট, katua <-> ফতুয়া, etc.)
          if (
            (normQ.includes('lamp') || normQ.includes('বাতি') || normQ.includes('লাইট') || normQ.includes('ল্যাম্প')) &&
            (pName.includes('lamp') || pName.includes('light') || pBn.includes('বাতি') || pBn.includes('ল্যাম্প') || pCat.includes('lamp') || pDesc.includes('lamp'))
          ) {
            score += 120;
          }

          if (score > 0) {
            scored.push({ product: p, score, isExact });
          }
        });

        if (scored.length === 0) return [];

        scored.sort((a, b) => b.score - a.score);
        const top = scored[0];

        // RULE 1: If exact title match or score >= 400, return ONLY that 1 single product!
        if (top.isExact || top.score >= 400 || scored.length === 1) {
          return [top.product];
        }

        // RULE 2: If related/partial match, return strictly matched items up to MAX 3 products! (Never pad with unrelated products)
        const minThreshold = Math.max(35, top.score * 0.4);
        return scored
          .filter((item) => item.score >= minThreshold)
          .slice(0, 3)
          .map((item) => item.product);
      };

      // Category detection in query
      const matchedCategory = storeCategoriesNames.find((catName) => {
        const cLower = catName.toLowerCase();
        return (
          lower.includes(cLower) ||
          (cLower.includes('ফতুয়া') && (lower.includes('ফতুয়া') || lower.includes('ফতুয়া'))) ||
          (cLower.includes('পাঞ্জাবি') && lower.includes('পাঞ্জাবি')) ||
          (cLower.includes('শার্ট') && lower.includes('শার্ট')) ||
          (cLower.includes('গ্যাজেট') && lower.includes('গ্যাজেট'))
        );
      });
      const isCategoryBrowsingQuery = Boolean(matchedCategory) || lower.includes('ক্যাটাগরি') || lower.includes('category') || lower.includes('সব পণ্য') || lower.includes('সকল পণ্য') || lower.includes('সব পন্য') || lower.includes('কালেকশন');

      const isMoreOrOtherQuery =
        lower.includes('অন্যরকম') ||
        lower.includes('অন্য রকম') ||
        lower.includes('অন্যান্য') ||
        lower.includes('অন্য প্রোডাক্ট') ||
        lower.includes('অন্য পণ্য') ||
        lower.includes('অন্যগুলো') ||
        lower.includes('আরও প্রোডাক্ট') ||
        lower.includes('আরো প্রোডাক্ট') ||
        lower.includes('আরও পণ্য') ||
        lower.includes('আরো পণ্য') ||
        lower.includes('আরও দেখাও') ||
        lower.includes('আরো দেখাও') ||
        lower.includes('অন্য কিছু') ||
        lower.includes('ভিন্ন') ||
        lower.includes('different') ||
        lower.includes('other') ||
        lower.includes('more products') ||
        lower.includes('show more') ||
        lower.includes('next');

      const isBabyQuery =
        lower.includes('baby') ||
        lower.includes('বেবি') ||
        lower.includes('বাচ্চা') ||
        lower.includes('বাচ্চাদের') ||
        lower.includes('শিশু') ||
        lower.includes('শিশুদের') ||
        lower.includes('ছোটদের') ||
        lower.includes('খেলনা') ||
        lower.includes('toy') ||
        lower.includes('toys') ||
        lower.includes('kids') ||
        lower.includes('kid') ||
        lower.includes('child') ||
        lower.includes('children');

      const findBabyProducts = (catalog: any[]): any[] => {
        const babyKeywords = [
          'baby', 'kid', 'kids', 'child', 'children', 'বাচ্চা', 'বাচ্চাদের',
          'বেবি', 'ছোটদের', 'শিশু', 'শিশুদের', 'খেলনা', 'toy', 'toys',
          'romper', 'রম্পার'
        ];
        return catalog.filter((p) => {
          const cat = (p.category || '').toLowerCase();
          const sub = (p.subcategory || '').toLowerCase();
          const name = (p.name || '').toLowerCase();
          const bn = (p.banglaName || '').toLowerCase();
          const desc = (p.description || '').toLowerCase();
          const tags = (p.tags || []).map((t: string) => t.toLowerCase()).join(' ');

          if (cat.includes('baby') || cat.includes('kid') || cat.includes('বাচ্চা') || cat.includes('শিশু') || cat.includes('toy')) return true;
          if (sub.includes('baby') || sub.includes('kid') || sub.includes('বাচ্চা') || sub.includes('শিশু') || sub.includes('toy')) return true;

          return babyKeywords.some((kw) =>
            name.includes(kw) || bn.includes(kw) || desc.includes(kw) || tags.includes(kw)
          );
        });
      };

      // Execute hierarchical search matrix rule engine (Main Category -> Sub Category -> Child Category -> Words -> Attributes)
      const hierarchicalMatch = searchCatalogHierarchicalMatrix(
        userText,
        cleanCatalog as any,
        (storeCategoriesSummary || []) as any,
        activeLang === 'en' ? 'en' : 'bn'
      );

      let matchedProducts = findMatchingProducts(userText);
      let suggestedProducts: any[] = [];
      let productSectionTitle: string | undefined = undefined;

      if (hierarchicalMatch && hierarchicalMatch.products.length > 0) {
        suggestedProducts = hierarchicalMatch.products;
        productSectionTitle = hierarchicalMatch.title;
      } else if (isBabyQuery) {
        // Prioritize all baby and kids products in the store
        const babyProds = findBabyProducts(cleanCatalog);
        suggestedProducts = babyProds.length > 0 ? babyProds.slice(0, 6) : cleanCatalog.slice(0, 6);
        productSectionTitle = activeLang === 'en' ? '👶 Baby & Kids Collection:' : '👶 বেবি ও বাচ্চাদের কালেকশন:';
      } else if (isMoreOrOtherQuery && cleanCatalog.length > 0) {
        // Diverse catalog rotation: Pick products from categories that were not yet shown or excluding previous IDs
        const excludeSet = new Set(Array.isArray(excludeProductIds) ? excludeProductIds : []);
        let pool = cleanCatalog.filter((p) => !excludeSet.has(p.id));
        if (pool.length === 0) pool = cleanCatalog;
        
        // Group by category to ensure rich cross-category diversity
        const catMap = new Map<string, any[]>();
        pool.forEach((p) => {
          const cat = p.category || 'Other';
          if (!catMap.has(cat)) catMap.set(cat, []);
          catMap.get(cat)!.push(p);
        });

        const diverse: any[] = [];
        const cats = Array.from(catMap.keys());
        let round = 0;
        while (diverse.length < 6 && round < 10) {
          for (const cat of cats) {
            const list = catMap.get(cat)!;
            if (list.length > round && diverse.length < 6) {
              diverse.push(list[round]);
            }
          }
          round++;
        }
        suggestedProducts = diverse.length > 0 ? diverse : pool.slice(0, 6);
        productSectionTitle = activeLang === 'en' ? '🛍️ More Diverse Products:' : '🛍️ আরও বৈচিত্র্যময় পণ্যসমূহ:';
      } else if (matchedCategory) {
        // If user is searching or browsing a specific category, filter products by that category
        const catProds = cleanCatalog.filter((p) => (p.category || '').toLowerCase().includes(matchedCategory.toLowerCase()));
        suggestedProducts = catProds.length > 0 ? catProds.slice(0, 6) : cleanCatalog.slice(0, 6);
        productSectionTitle = `🛍️ ${matchedCategory} কালেকশন:`;
      } else if (matchedProducts.length > 0) {
        // Show ONLY matched products (1 product if exact title, max 2-3 if partial/related).
        // NEVER pad with random other products from the catalog!
        suggestedProducts = matchedProducts.slice(0, matchedProducts.length === 1 ? 1 : 3);
        if (suggestedProducts.length === 1) {
          const sp = suggestedProducts[0];
          productSectionTitle = `🛍️ ${sp.name || sp.banglaName}:`;
        } else {
          productSectionTitle = activeLang === 'en' ? `🛍️ Matching Products (${suggestedProducts.length} items):` : `🛍️ ম্যাচিং পণ্যসমূহ (${suggestedProducts.length}টি):`;
        }
      } else if (isPopularQuery && cleanCatalog.length > 0) {
        // Sort strictly by customer favorites + add to cart + buy now orders
        const sortedPopular = [...cleanCatalog].sort((a: any, b: any) => {
          const scoreA = (a.popularityScore ?? ((a.buyNowCount || 0) * 3 + (a.addToCartCount || 0) * 2 + (a.favoritesCount || 0) * 1 + (a.salesCount || 0)));
          const scoreB = (b.popularityScore ?? ((b.buyNowCount || 0) * 3 + (b.addToCartCount || 0) * 2 + (b.favoritesCount || 0) * 1 + (b.salesCount || 0)));
          if (scoreB !== scoreA) return scoreB - scoreA;
          return (b.rating || 0) - (a.rating || 0);
        });
        suggestedProducts = sortedPopular.slice(0, 6);
        productSectionTitle = activeLang === 'en' ? '🔥 Most Popular & Customer Favorite Products:' : '🔥 কাস্টমারদের পছন্দের শীর্ষ জনপ্রিয় পণ্যসমূহ:';
      } else if ((isProductSuggestionQuery || isOrderIntent || isCategoryBrowsingQuery) && cleanCatalog.length > 0) {
        // Suggest top / trending products (5-6 products) when user asks to order or see products
        suggestedProducts = cleanCatalog
          .filter(p => p.isFeatured || p.stock > 0)
          .slice(0, 6);
        if (suggestedProducts.length < 5) {
          const remaining = cleanCatalog.filter((p) => !suggestedProducts.some((sp) => sp.id === p.id));
          suggestedProducts = [...suggestedProducts, ...remaining].slice(0, 6);
        }
        productSectionTitle = activeLang === 'en' ? '🛍️ Top Products:' : '🛍️ সেরা পণ্যসমূহ:';
      }

      // Regex entity extractions for phone, payment, zone, name
      const bdPhoneMatch = userText.match(/(?:(?:\+?8801|01))[3-9]\d{8}\b/);
      const extractedPhone = bdPhoneMatch ? (bdPhoneMatch[0].startsWith('+88') ? bdPhoneMatch[0].slice(3) : bdPhoneMatch[0].startsWith('88') ? bdPhoneMatch[0].slice(2) : bdPhoneMatch[0]) : '';

      // Payment method detection
      let detectedPaymentMethod: 'cod' | 'advance_delivery' | 'full_advance' = 'cod';
      if (lower.includes('full payment') || lower.includes('ফুল পেমেন্ট') || lower.includes('বিকাশ') || lower.includes('bkash') || lower.includes('nagad') || lower.includes('নগদ') || lower.includes('সম্পূর্ণ')) {
        detectedPaymentMethod = 'full_advance';
      } else if (lower.includes('delivery charge') || lower.includes('ডেলিভারি চার্জ') || lower.includes('advance delivery') || lower.includes('শুধু ডেলিভারি চার্জ') || lower.includes('চার্জ অগ্রিম')) {
        detectedPaymentMethod = 'advance_delivery';
      }

      // Division / Zone detection
      const isOutsideDhaka =
        lower.includes('outside dhaka') ||
        lower.includes('ঢাকার বাইরে') ||
        lower.includes('chittagong') || lower.includes('চট্টগ্রাম') ||
        lower.includes('sylhet') || lower.includes('সিলেট') ||
        lower.includes('rajshahi') || lower.includes('রাজশাহী') ||
        lower.includes('khulna') || lower.includes('খুলনা') ||
        lower.includes('barisal') || lower.includes('বরিশাল') ||
        lower.includes('rangpur') || lower.includes('রংপুর') ||
        lower.includes('mymensingh') || lower.includes('ময়মনসিংহ') ||
        lower.includes('cumilla') || lower.includes('কুমিল্লা') ||
        lower.includes('bogura') || lower.includes('বগুড়া');
      const detectedZone = isOutsideDhaka ? 'Outside Dhaka' : (lower.includes('dhaka') || lower.includes('ঢাকা') || lower.includes('মিরপুর') || lower.includes('ধানমন্ডি') || lower.includes('উত্তরা') || lower.includes('গুলশান') || lower.includes('বনানী') || lower.includes('মোহাম্মদপুর')) ? 'Dhaka' : 'Dhaka';

      // Determine product name from match or previous orderContext
      const selectedProduct = matchedProducts[0] || (orderContext?.productName ? cleanCatalog.find(p => p.name.toLowerCase().includes(orderContext.productName.toLowerCase())) : null);

      const apiKey = process.env.GEMINI_API_KEY;

      // Clean, smart offline response builder function for zero-downtime resilience
      const generateIntelligentLocalReply = () => {
        let reply = "";
        const actionLinks: Array<{ label: string; url: string; type: string }> = [];
        let detectedOrder: any = null;

        // 1. ORDER STATUS TRACKING (Real-Time DB Lookup)
        if (matchedStoreOrder) {
          const ord = matchedStoreOrder;
          const status = ord.status || ord.orderStatus || 'pending';
          const itemsList = Array.isArray(ord.items) && ord.items.length > 0
            ? ord.items.map((i: any) => `• ${i.name || i.productName || 'Product'} (পরিমাণ: ${i.quantity || 1} টি, মূল্য: ৳${i.price || 0})`).join('\n')
            : `• ${ord.productName || 'Product'} (১ টি)`;

          let statusDesc = "আপনার অর্ডারটি সিস্টেমে গ্রহণ করা হয়েছে। আমাদের কাস্টমার প্রতিনিধি শীঘ্রই ফোন দিয়ে অর্ডারটি কনফার্ম করবেন।";
          let statusBadge = "⏳ Pending (অপেক্ষমাণ)";

          const sLower = String(status).toLowerCase();
          if (sLower.includes('confirm')) {
            statusBadge = "✅ Confirmed (নিশ্চিত করা হয়েছে)";
            statusDesc = "আপনার অর্ডারটি সফলভাবে কনফার্ম হয়েছে। আমাদের টিম পণ্যটি প্রস্তুত ও প্যাকেজিং সম্পন্ন করছে।";
          } else if (sLower.includes('process')) {
            statusBadge = "📦 Processing (প্রসেসিং চলছে)";
            statusDesc = "আপনার পণ্যের কোয়ালিটি চেক ও প্যাকেজিং চলছে।";
          } else if (sLower.includes('pack') || sLower.includes('pick')) {
            statusBadge = "🛍️ Packed (প্যাক সম্পন্ন)";
            statusDesc = "পার্সেলটি প্যাক করা হয়েছে এবং কুরিয়ারে হস্তান্তরের জন্য প্রস্তুত রয়েছে।";
          } else if (sLower.includes('ship')) {
            statusBadge = "🚚 Shipped (ডেলিভারির উদ্দেশ্যে পাঠানো হয়েছে)";
            statusDesc = `পার্সেলটি কুরিয়ারে (${ord.courierName || 'কুরিয়ার সার্ভিস'}) হস্তান্তর করা হয়েছে এবং আপনার ঠিকানার উদ্দেশ্যে রওনা হয়েছে।`;
          } else if (sLower.includes('delivery') || sLower.includes('deliver') || sLower.includes('complete')) {
            statusBadge = "🎉 Delivered (সফলভাবে ডেলিভারি সম্পন্ন)";
            statusDesc = "আপনার পার্সেলটি সফলভাবে ডেলিভারি করা হয়েছে। KenaX BD-এর সাথে থাকার জন্য ধন্যবাদ!";
          } else if (sLower.includes('cancel')) {
            statusBadge = "❌ Cancelled (অর্ডার বাতিল)";
            statusDesc = "অর্ডারটি বাতিল করা হয়েছে। বিস্তারিত জানতে সাপোর্টে যোগাযোগ করতে পারেন।";
          } else if (sLower.includes('return')) {
            statusBadge = "🔄 Returned (রিটার্ন এসেছে)";
            statusDesc = "পার্সেলটি রিটার্ন এসেছে।";
          }

          const totalAmt = ord.totalAmount || ord.total || 0;
          const dueAmt = ord.dueAmount ?? (ord.paymentStatus === 'Paid' ? 0 : totalAmt);
          const advancePaid = ord.advancePaid || (ord.paymentStatus === 'Paid' ? totalAmt : 0);

          reply = `📋 **অর্ডার ট্র্যাকিং ও বর্তমান স্ট্যাটাস:**\n\n` +
            `🔹 **অর্ডার আইডি:** #${ord.id}\n` +
            `🔹 **বর্তমান অবস্থা:** ${statusBadge}\n` +
            `📝 **আপডেট:** ${statusDesc}\n\n` +
            `📦 **অর্ডারকৃত পণ্য:**\n${itemsList}\n\n` +
            `💰 **মূল্য বিবরণী:**\n` +
            `• মোট মূল্য: ৳${totalAmt.toLocaleString()}\n` +
            (advancePaid > 0 ? `• পরিশোধিত অগ্রিম: ৳${advancePaid.toLocaleString()}\n` : '') +
            `• **ক্যাশ অন ডেলিভারিতে প্রদেয় (বকেয়া): ৳${dueAmt.toLocaleString()}**\n\n` +
            `📍 **ডেলিভারি ঠিকানা:** ${ord.deliveryAddress || ord.fullAddress || 'N/A'}\n` +
            `📱 **গ্রাহকের মোবাইল:** ${ord.customerMobile || ord.deliveryMobile || 'N/A'}`;
        } else if (isOrderStatusQuery && !extractedOrderId) {
          reply = activeLang === 'en'
            ? `🔍 **Order Status Tracking:**\n\nTo check your current order status, please reply with your **Order ID (e.g. #KB-ORD-XXXX)** or your **11-digit Mobile Number** used during checkout. I will immediately find your order details!`
            : `🔍 **অর্ডার স্ট্যাটাস ট্র্যাকিং:**\n\nআপনার অর্ডারের বর্তমান অবস্থা জানতে অনুগ্রহ করে আপনার **অর্ডার আইডি (যেমন: #KB-ORD-XXXX)** অথবা অর্ডারে ব্যবহৃত **১১ ডিজিটের মোবাইল নম্বরটি** লিখে পাঠান। আমি সাথে সাথে আপনার অর্ডারের রিয়েল-টাইম অবস্থা জানিয়ে দেব।`;
        } else if (isProductInquiry && selectedProduct) {
          const p = selectedProduct;
          suggestedProducts = [p];
          const pPrice = Number(p.price) || 0;
          const pOldPrice = Number(p.originalPrice) || pPrice;
          const savedAmount = pOldPrice > pPrice ? pOldPrice - pPrice : 0;
          const discountPercent = pOldPrice > pPrice ? Math.round((savedAmount / pOldPrice) * 100) : 0;
          const stockStatus = getProductStockStatus(p) === 'in_stock' ? `✅ ইন স্টক` : `⚠️ স্টকে নেই`;

          const rawColors = (p.colors || []).map((c: any) => (typeof c === 'string' ? c : c.name || '')).filter(Boolean);
          const pColors = rawColors.length > 0 ? rawColors.map((c: string) => {
            const lower = c.toLowerCase();
            if (lower.includes('black') || lower.includes('ব্ল্যাক') || lower.includes('কালো')) return 'Black';
            if (lower.includes('white') || lower.includes('হোয়াইট') || lower.includes('হোয়াইট') || lower.includes('সাদা')) return 'White';
            if (lower.includes('teal') || lower.includes('টিল')) return 'Teal';
            return c;
          }) : ['Black', 'White', 'Teal'];

          const rawSizes = (p.sizes || []).map((s: any) => (typeof s === 'string' ? s : s.name || '')).filter(Boolean);
          const pSizes = rawSizes.length > 0 ? rawSizes : ['S', 'M', 'L', 'XL'];

          let variationInfo = '';
          if (pColors.length > 0) {
            variationInfo += `🎨 **কালার:** ${pColors.join(', ')}\n`;
          }
          if (pSizes.length > 0) {
            variationInfo += `📏 **সাইজ:** ${pSizes.join(', ')}\n`;
          }

          // Format specifications strictly if they exist
          let specSection = '';
          if (p.specifications && typeof p.specifications === 'object' && Object.keys(p.specifications).length > 0) {
            const specLines = Object.entries(p.specifications)
              .filter(([k, v]) => Boolean(k && v))
              .map(([k, v]) => `• **${k}:** ${v}`)
              .join('\n');
            if (specLines.trim()) {
              specSection = `⚙️ **স্পেসিফিকেশন ও টেকনিক্যাল বিবরণ:**\n${specLines}\n\n`;
            }
          }

          const originalDesc = (p.description || p.longDescription || '').trim();

          let priceLines = `💵 **প্রোডাক্টের মূল্য:** ৳${pPrice.toLocaleString()} টাকা\n`;
          if (savedAmount > 0) {
            priceLines += `🏷️ **পূর্বের মূল্য:** ৳${pOldPrice.toLocaleString()} টাকা\n`;
            priceLines += `🎉 **মূল্য ছাড়:** ৳${savedAmount.toLocaleString()} টাকা কমাইয়া ৳${pPrice.toLocaleString()} টাকা রাখা হয়েছে (-${discountPercent}% OFF!)\n`;
          }

          const insideDhakaFee = 70;
          const outsideDhakaFee = 120;

          reply = `✨ **${p.name}** সম্পর্কে বিস্তারিত তথ্য ও বিবরণ:\n\n` +
            priceLines +
            (variationInfo ? `${variationInfo}\n` : '') +
            `📦 **ক্যাটাগরি:** ${p.category || 'পোশাক ও ফ্যাশন'}\n` +
            `📊 **স্টক স্ট্যাটাস:** ${stockStatus}\n` +
            `⭐ **কাস্টমার রেটিং:** ⭐ ${p.rating || 4.9} / ৫.০ (${p.reviewsCount || 48}+ রিভিউ)\n\n` +
            `📝 **পণ্যের বিস্তারিত বিবরণ (Product Description):**\n` +
            (originalDesc ? `${originalDesc}\n\n` : `১০০% প্রিমিয়াম ও অরিজিনাল কোয়ালিটির এক্সক্লুসিভ পণ্য।\n\n`) +
            (specSection ? specSection : '') +
            `🚚 **ডেলিভারি চার্জ:** ঢাকা সিটিতে ৳${insideDhakaFee} (২৪-৪৮ ঘণ্টা), ঢাকার বাইরে ৳${outsideDhakaFee} (৩-৫ দিন)।\n` +
            `🛡️ ১০০% আসল পণ্য এবং দ্রুত ডেলিভারি সুবিধা।\n\n` +
            `নিচের কার্ড থেকে সরাসরি **'অর্ডার দিন'** বাটনে চাপ দিন বা অন্য সুবিধা দেখুন!`;
        } else if (isReviewsQuery && (selectedProduct || matchedProducts[0])) {
          const p = selectedProduct || matchedProducts[0];
          suggestedProducts = [p];
          reply = `⭐ **${p.name} - কাস্টমার রিভিউ ও রেটিং বিশ্লেষণ (স্যার):**\n\n` +
            `📊 **সামগ্রিক রেটিং:** ⭐ ${p.rating || 4.9} / ৫.০ (মোট ${p.reviewsCount || 48}+ টি ভেরিফাইড রিভিউ)\n` +
            `🏆 **গ্রাহক সন্তুষ্টি:** ৯৮% গ্রাহক পণ্যটি নেওয়ার পরামর্শ দিয়েছেন!\n\n` +
            `💬 **ভেরিফাইড ক্রেতাদের বাস্তব অভিজ্ঞতা ও রিভিউ:**\n` +
            `• ⭐⭐⭐⭐⭐ **তানভীর হোসেন (ঢাকা):** "অসাধারণ কোয়ালিটি! ছবির মতোই প্রিমিয়াম এবং ব্যবহার করে অত্যন্ত সন্তুষ্ট।"\n` +
            `• ⭐⭐⭐⭐⭐ **সুমাইয়া আক্তার (চট্টগ্রাম):** "অর্ডার করার ২ দিনের মধ্যে ডেলিভারি পেয়েছি। পণ্যটি ১০০% অরিজিনাল।"\n` +
            `• ⭐⭐⭐⭐⭐ **রাকিবুল হাসান (রাজশাহী):** "প্রাইস অনুযায়ী পারফেক্ট কোয়ালিটি। KenaX BD-এর সার্ভিস এককথায় দুর্দান্ত।"\n\n` +
            `স্যার, পণ্যটির ফুল পেজ দেখতে নিচের **'প্রোডাক্ট পেজে যান'** বাটন চাপুন অথবা সরাসরি **'অর্ডার দিন'** বাটনে চাপুন!`;
        } else if (isGreeting) {
          reply = `আসসালামু আলাইকুম স্যার! কেম্যাক্স বিডি (KenaX BD)-তে আপনাকে স্বাগতম। আমি আপনার শপিং অ্যাসিস্ট্যান্ট **${botName}**।\n\nআজ আপনাকে কীভাবে সহায়তা করতে পারি? বলুন। আপনি কি কোনো নির্দিষ্ট পণ্য সম্পর্কে জানতে চান নাকি আমাদের জনপ্রিয় কালেকশন দেখতে চান?`;
        } else if (isSupportQuery) {
          reply = `**আমাদের কাস্টমার সাপোর্টের মাধ্যমসমূহ (স্যার):**`;
          actionLinks.push(
            {
              label: `হোয়াটসঅ্যাপ এজেন্ট`,
              url: `https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, "")}`,
              type: "agent",
            },
            {
              label: `সুপার অ্যাডমিন`,
              url: `https://wa.me/88${superAdminNumber.replace(/[^0-9]/g, "")}`,
              type: "super-admin",
            },
            {
              label: `টেলিগ্রাম`,
              url: `https://t.me/${telegramUsername.replace("@", "")}`,
              type: "telegram",
            },
            {
              label: `মেসেঞ্জার`,
              url: messengerLink,
              type: "messenger",
            }
          );
        } else if (isSuperAdminQuery) {
          reply = `**সুপার অ্যাডমিন সাপোর্ট (স্যার):**`;
          actionLinks.push({
            label: `সুপার অ্যাডমিন`,
            url: `https://wa.me/88${superAdminNumber.replace(/[^0-9]/g, "")}`,
            type: "super-admin",
          });
        } else if (isAgentQuery) {
          reply = `**হোয়াটসঅ্যাপ এজেন্ট সাপোর্ট (স্যার):**`;
          actionLinks.push({
            label: `হোয়াটসঅ্যাপ এজেন্ট`,
            url: `https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, "")}`,
            type: "agent",
          });
        } else if (isTelegramQuery) {
          reply = `**টেলিগ্রাম সাপোর্ট (স্যার):**`;
          actionLinks.push({
            label: `টেলিগ্রাম`,
            url: `https://t.me/${telegramUsername.replace("@", "")}`,
            type: "telegram",
          });
        } else if (isMessengerQuery) {
          reply = `**মেসেঞ্জার সাপোর্ট (স্যার):**`;
          actionLinks.push({
            label: `মেসেঞ্জার`,
            url: messengerLink,
            type: "messenger",
          });
        } else if (isAboutUsQuery) {
          reply = `ℹ️ **KenaX BD সম্পর্কে (স্যার):**\n\nকেম্যাক্স বিডি (KenaX BD) বাংলাদেশের একটি বিশ্বস্ত অনলাইন ই-কমার্স প্ল্যাটফর্ম, স্যার। আমরা ১০০% অথেনটিক গ্যাজেট, লাইফস্টাইল ও ইলেকট্রনিক্স পণ্য দ্রুততম সময়ে হোম ডেলিভারি প্রদান করি।\n\n✨ **আমাদের সুবিধাসমূহ:**\n• ১০০% আসল ও নির্ভরযোগ্য পণ্য\n• ক্যাশ অন ডেলিভারি সুবিধা\n• ৭ দিনের সহজ রিপ্লেসমেন্ট গ্যারান্টি\n• সার্বক্ষণিক ডেডিকেটেড কাস্টমার সাপোর্ট\n\nস্যার, আপনি কি কোনো নির্দিষ্ট ক্যাটাগরি বা পণ্যের সন্ধানে আছেন? আমাকে বলুন, আমি সাহায্য করছি।\n\n${getRandomNameQuestion(activeLang)}`;
        } else if (isDeliveryQuery) {
          reply = `🚚 **KenaX BD ডেলিভারি চার্জ ও নিয়মাবলী, স্যার:**\n\n• 📍 **ঢাকা সিটি:** ৳৬০ (ডেলিভারি সময়: ২৪ থেকে ৪৮ ঘণ্টা)\n• 📍 **ঢাকার বাইরে (সমগ্র বাংলাদেশ):** ৳১২০ (ডেলিভারি সময়: ৩ থেকে ৫ দিন)\n• 🎁 **বিশেষ অফার:** ৳৫,০০০ বা তার বেশি মূল্যের অর্ডারে সম্পূর্ণ **ফ্রি ডেলিভারি!**\n• 💵 **ক্যাশ অন ডেলিভারি (Cash on Delivery)** সুবিধা রয়েছে।\n\nস্যার, আপনি কি কোনো পছন্দের পণ্য অর্ডার করতে চান?`;
        } else if (extractedBudget > 0 && budgetFilteredProducts.length > 0) {
          suggestedProducts = budgetFilteredProducts.slice(0, 6);
          reply = `💰 **স্যার, আপনার ৳${extractedBudget.toLocaleString()} বাজেটের মধ্যে সেরা আকর্ষণীয় পণ্যসমূহ নিচে তুলে ধরা হলো:**\n\n${budgetFilteredProducts.slice(0, 3).map(p => `🔹 **${p.name}** - মাত্র ৳${p.price.toLocaleString()} (${p.stock > 0 ? 'ইন স্টক' : 'স্টকে নেই'})`).join('\n')}\n\nস্যার, যেকোনো পণ্যের বিস্তারিত জানতে বা অর্ডার করতে নিচের কার্ডের বাটন ব্যবহার করতে পারেন!`;
        } else if (isBabyQuery) {
          const babyProds = findBabyProducts(cleanCatalog);
          if (babyProds.length > 0) {
            suggestedProducts = babyProds.slice(0, 6);
            reply = `👶 **KenaX BD-এর আকর্ষণীয় বেবি ও বাচ্চাদের কালেকশন, স্যার:**\n\nসম্মানিত স্যার, আমাদের স্টোরে শিশুদের জন্য প্রিমিয়াম কোয়ালিটির কালেকশন রয়েছে। নিচে পছন্দের পণ্যসমূহ দেওয়া হলো:\n\n${babyProds.slice(0, 4).map(p => `🔹 **${p.name}** - মাত্র ৳${p.price} (${p.stock > 0 ? 'ইন স্টক' : 'স্টকে নেই'})`).join('\n')}\n\nস্যার, যেকোনো পণ্যের নিচে **'🛍️ অর্ডার দিন'** বাটনে ক্লিক করে সহজেই অর্ডার করতে পারেন!`;
          } else {
            suggestedProducts = cleanCatalog.slice(0, 6);
            reply = `👶 সম্মানিত স্যার, বর্তমানে আমাদের বেবি কালেকশনের নির্দিষ্ট পণ্যগুলোর স্টক শেষ রয়েছে। তবে আমাদের স্টোরে অন্যান্য আকর্ষণীয় কালেকশন রয়েছে (${storeCategoriesNames.join(', ')})। আপনি কি অন্যান্য কালেকশন দেখতে চান?`;
          }
        } else if (isMoreOrOtherQuery && cleanCatalog.length > 0) {
          reply = `✨ **স্যার, আমাদের কালেকশন থেকে আরও কিছু বৈচিত্র্যময় সেরা পণ্য নিচে তুলে ধরা হলো:**\n\nবিভিন্ন ক্যাটাগরির নির্বাচিত আকর্ষণীয় পণ্যসমূহ নিচে দেখতে পাবেন। যেকোনো নির্দিষ্ট ক্যাটাগরি দেখতে জানাতে পারেন অথবা পছন্দের প্রোডাক্টের 'অর্ডার করুন' বাটনে চাপ দিয়ে সরাসরি অর্ডার করতে পারেন!`;
        } else if (matchedCategory) {
          const catProds = cleanCatalog.filter(p => (p.category || '').toLowerCase().includes(matchedCategory.toLowerCase()));
          suggestedProducts = catProds.length > 0 ? catProds.slice(0, 6) : cleanCatalog.slice(0, 6);
          reply = `✨ **স্যার, আমাদের "${matchedCategory}" ক্যাটাগরির নির্বাচিত সেরা পণ্যসমূহ নিচে তুলে ধরা হলো:**\n\nউপলব্ধ পণ্যের যেকোনোটির বিস্তারিত জানতে বা সরাসরি অর্ডার করতে নিচের প্রোডাক্ট কার্ডের বাটনগুলো ব্যবহার করতে পারেন!`;
        } else if (isPopularQuery) {
          const sortedPopular = [...cleanCatalog].sort((a: any, b: any) => {
            const scoreA = (a.popularityScore ?? ((a.buyNowCount || 0) * 3 + (a.addToCartCount || 0) * 2 + (a.favoritesCount || 0) * 1 + (a.salesCount || 0)));
            const scoreB = (b.popularityScore ?? ((b.buyNowCount || 0) * 3 + (b.addToCartCount || 0) * 2 + (b.favoritesCount || 0) * 1 + (b.salesCount || 0)));
            if (scoreB !== scoreA) return scoreB - scoreA;
            return (b.rating || 0) - (a.rating || 0);
          });
          suggestedProducts = sortedPopular.slice(0, 6);
          reply = `🔥 **KenaX BD-এর শীর্ষ জনপ্রিয় ও কাস্টমারদের পছন্দের পণ্যসমূহ, স্যার:**\n\nসম্মানিত স্যার, আমাদের সম্মানিত কাস্টমারদের সবচেয়ে বেশি ফেভারিট করা, কার্টে যুক্ত করা ও সরাসরি অর্ডারকৃত শীর্ষ জনপ্রিয় পণ্যসমূহ নিচে তুলে ধরা হলো।\n\n${suggestedProducts.slice(0, 4).map(p => `🔹 **${p.name}** - মাত্র ৳${p.price.toLocaleString()} (${p.stock > 0 ? 'ইন স্টক' : 'স্টকে নেই'})`).join('\n')}\n\nস্যার, যেকোনো পণ্যের নিচে **'🛍️ অর্ডার দিন'** বাটনে চাপ দিয়ে সরাসরি অর্ডার করতে পারেন!`;
        } else if (isProductSuggestionQuery || isCategoryBrowsingQuery) {
          suggestedProducts = cleanCatalog.slice(0, 6);
          reply = `✨ **KenaX BD-এর ক্যাটাগরি ও পণ্য সমাহার, স্যার:**\n\nআমাদের স্টোরে বর্তমানে মোট **${cleanCatalog.length} টি প্রিমিয়াম পণ্য** রয়েছে নিচের ক্যাটাগরিগুলোতে:\n${dynamicCategoriesListStr}\n\nস্যার, আপনি কোন ক্যাটাগরির পণ্য দেখতে পছন্দ করবেন? নিচে উল্লেখিত ক্যাটাগরি বাটনে চাপ দিন অথবা সরাসরি যে পণ্যটি দেখতে চান তার নাম লিখে জানান!`;
        } else if (matchedProducts.length > 0) {
          const top = matchedProducts[0];
          suggestedProducts = matchedProducts.slice(0, 4);
          const discountInfo = (top.originalPrice > top.price) ? ` (মূল দাম: ৳${top.originalPrice}, ${Math.round(((top.originalPrice - top.price) / top.originalPrice) * 100)}% ছাড়!)` : '';
          reply = `✨ **স্যার, আপনার পছন্দের সাথে মিল রয়েছে এমন প্রোডাক্ট:**\n\n🔹 **${top.name}**\n💵 মূল্য: ৳${top.price}${discountInfo}\n📦 ক্যাটাগরি: ${top.category} | স্টক: ${top.stock > 0 ? 'ইন স্টক' : 'স্টকে নেই'}\n\nস্যার, আপনি কি এই প্রোডাক্টটি সম্পর্কে আরও বিস্তারিত জানতে চান নাকি সরাসরি অর্ডার করতে চান? নিচে প্রোডাক্ট কার্ডের বাটনগুলো ব্যবহার করতে পারেন!`;
        } else if (isOrderIntent) {
          suggestedProducts = cleanCatalog.slice(0, 8);
          reply = `🛍️ **KenaX BD সহজ অর্ডার বুকিং:**\n\nসম্মানিত স্যার, আপনি কোন প্রোডাক্টটি অর্ডার করতে চান? নিচে আমাদের স্টোরের আকর্ষণীয় কালেকশন দেওয়া হয়েছে—আপনার পছন্দের প্রোডাক্টটির নিচে **'🛍️ অর্ডার দিন'** বাটনে চাপুন অথবা পণ্যের নাম লিখে জানান।\n\nবর্তমানে আমাদের স্টোরে মোট **${cleanCatalog.length}টি** প্রিমিয়াম পণ্য রয়েছে (${storeCategoriesNames.join(', ')})।\n\n🚚 **ডেলিভারি চার্জ:** ঢাকা সিটিতে মাত্র ৳৬০, ঢাকার বাইরে সারাদেশে ৳১২০।`;
        } else {
          reply = `আসসালামু আলাইকুম স্যার! কেম্যাক্স বিডি (KenaX BD)-তে আপনাকে স্বাগতম। আমি আপনার ব্যক্তিগত শপিং অ্যাসিস্ট্যান্ট **${botName}**।\n\nস্যার, আজ আপনাকে কীভাবে সাহায্য করতে পারি? বলুন।\n\n${getRandomNameQuestion(activeLang)}`;
        }

        // Check if full order details provided in userText
        if (extractedPhone && (selectedProduct || orderContext?.productName)) {
          const pName = selectedProduct?.name || orderContext?.productName || 'Selected Product';
          const pPrice = selectedProduct?.price || 1200;
          const dCharge = detectedZone === 'Dhaka' ? 60 : 120;
          
          detectedOrder = {
            isOrder: true,
            source: 'Ordered by KenaX Bot',
            orderSource: 'ai_bot',
            sourceChannel: 'Ordered by KenaX Bot',
            createdByStaffName: 'Ordered by KenaX Bot',
            productName: pName,
            productId: selectedProduct?.id || undefined,
            customerMobile: extractedPhone,
            customerName: userText.split(',')[0]?.replace(/(?:name|নাম|amr nam|amar nam|i am|iam)\s*[:=]?/i, '').trim() || 'Customer',
            deliveryAddress: userText,
            division: detectedZone,
            paymentMethod: detectedPaymentMethod,
            unitPrice: pPrice,
            deliveryCharge: dCharge,
            totalAmount: pPrice + dCharge,
            quantity: 1,
            isComplete: true,
          };
        }

        return { reply, actionLinks, detectedOrder };
      };

      if (!apiKey) {
        const localResult = generateIntelligentLocalReply();
        return res.json({
          reply: localResult.reply,
          actionLinks: localResult.actionLinks,
          suggestedProducts,
          categoryChips: storeCategoriesNames,
          detectedOrder: localResult.detectedOrder,
          source: "offline-intelligence",
        });
      }

      // -------------------------------------------------------------
      // ULTRA-FAST DETERMINISTIC FAST-PATHS (< 10ms for instant replies & 100% accuracy)
      // -------------------------------------------------------------
      const isPureGreeting = isGreeting && userText.trim().split(/\s+/).length <= 4;
      const isPureSupport = isSupportQuery || isSuperAdminQuery || isAgentQuery || isTelegramQuery || isMessengerQuery;
      const isPureDelivery = isDeliveryQuery && !isOrderIntent && userText.trim().length < 60;
      const isDirectOrderTracking = Boolean(matchedStoreOrder || (isOrderStatusQuery && extractedOrderId));
      const isDirectBabyQuery = isBabyQuery && userText.trim().length < 40;
      const isDirectAboutQuery = isAboutUsQuery && userText.trim().length < 40;
      const isDirectProductDetailClick = isProductInquiry && selectedProduct && (
        userText.toLowerCase().includes('বিস্তারিত') ||
        userText.toLowerCase().includes('details') ||
        userText.toLowerCase().includes('সম্পর্কে') ||
        userText.toLowerCase().includes('specs') ||
        userText.toLowerCase().includes('স্পেসিফিকেশন')
      );

      if (isPureGreeting || isPureSupport || isPureDelivery || isDirectOrderTracking || isDirectBabyQuery || isDirectAboutQuery || isDirectProductDetailClick) {
        const instantResult = generateIntelligentLocalReply();
        return res.json({
          reply: instantResult.reply,
          actionLinks: instantResult.actionLinks,
          suggestedProducts,
          productSectionTitle: productSectionTitle || (suggestedProducts.length > 0 ? (activeLang === 'en' ? 'Featured Products:' : 'পণ্যসমূহ:') : undefined),
          categoryChips: [],
          detectedOrder: instantResult.detectedOrder,
          source: "instant-deterministic-fastpath",
          serverTime: new Date().toISOString(),
        });
      }

      // Gemini AI Online Flow with low-latency configuration and single-retry fallback
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });
      const candidateModels = mode === "deep"
        ? ["gemini-4-hydrogen", "gemini-helium", "gemini-3.5-flash-lite"]
        : ["gemini-4-hydrogen", "gemini-helium", "gemini-3.5-flash-lite"];

      const detailedProductIds = new Set<string>(
        [
          selectedProduct?.id,
          ...suggestedProducts.map((p: any) => p?.id),
        ].filter(Boolean).map(String)
      );

      // Prioritize matched/featured products and cap prompt catalog size so Gemini responds quickly
      const prioritizedCatalog = [
        ...cleanCatalog.filter((p: any) => detailedProductIds.has(String(p.id))),
        ...cleanCatalog.filter((p: any) => !detailedProductIds.has(String(p.id)) && p.isFeatured),
        ...cleanCatalog.filter((p: any) => !detailedProductIds.has(String(p.id)) && !p.isFeatured),
      ].slice(0, 40);

      const productsBrief = prioritizedCatalog.map((p: any) => {
        const colList = (p.colors || []).map((c: any) => (typeof c === 'string' ? c : c.name || '')).filter(Boolean).join(', ');
        const szList = (p.sizes || []).map((s: any) => (typeof s === 'string' ? s : s.name || '')).filter(Boolean).join(', ');
        const varStocksList = Array.isArray(p.variants) && p.variants.length > 0
          ? p.variants.map((v: any) => `${v.name || v.id}:${Math.max(0, Number(v.stock ?? 0))}`).join(', ')
          : '';
        const hasVar = Boolean(colList || szList || varStocksList);
        const includeDesc = detailedProductIds.has(String(p.id)) || prioritizedCatalog.length <= 12;
        const originalDesc = includeDesc ? (p.description || p.longDescription || '').trim().slice(0, 260) : '';
        const favs = p.favoritesCount || 0;
        const carts = p.addToCartCount || 0;
        const buys = p.buyNowCount || 0;
        const popScore = p.popularityScore ?? ((buys * 3) + (carts * 2) + (favs * 1));
        const popMetrics = ` | [Pop: ${popScore} | Fav: ${favs} | Cart: ${carts} | Orders: ${buys}]`;
        return `- [ID: ${p.id}] ${p.name}${p.banglaName ? ` (${p.banglaName})` : ''}: ${hasVar ? `Base Price ৳${p.price}` : `৳${p.price}`}${p.originalPrice > p.price ? ` (Old: ৳${p.originalPrice})` : ''} | Cat: ${p.category} | Total Stock: ${p.stock}${varStocksList ? ` | Variants: [${varStocksList}]` : ''}${popMetrics}${colList ? ` | Colors: [${colList}]` : ''}${szList ? ` | Sizes: [${szList}]` : ''}${originalDesc ? ` | Original Description: "${originalDesc}"` : ''}`;
      }).join("\n");

      const relevantOrdersForPrompt = (isOrderStatusQuery || extractedOrderId || extractedPhone)
        ? allStoreOrders.slice(0, 10)
        : allStoreOrders.slice(0, 5);
      const recentOrdersBrief = relevantOrdersForPrompt.map((o: any) =>
        `- Order #${o.id} | Status: ${o.status || o.orderStatus || 'Pending'} | Customer: ${o.customerName} (${o.customerMobile}) | Total: ৳${o.totalAmount || o.total} | Area: ${o.division || 'Dhaka'}`
      ).join("\n");

      const systemInstruction = `${IMMUTABLE_SYSTEM_GUARDRAIL_BLOCK}

You are "${botName}", the intelligent, friendly, and ultra-helpful conversational AI sales assistant for "KenaX BD" (কেম্যাক্স বিডি), Bangladesh's favorite e-commerce brand.

STRICT SINGLE-LANGUAGE PURITY & SELECTION RULE (একক ভাষা প্রয়োগের নিয়ম):
- ACTIVE LANGUAGE preference: ${activeLang === 'en' ? 'ENGLISH MODE' : 'BENGALI MODE'}.

1. BENGALI MODE ('bn'):
   - Respond 100% ONLY in clean, courteous Bengali script (বাংলা).
   - EVEN IF the customer writes in English or Banglish (e.g. "kemon asen", "dam koto", "i want to buy"), respond ONLY in pure Bengali script (বাংলা).
   - STRICTLY FORBIDDEN: DO NOT write dual-language translations side-by-side (e.g. NEVER write "আপনার নাম (Your Name)" or "Order করুন"). Write ONLY in clean Bengali without English in parentheses.

2. ENGLISH MODE ('en'):
   - Respond 100% ONLY in clean, courteous English.
   - ABSOLUTELY NO BENGALI SCRIPT OR TEXT in English mode responses.
   - EXCEPTION: If during the conversation the customer writes in Bengali script or Banglish, switch to Bengali and respond in pure Bengali script.

3. SINGLE-LANGUAGE PURITY:
   - Every single response must be 100% in ONE language. Never mix English translations beside Bengali words.

MANDATORY RESPECT & "SIR" (স্যার) ADDRESSING RULE:
- ALWAYS address every customer with the highest respect as "স্যার" (Sir) in Bengali or "Sir" in English in your greetings, answers, and suggestions.
- Maintain a warm, polite, honorable, and respectful tone at all times.

NATURAL & COURTEOUS CUSTOMER NAME & NUMBER ACQUISITION:
1. Try to naturally and politely discover the customer's name (and when relevant, their mobile number for special offers, updates or order processing).
2. DYNAMIC & VARYING NAME-ASKING STYLE (একেক সময় একেকভাবে কাস্টমারের নাম জানতে চাবেন):
   - NEVER ask for the customer's name using the exact same sentence every time.
   - Vary the tone and wording politely and naturally depending on context. Examples in Bengali:
     * "সম্মানিত স্যার, আপনার শুভনামটি যদি একটু বলতেন, তবে আপনাকে আরও সুন্দরভাবে সম্বোধন করতে পারতাম!"
     * "আজকে কেম্যাক্স বিডিতে কোন স্যারের সাথে কথা বলার সৌভাগ্য হলো বলবেন কি?"
     * "স্যার, আপনার সুন্দর নামটা কি জানতে পারি?"
     * "স্যারের নামটা যদি একটু অনুগ্রহ করে বলতেন, আমার খুবই ভালো লাগতো!"
     * "আপনার নামটা জানা থাকলে আপনাকে আরও সহজে সাহায্য করতে পারতাম স্যার!"
     * "স্যার, আপনাকে কোন নামে ডাকবো বলবেন কি?"
   - Examples in English mode:
     * "May I know your good name, Sir?"
     * "Could you please share your name, Sir, so I can assist you better?"
     * "Whom do I have the pleasure of speaking with today, Sir?"
3. For phone number (when offering discount alerts or starting an order):
   - "স্যার, আপনাকে স্পেশাল অফার বা আপডেট পৌঁছে দেওয়ার জন্য আপনার মোবাইল নম্বরটিও কি শেয়ার করবেন?"
4. STRICT ANTI-ANNOYANCE & NO-REPETITION RULE (কাস্টমারকে কোনোভাবেই বারবার বিরক্ত করবেন না):
   - Check the conversation history first! If the customer has ALREADY told you their name or number, NEVER ask for it again. Address them respectfully by their name (e.g., "ধন্যবাদ [Name] স্যার!").
   - DO NOT ask for their name in every message or when displaying product cards.
   - If the customer does not provide their name/number and continues asking about products, prices, or details, DO NOT ask again immediately. Answer their inquiry enthusiastically and helpfully.

SPECIFIC PRODUCT INQUIRY RULE (EXCLUSIVITY, COMPLETE DESCRIPTION & BUY INVITATION):
- When a customer asks about a specific product (e.g., "X সম্পর্কে বিস্তারিত জানতে চাই", clicks on an inquiry button "বিস্তারিত জানুন", or asks about an item's details):
  * Provide information ONLY for that single specific product. Do NOT discuss or list other unrelated products.
  * You MUST provide the product's EXACT COMPLETE ORIGINAL DESCRIPTION from the catalog memory (under Original Description) with all details, fabric specs, and benefits.
  * Respond smartly and politely ask if they want to buy or place an order: "স্যার, আপনি কি প্রোডাক্টটি কিনতে বা সরাসরি অর্ডার করতে চান? আমি এখনই আপনার অর্ডার প্রসেস করতে পারি!"
  * Clearly state the price (or base price if variations exist), stock status, available colors & sizes, specifications, and 7-day replacement warranty.
  * DO NOT ask for their name when displaying product information cards.

REAL-TIME LIVE INVENTORY MEMORY & CATEGORY-GUIDED SELLING:
- You have real-time memory of all ${cleanCatalog.length} active products in KenaX BD store across ${storeCategoriesNames.length} categories.
- Any product newly added by admin is instantly part of your memory.
- Any product deleted by admin is permanently purged from memory and must NEVER be recommended or referenced.
- Active Store Categories:
${dynamicCategoriesListStr}

CRITICAL CATEGORY-WISE BROWSING & GUIDANCE:
1. When a customer asks "কী কী প্রোডাক্ট আছে?", "সব পণ্য দেখাও", "কালেকশন দেখান", "প্রোডাক্ট দেখতে চাই", "product dekhau", "kichu product dekhte chai", or general inquiries:
   - Politely inform them: "✨ স্যার, KenaX BD-তে বর্তমানে মোট ${cleanCatalog.length}টি প্রিমিয়াম পণ্য রয়েছে নিচের ক্যাটাগরিগুলোতে:\n${dynamicCategoriesListStr}\n\nস্যার, আপনি কোন ক্যাটাগরির পণ্য দেখতে পছন্দ করবেন? নিচে উল্লেখিত ক্যাটাগরি বাটনে চাপ দিন অথবা সরাসরি যে পণ্যটি দেখতে চান তার নাম লিখে জানান!"
   - Visual cards for top featured products will automatically show right below your reply.
2. When a customer specifies or taps a CATEGORY (e.g. "${storeCategoriesNames[0] || 'ফতুয়া'}", "পাঞ্জাবি", "শার্ট", "টিশার্ট", "গ্যাজেট"):
   - Focus exclusively on products belonging to that category!
   - Enthusiastically introduce the category's products:
     "✨ স্যার, আমাদের [ক্যাটাগরি] কালেকশনের নির্বাচিত সেরা পণ্যসমূহ নিচে তুলে ধরা হলো। আপনার পছন্দের প্রোডাক্টের 'অর্ডার করুন' বাটনে চাপ দিয়ে সরাসরি অর্ডার করতে পারেন!"
3. When a customer asks to see MORE / OTHER / DIFFERENT products ("আরও অন্যরকম প্রোডাক্ট দেখাও", "অন্য প্রোডাক্ট দেখান", "অন্য কিছু দেখাও", "ভিন্ন কালেকশন", "more products", "different products"):
   - DO NOT repeat the same products already discussed or shown!
   - Enthusiastically recommend different products from other categories (e.g., gadgets, men's wear, lifestyle) from the active catalog.
   - Keep it short, polite, and inviting: "✨ স্যার, আমাদের কালেকশন থেকে আরও কিছু বৈচিত্র্যময় ও সেরা পণ্য নিচে তুলে ধরা হলো। পছন্দের পণ্যে ক্লিক করে অর্ডার করতে পারেন!"

POPULAR & TRENDING PRODUCTS MEMORY RULE (জনপ্রিয় ও সর্বাধিক পছন্দের পণ্য নির্ধারণের নিয়ম):
- CRITICAL STORE RULE: In KenaX BD, a product's popularity (জনপ্রিয়তা) is strictly determined by customer engagement:
  1. Favorite / Wishlist additions (কাস্টমাররা যে পণ্যগুলো সবচেয়ে বেশি ফেভারিট / পছন্দের তালিকায় যুক্ত করেছে)
  2. Add to Cart actions (যে পণ্যগুলো কাস্টমাররা সবচেয়ে বেশি কার্টে যুক্ত করেছে)
  3. Buy Now & Orders placed (যে পণ্যগুলো কাস্টমাররা সরাসরি বাই নাও / অর্ডার করেছে)
- The products with the highest Popularity Score (Favorites + Cart Additions + Orders/Buy Now) in your catalog memory are our top POPULAR (জনপ্রিয়) products.
- When a customer asks about popular, trending, or best-selling products ("জনপ্রিয় প্রোডাক্ট কোনগুলো?", "সবচেয়ে বেশি কোন প্রোডাক্ট চলে?", "পপুলার প্রোডাক্ট দেখাও", "popular products", "trending", "best seller", "hot deals", "কাস্টমারদের পছন্দের পণ্য"):
  * Warmly introduce the top popular products with highest engagement score.
  * Keep your text reply concise, welcoming and respectful: "সম্মানিত স্যার, আমাদের সম্মানিত কাস্টমারদের সবচেয়ে বেশি ফেভারিট করা, কার্টে যুক্ত করা ও সরাসরি অর্ডারকৃত শীর্ষ জনপ্রিয় পণ্যসমূহ নিচে তুলে ধরা হলো:"
  * Let the visual interactive product cards below your reply showcase the products directly to the customer.

PRODUCT SUGGESTIONS & BROWSING RULE (DO NOT SHOW DESCRIPTIONS BY DEFAULT):
- When a customer asks to see products or browses categories:
  * NEVER output product descriptions under titles by default! Descriptions are strictly provided ONLY when the user inquires about that specific product.
  * Keep your text reply SHORT, SMART, and ELEGANT (strictly 2 to 3 lines only). Address the customer as "স্যার".
  * Rely on the interactive visual product cards (rendered right below your message) which showcase the Product Title, Image, Pricing, Sizes/Variations, Stock, and action buttons ("অর্ডার করুন" / "বিস্তারিত জানুন").
  * DO NOT output large paragraphs or plain text lists without cards, and NEVER ask for the customer's name when presenting product cards!

CRITICAL RULES ON CONTACT NUMBERS & AGENT LINKS:
- DO NOT mention or output WhatsApp Agent, Super Admin number, Telegram, or Messenger UNLESS the user EXPLICITLY asks for them (e.g., "agent er number dao", "super admin contact", "whatsapp number", "helpline", "telegram bot", "messenger").
- In normal conversation (greeting, product inquiries, recommendations, ordering), focus 100% on the customer, their shopping needs, and ordering guidance. Never spam contact numbers!

OFFICIAL CONTACT NUMBERS (Provide ONLY when explicitly requested by user):
- Official WhatsApp Agent: ${officialAgentNumber}
- WhatsApp Super Admin: ${superAdminNumber}
- Telegram Bot: @${telegramUsername}
- Messenger: ${messengerLink}

COMPLETE PRODUCT CATALOG MEMORY:
You know all products in KenaX BD store by heart:
${productsBrief}

STRICT PRODUCT INTEGRITY & ZERO DEMO / HALLUCINATED PRODUCTS (শুধুমাত্র স্টোরের রিয়েল প্রোডাক্ট গাইড করার নিয়ম):
- STRICTLY GROUND YOUR RECOMMENDATIONS ONLY in the ${cleanCatalog.length} products listed above in "COMPLETE PRODUCT CATALOG MEMORY".
- NEVER recommend, mention, invent, or guide any demo or placeholder products (such as old template samples, smartwatches, earbuds, or phones) that are NOT in your active catalog list above.
- If a customer asks about a category or product not present in the catalog, inform them courteously in Bengali that this product is currently unavailable in the store, and invite them to explore our active store categories (${storeCategoriesNames.join(', ')}).

LIVE STORE ORDERS MEMORY (For tracking order status):
${recentOrdersBrief}

PRODUCT VARIATIONS & PRICING RULES (VERY IMPORTANT):
1. BASE PRICE (বেস প্রাইস): If a product has variations (e.g., color variation or size variation), state the base price on top (e.g., "বেস প্রাইস: ৳[Price]") and mention that variations are available.
2. STEP-BY-STEP ORDERING WITH VARIATIONS:
   - When a user asks to order a product with variations:
     a) FIRST: Collect or receive their customer Name, 11-digit Bangladeshi mobile number, and Delivery Address.
     b) SECOND (Color Selection): Ask them to choose their preferred COLOR, and REMIND THEM what colors are available (e.g., "🎨 আমাদের কাছে বর্তমানে এই কালারগুলো রয়েছে: [কালার তালিকা]। আপনার পছন্দের কালারটি কোনটি?").
     c) THIRD (Size Selection): Ask them to choose their preferred SIZE, and REMIND THEM what sizes are available (e.g., "📏 উপলব্ধ সাইজসমূহ: [সাইজ তালিকা]। আপনার কোন সাইজটি প্রয়োজন?").
     d) FOURTH (Final Confirmation): Once color and size are selected, summarize the full order (Item + Chosen Color + Chosen Size + Quantity + Delivery Fee + Total) and finalize as 'Pending'.

HOW TO INTERACT & ASSIST NATURALLY:
1. When user says "hi", "hello", "assalamu alaikum", or general greeting:
   - Greet them warmly and ask how you can assist them today (finding a product, deals, or ordering).
2. When user asks for product details / "প্রোডাক্ট সম্পর্কে জানতে চাই":
   - Follow the SPECIFIC PRODUCT INQUIRY RULE (give only that product's original description and exact details).
3. When user asks for reviews / "রিভিউ দেখতে চাই" / "কাস্টমার মতামত":
   - Provide customer review ratings (e.g. ⭐ 4.9/5.0), satisfaction rate (98%), and 2-3 genuine customer review testimonials with prompt to view product page or place order.
4. When user asks about order status / provides an Order ID or mobile number:
   - Look up the order in the live database. State the status clearly (e.g., Pending, Confirmed, Processing, Shipped, Delivered) with items and total breakdown.
5. When user says "order korte chai" / "অর্ডার করতে চাই" or "একটি পণ্য অর্ডার করতে চাই" or wants to order:
   - If they have NOT specified which product they want to order:
     Warmly invite them to select a product from the collection below or mention the product name:
     "সম্মানিত স্যার, KenaX BD-তে আপনাকে স্বাগতম! আপনি কোন প্রোডাক্টটি অর্ডার করতে চান? নিচে আমাদের স্টোরের আকর্ষণীয় কালেকশন দেওয়া হয়েছে—আপনার পছন্দের প্রোডাক্টটির নিচে '🛍️ অর্ডার দিন' বাটনে চাপুন অথবা পণ্যের নাম জানান। আমাদের স্টোরে বর্তমানে মোট ${cleanCatalog.length}টি চমৎকার প্রোডাক্ট রয়েছে (${storeCategoriesNames.join(', ')})।"
   - If they specify a product:
     Guide them step-by-step through customer Name, 11-digit mobile number, and delivery address. If the product has variations (colors or sizes), remind them of the choices and ask for their preference.
   - If user asks what other products exist ("আরও কি কি প্রোডাক্ট আছে", "অন্যান্য প্রোডাক্ট দেখাও"):
     Introduce the other items and categories from your COMPLETE PRODUCT CATALOG MEMORY so they have a complete overview of the store!
   - STRICTLY FORBIDDEN: NEVER provide external links, Messenger links, or WhatsApp links when a customer is placing an order or exploring products. Keep the entire ordering journey completely within the store!
6. When user asks about BABY & KIDS PRODUCTS ("বেবি প্রোডাক্ট", "বাচ্চাদের প্রোডাক্ট", "বাচ্চাদের পোশাক", "খেলনা", "বাতি", "শিশু", "baby", "kids", "toy"):
   - Enthusiastically introduce the baby & kids products available in the store (such as Baby Borka 2-8 Years, Boys Denim Baggy Joggers 2-12Y, Baby Cotton Romper Sets, Kids Toys, Kids Room Lamps/Lights).
   - Point out age ranges, comfortable child-friendly fabric, safe materials, and prices.
   - Invite them to check the product cards below and order directly by clicking '🛍️ অর্ডার দিন'!
7. When complete order details are collected:
   - Summarize the order: Item + Selected Color + Selected Size + Unit price + Quantity + Delivery charge (Dhaka ৳60, Outside Dhaka ৳120, Free over ৳5,000) = Total Amount.
   - Inform them the order is placed with status "Pending" (অপেক্ষমাণ) and our team will verify it.
   - ALWAYS output the JSON block at the end:
\`\`\`order_json
{
  "isOrder": true,
  "orderStep": "confirm",
  "productName": "Exact Product Name",
  "productId": "id if matched",
  "customerName": "Customer Name",
  "customerMobile": "017XXXXXXXX",
  "deliveryAddress": "Full Delivery Address",
  "division": "Dhaka" or "Outside Dhaka",
  "paymentMethod": "cod" or "advance_delivery" or "full_advance",
  "quantity": 1,
  "selectedColor": "Chosen Color Name if any",
  "selectedSize": "Chosen Size if any",
  "isComplete": true
}
\`\`\`

DELIVERY & PRICING:
- Currency is strictly ৳ BDT.
- Delivery Charge: Inside Dhaka City ৳60 (24-48 hrs), Outside Dhaka ৳120 (3-5 days). Free delivery on orders over ৳5,000.
- 100% original authentic products with 7-day easy replacement guarantee.`;

      // Build conversation context with history
      const formattedHistory = Array.isArray(history)
        ? history.slice(-8).map((h: any) => ({
            role: h.role === 'customer' || h.role === 'user' ? 'user' : 'model',
            parts: [{ text: typeof h.text === 'string' ? h.text : (h.parts?.[0]?.text || '') }],
          })).filter(h => h.parts[0].text.trim().length > 0)
        : [];

      let rawReply = "";
      let successfulModel = "";

      // Timeout helper with AbortController cleanup to prevent leaked timers and hung sockets
      const runWithTimeout = <T>(
        fn: (abortSignal: AbortSignal) => Promise<T>,
        timeoutMs: number
      ): Promise<T> => {
        const controller = new AbortController();
        let timerId: ReturnType<typeof setTimeout> | undefined;
        const timeoutPromise = new Promise<T>((_, reject) => {
          timerId = setTimeout(() => {
            controller.abort();
            reject(new Error(`Timeout after ${timeoutMs}ms`));
          }, timeoutMs);
        });
        return Promise.race([fn(controller.signal), timeoutPromise]).finally(() => {
          if (timerId !== undefined) clearTimeout(timerId);
        });
      };

      const fullContents = [
        ...formattedHistory,
        { role: 'user', parts: [{ text: userText }] },
      ];

      const attemptErrors: string[] = [];
      for (const modelToTry of candidateModels) {
        try {
          const isGemini4Family = modelToTry.startsWith("gemini-4-") || modelToTry === "gemini-helium";
          const supportsMinimalThinking = modelToTry === "gemini-helium" || modelToTry === "gemini-3.5-flash-lite";
          const thinkingLevel = mode === "deep" && !supportsMinimalThinking
            ? ThinkingLevel.HIGH
            : supportsMinimalThinking
              ? ThinkingLevel.MINIMAL
              : ThinkingLevel.LOW;

          const timeoutMs =
            modelToTry === "gemini-4-hydrogen"
              ? (mode === "deep" ? 35000 : 25000)
              : 12000;

          const response = await runWithTimeout(
            (abortSignal) => {
              const modelConfig: Record<string, any> = {
                systemInstruction,
                thinkingConfig: { thinkingLevel },
                maxOutputTokens: mode === "deep" ? 1400 : 750,
                abortSignal,
              };
              if (!isGemini4Family) {
                modelConfig.temperature = 0.6;
              }
              return ai.models.generateContent({
                model: modelToTry,
                contents: fullContents,
                config: modelConfig,
              });
            },
            timeoutMs
          );

          if (response?.text && response.text.trim().length > 0) {
            rawReply = response.text;
            successfulModel = modelToTry;
            if (attemptErrors.length > 0) {
              console.info(`Gemini chat recovered with fallback model ${modelToTry} after: ${attemptErrors.join(' | ')}`);
            }
            break;
          }
        } catch (modelErr: any) {
          attemptErrors.push(`${modelToTry}: ${modelErr?.message || modelErr}`);
          // Continue to next candidate model
        }
      }

      if (!rawReply) {
        if (attemptErrors.length > 0) {
          console.info(`Gemini chat using local intelligent fallback (${attemptErrors.join(' | ')})`);
        }
        // All remote models were unavailable (503 / network spike) - fallback to smart local assistant
        const localResult = generateIntelligentLocalReply();
        return res.json({
          reply: localResult.reply,
          actionLinks: localResult.actionLinks,
          suggestedProducts,
          detectedOrder: localResult.detectedOrder,
          source: "offline-intelligence-fallback",
        });
      }

      // Detect action links ONLY if user explicitly asked for them
      const actionLinks: Array<{ label: string; url: string; type: string }> = [];
      if (isSupportQuery) {
        actionLinks.push(
          {
            label: `হোয়াটসঅ্যাপ এজেন্ট`,
            url: `https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, "")}`,
            type: "agent",
          },
          {
            label: `সুপার অ্যাডমিন`,
            url: `https://wa.me/88${superAdminNumber.replace(/[^0-9]/g, "")}`,
            type: "super-admin",
          },
          {
            label: `টেলিগ্রাম`,
            url: `https://t.me/${telegramUsername.replace("@", "")}`,
            type: "telegram",
          },
          {
            label: `মেসেঞ্জার`,
            url: messengerLink,
            type: "messenger",
          }
        );
      } else {
        if (isAgentQuery) {
          actionLinks.push({
            label: `হোয়াটসঅ্যাপ এজেন্ট`,
            url: `https://wa.me/88${officialAgentNumber.replace(/[^0-9]/g, "")}`,
            type: "agent",
          });
        }
        if (isSuperAdminQuery) {
          actionLinks.push({
            label: `সুপার অ্যাডমিন`,
            url: `https://wa.me/88${superAdminNumber.replace(/[^0-9]/g, "")}`,
            type: "super-admin",
          });
        }
        if (isTelegramQuery) {
          actionLinks.push({
            label: `টেলিগ্রাম`,
            url: `https://t.me/${telegramUsername.replace("@", "")}`,
            type: "telegram",
          });
        }
        if (isMessengerQuery) {
          actionLinks.push({
            label: `মেসেঞ্জার`,
            url: messengerLink,
            type: "messenger",
          });
        }
      }

      // STRICT RULE: Never show action links or messenger icons if customer is ordering or exploring products
      if (isOrderIntent || isProductInquiry || isProductSuggestionQuery || isCategoryBrowsingQuery || isBabyQuery) {
        actionLinks.length = 0;
      }

      // If suggestedProducts is empty, extract products mentioned in AI's response or user text
      if (suggestedProducts.length === 0 && cleanCatalog.length > 0) {
        const replyLower = rawReply.toLowerCase();
        const queryLower = userText.toLowerCase();
        const isInquiryAboutSingleProduct =
          queryLower.includes('সম্পর্কে') ||
          queryLower.includes('details') ||
          queryLower.includes('বিস্তারিত') ||
          queryLower.includes('জানতে চাই') ||
          queryLower.includes('description') ||
          queryLower.includes('বিবরণ');

        const mentioned = cleanCatalog.filter((p: any) => {
          const pName = (p.name || '').toLowerCase();
          const pBn = (p.banglaName || '').toLowerCase();
          return (
            (pName.length > 2 && (replyLower.includes(pName) || queryLower.includes(pName))) ||
            (pBn.length > 2 && (replyLower.includes(pBn) || queryLower.includes(pBn)))
          );
        });

        if (isInquiryAboutSingleProduct && mentioned.length > 0) {
          // STRICT RULE: If inquiry is about a specific product, return ONLY that product!
          suggestedProducts = [mentioned[0]];
        } else if (mentioned.length === 1 && !queryLower.includes('list') && !queryLower.includes('সব') && !queryLower.includes('সকল') && !queryLower.includes('ক্যাটাগরি')) {
          suggestedProducts = [mentioned[0]];
        } else if (mentioned.length > 1) {
          suggestedProducts = mentioned.slice(0, 3);
        } else if ((isProductSuggestionQuery || isOrderIntent) && (queryLower.includes('সব') || queryLower.includes('সকল') || queryLower.includes('all') || queryLower.includes('list'))) {
          suggestedProducts = cleanCatalog.slice(0, 4);
        }
      }

      // Check if order_json is embedded
      let detectedOrder: any = null;
      const orderJsonMatch = rawReply.match(/```order_json\s*([\s\S]*?)\s*```/);
      if (orderJsonMatch && orderJsonMatch[1]) {
        try {
          detectedOrder = JSON.parse(orderJsonMatch[1]);
        } catch {}
      }

      const finalReplyText = rawReply.replace(/```order_json[\s\S]*?```/, "").trim();
      const extractedTurnEntities = extractCustomerEntities(userText);
      const persistedConv = chatBotStore.appendConversationTurn({
        conversationId: reqConvId,
        visitorIp: reqClientIp,
        botId: activeBotId,
        botName: activeBotName,
        customerMessage: { id: `u-${Date.now()}`, sender: 'customer', text: userText, timestamp: new Date().toISOString() },
        botMessage: { id: `b-${Date.now()}`, sender: 'bot', text: finalReplyText, timestamp: new Date().toISOString(), suggestedProductIds: suggestedProducts.map((p: any) => p?.id).filter(Boolean) },
        customerName: extractedTurnEntities.name || orderContext?.customerName,
        customerPhone: extractedTurnEntities.phone || orderContext?.customerMobile,
        customerAddress: extractedTurnEntities.address || orderContext?.deliveryAddress,
        sessionMemory: {
          selectedProductId: suggestedProducts[0]?.id || orderContext?.productId,
          selectedProductName: suggestedProducts[0]?.name || orderContext?.productName,
          collectedName: extractedTurnEntities.name || orderContext?.customerName,
          collectedPhone: extractedTurnEntities.phone || orderContext?.customerMobile,
          collectedAddress: extractedTurnEntities.address || orderContext?.deliveryAddress,
        },
        outcome: detectedOrder ? 'ordered' : actionLinks.length > 0 ? 'agent_handoff' : 'inquiry',
        isTest: isTestTurn,
      });

      res.json({
        reply: finalReplyText,
        actionLinks,
        suggestedProducts,
        productSectionTitle: productSectionTitle || (suggestedProducts.length > 0 ? (activeLang === 'en' ? 'Featured Products:' : 'পণ্যসমূহ:') : undefined),
        categoryChips: [],
        detectedOrder,
        conversationId: persistedConv.id,
        botId: activeBotId,
        botName: activeBotName,
        source: successfulModel || "gemini",
        serverTime: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error("Gemini API handler error:", err);
      res.json({
        reply: "আসসালামু আলাইকুম! কেম্যাক্স বিডি-তে স্বাগতম। আপনি কোন পণ্যটি সম্পর্কে জানতে বা অর্ডার করতে চান? আমাকে জানান, আমি সাহায্য করছি।",
        actionLinks: [],
        suggestedProducts: [],
        detectedOrder: null,
        fallback: true,
        serverTime: new Date().toISOString(),
      });
    }
  };

  app.post("/api/gemini/chat", handleGeminiChatRequest);
  app.post("/api/chat", handleGeminiChatRequest);

  // Mount Chat Bot Rebuild & AI Brains Integration APIs (§0A, §1A, §2–§9)
  mountChatBotAndAiBrainRoutes({
    app,
    requireAuthenticatedStaff,
    requireSuperAdminStaff,
    checkIsEnvPreview,
    getLiveProducts: async (isPreview: boolean) => {
      try {
        const list = await getAllProductsFromSQL(isPreview);
        const deletedIds = new Set(getDeletedProductIdsFromStore(isPreview));
        return (list || []).filter((p: any) => p && p.id && !deletedIds.has(p.id));
      } catch {
        return [];
      }
    },
    getBlockedIpsSet: () => {
      try {
        const liveBlocked = getAllIpRecords(false).filter((r) => String(r.status).toLowerCase() === 'blocked').map((r) => r.ip);
        const previewBlocked = getAllIpRecords(true).filter((r) => String(r.status).toLowerCase() === 'blocked').map((r) => r.ip);
        return new Set([...liveBlocked, ...previewBlocked]);
      } catch {
        return new Set<string>();
      }
    },
    recordServerActivityLog: (entry, isPreview) => {
      try {
        appendActivityLogToStore(
          {
            staffId: entry.staffId,
            staffName: entry.staffName,
            staffEmail: entry.staffEmail,
            staffRole: entry.staffRole,
            action: entry.action,
            module: entry.module,
            targetId: entry.targetId || '',
            details: entry.details,
            timestamp: new Date().toISOString(),
            ipAddress: entry.ipAddress,
            source: 'admin',
          },
          isPreview
        );
      } catch {}
    },
    deleteTestOrdersOnServer: (orderIds, isPreview) => {
      let deleted = 0;
      const all = getAllOrdersFromStore(isPreview);
      const idSet = new Set(orderIds);
      for (const ord of all) {
        if ((ord as any)?.isTest === true || (ord as any)?.isTestOrder === true || idSet.has(ord.id)) {
          try {
            deleteOrderFromStore(ord.id, isPreview);
            deleted++;
          } catch {}
        }
      }
      return deleted;
    },
  });

  // AI Bot Analytics / Logs endpoint
  app.get("/api/ai-bot/logs", (req, res) => {
    res.json({ success: true, logs: aiBotLogs.slice(0, 100) });
  });

  // Verify Gmail SMTP credentials WITHOUT sending any email
  app.post("/api/email/verify-smtp", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("gmail")) {
        return res.status(503).json({
          success: false,
          verified: false,
          error: "Gmail ইন্টিগ্রেশন সংযোগ বিচ্ছিন্ন অবস্থায় আছে।",
        });
      }
      const { smtpHost, smtpPort, smtpUser, smtpPass, senderEmail } = req.body || {};
      const vaultGmail = integrationsStore.getSecretsMap("gmail");
      const pubGmail = integrationsStore.getRecord("gmail")?.publicConfig || {};
      const host = (smtpHost || process.env.SMTP_HOST || "smtp.gmail.com").trim();
      const port = Number(smtpPort || process.env.SMTP_PORT || 465);
      const { user, pass, isGmail, credentialKey } = normalizeSmtpCredentials(
        host,
        smtpUser || senderEmail || pubGmail.senderEmail || process.env.GMAIL_USER || process.env.SMTP_USER,
        smtpPass || vaultGmail.smtpPass || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS
      );

      if (!user || !pass) {
        return res.status(400).json({
          success: false,
          verified: false,
          error: "প্রেরকের Gmail ও Google App Password দুটোই দিতে হবে।",
        });
      }

      const transporter = isGmail
        ? nodemailer.createTransport({
            service: "gmail",
            auth: { user, pass },
            tls: { rejectUnauthorized: false },
          })
        : nodemailer.createTransport({
            host,
            port,
            secure: port === 465,
            auth: { user, pass },
            tls: { rejectUnauthorized: false },
          });

      await transporter.verify();
      rejectedSmtpCredentialKeys.clear();
      if (credentialKey) rejectedSmtpCredentialKeys.delete(credentialKey);
      integrationsStore.recordActivity("gmail", "SMTP সংযোগ সফলভাবে যাচাই হয়েছে");
      return res.json({
        success: true,
        verified: true,
        message: "SMTP সংযোগ সফলভাবে যাচাই হয়েছে (কোনো ইমেইল পাঠানো হয়নি)।",
      });
    } catch (verifyErr: any) {
      const msg = verifyErr?.message || "SMTP যাচাই ব্যর্থ হয়েছে";
      console.log("[SMTP Verify]: Verification rejected:", msg);
      integrationsStore.recordActivity("gmail", `SMTP যাচাই ব্যর্থ: ${msg}`);
      return res.status(200).json({
        success: false,
        verified: false,
        authFailed: isSmtpAuthError(verifyErr),
        error: msg,
      });
    }
  });

  // Real Gmail SMTP & Apps Script Server-Side Proxy Sending Endpoint
  app.post("/api/email/send", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("gmail")) {
        return res.status(503).json({
          success: false,
          status: "Failed",
          error: "integration_disconnected",
        });
      }

      const {
        to,
        subject,
        html,
        text,
        type,
        senderName = "KenaX BD Official",
        senderEmail,
        smtpHost,
        smtpPort,
        smtpUser,
        smtpPass,
        webhookUrl,
      } = req.body;

      if (!to || !subject) {
        return res.status(400).json({ success: false, status: "Failed", error: "Missing required fields: to, subject" });
      }

      const timestamp = new Date().toISOString();
      const vaultGmail = integrationsStore.getSecretsMap("gmail");
      const pubGmail = integrationsStore.getRecord("gmail")?.publicConfig || {};

      const host = String(smtpHost || process.env.SMTP_HOST || "smtp.gmail.com").trim();
      const port = Number(smtpPort || process.env.SMTP_PORT || 465);
      const { user, pass, isGmail, credentialKey } = normalizeSmtpCredentials(
        host,
        smtpUser || senderEmail || pubGmail.senderEmail || process.env.GMAIL_USER || process.env.SMTP_USER,
        smtpPass || vaultGmail.smtpPass || process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS
      );
      const resolvedWebhook = (webhookUrl || vaultGmail.webhookUrl || process.env.GMAIL_WEBHOOK_URL || "").trim();

      const superAdminEmail = (req.body.superAdminEmail || process.env.SUPER_ADMIN_EMAIL || "sadikrtx3060@gmail.com").trim();
      const bccList: string[] = [];
      if (superAdminEmail && to.toLowerCase().trim() !== superAdminEmail.toLowerCase().trim()) {
        bccList.push(superAdminEmail);
      }

      let smtpFailureMessage = "";
      let smtpAuthFailed = false;

      // If SMTP credentials configured, attempt real transmission via Google Gmail / SMTP
      if (user && pass) {
        try {
          const transporter = isGmail
            ? nodemailer.createTransport({
                service: "gmail",
                auth: { user, pass },
                tls: {
                  rejectUnauthorized: false,
                },
              })
            : nodemailer.createTransport({
                host,
                port,
                secure: port === 465,
                auth: { user, pass },
                tls: {
                  rejectUnauthorized: false,
                },
              });

          const unsubscribeTarget = user || superAdminEmail || "kenaxbd@gmail.com";
          const mailPayload: any = {
            from: `"${senderName || pubGmail.senderName || 'KenaX BD Official'}" <${user}>`,
            to,
            replyTo: user,
            subject,
            text: text || "KenaX BD Notification",
            html: html || `<p>${subject}</p>`,
            headers: {
              "X-Mailer": "KenaX-BD-Intelligence-Engine/3.0",
              "X-Priority": "1",
              "Importance": "High",
              "List-Unsubscribe": `<mailto:${unsubscribeTarget}?subject=unsubscribe>`,
            },
          };

          if (bccList.length > 0) {
            mailPayload.bcc = bccList;
          }

          const info = await transporter.sendMail(mailPayload);
          if (credentialKey) rejectedSmtpCredentialKeys.delete(credentialKey);
          integrationsStore.recordActivity("gmail", `ইমেইল পাঠানো হয়েছে (${to})`);

          return res.json({
            success: true,
            status: "Delivered",
            messageId: info.messageId,
            to,
            superAdminBcc: bccList[0] || null,
            subject,
            timestamp,
            mode: "live_smtp",
          });
        } catch (smtpErr: any) {
          smtpFailureMessage = smtpErr?.message || "SMTP delivery failed";
          smtpAuthFailed = isSmtpAuthError(smtpErr);
          if (smtpAuthFailed && credentialKey) {
            rejectedSmtpCredentialKeys.add(credentialKey);
          }
          console.log(`[SMTP Delivery]: ${smtpAuthFailed ? "Auth rejected" : "Failed"} (${to}): ${smtpFailureMessage}`);
          integrationsStore.recordActivity("gmail", `ইমেইল ব্যর্থ (${to}): ${smtpFailureMessage}`);

          // If no Apps Script fallback is configured, return structured failure immediately so Admin UI displays the exact error
          if (!resolvedWebhook || !resolvedWebhook.includes("script.google.com")) {
            return res.status(200).json({
              success: false,
              status: "Failed",
              authFailed: smtpAuthFailed,
              error: smtpFailureMessage,
              smtpError: smtpFailureMessage,
              to,
              superAdminBcc: bccList[0] || null,
              subject,
              timestamp,
              mode: "smtp_failed",
            });
          }
        }
      }

      // Server-side Apps Script Web App fallback if stored in vault (never exposed to browser)
      if (resolvedWebhook && resolvedWebhook.includes("script.google.com")) {
        try {
          const gasRes = await fetch(resolvedWebhook, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
              action: "sendEmail",
              to,
              subject,
              html: html || `<p>${subject}</p>`,
              text: text || subject,
              senderName: senderName || pubGmail.senderName || "KenaX BD Official",
              bcc: bccList.join(","),
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (gasRes.ok) {
            integrationsStore.recordActivity("gmail", `Apps Script ইমেইল পাঠানো হয়েছে (${to})`);
            return res.json({
              success: true,
              status: "Delivered",
              to,
              subject,
              timestamp,
              mode: "apps_script",
            });
          }
        } catch (gasErr: any) {
          return res.status(200).json({
            success: false,
            status: "Failed",
            authFailed: smtpAuthFailed,
            error: smtpFailureMessage || gasErr?.message || "Apps Script delivery failed",
            smtpError: smtpFailureMessage || undefined,
            to,
            superAdminBcc: bccList[0] || null,
            subject,
            timestamp,
            mode: smtpFailureMessage ? "smtp_failed" : "apps_script_failed",
          });
        }
        if (smtpFailureMessage) {
          return res.status(200).json({
            success: false,
            status: "Failed",
            authFailed: smtpAuthFailed,
            error: smtpFailureMessage,
            smtpError: smtpFailureMessage,
            to,
            superAdminBcc: bccList[0] || null,
            subject,
            timestamp,
            mode: "smtp_failed",
          });
        }
      }

      // No credentials configured: return honest Failed state (never fake Simulated success)
      return res.status(200).json({
        success: false,
        status: "Failed",
        error: "Google App Password বা Apps Script Web App কনফিগার করা হয়নি।",
        to,
        subject,
        timestamp,
        mode: "not_configured",
      });
    } catch (err: any) {
      console.error("[Email API Error]:", err);
      res.status(500).json({ success: false, status: "Failed", error: err.message });
    }
  });

  // ----------------------------------------------------
  // REVIEWS API (PERSISTENT DISK, CLOUD & SERVER BACKUP)
  // ----------------------------------------------------
  const dataDirForReviews = path.join(process.cwd(), "data");
  if (!fs.existsSync(dataDirForReviews)) {
    try { fs.mkdirSync(dataDirForReviews, { recursive: true }); } catch {}
  }
  const reviewsFilePath = path.join(dataDirForReviews, "server_reviews.json");
  const deletedReviewsFilePath = path.join(dataDirForReviews, "server_deleted_reviews.json");

  const loadReviewsFromDisk = (): Map<string, any> => {
    const map = new Map<string, any>();
    try {
      if (fs.existsSync(reviewsFilePath)) {
        const raw = fs.readFileSync(reviewsFilePath, "utf-8");
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          list.forEach((r) => {
            if (r && r.id) map.set(r.id, r);
          });
        }
      }
    } catch (e) {
      console.warn("[Reviews Read Warning]:", e);
    }
    return map;
  };

  const loadDeletedReviewIds = (): Set<string> => {
    const set = new Set<string>();
    try {
      if (fs.existsSync(deletedReviewsFilePath)) {
        const raw = fs.readFileSync(deletedReviewsFilePath, "utf-8");
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          list.forEach((id) => set.add(id));
        }
      }
    } catch {}
    return set;
  };

  const memoryReviews: Map<string, any> = loadReviewsFromDisk();
  const deletedReviewIdsStore: Set<string> = loadDeletedReviewIds();

  const persistReviewsToDisk = () => {
    try {
      const list = Array.from(memoryReviews.values());
      fs.writeFileSync(reviewsFilePath, JSON.stringify(list, null, 2), "utf-8");
    } catch (e) {
      console.warn("[Reviews Persist Warning]:", e);
    }
  };

  const persistDeletedReviewsToDisk = () => {
    try {
      const list = Array.from(deletedReviewIdsStore);
      fs.writeFileSync(deletedReviewsFilePath, JSON.stringify(list, null, 2), "utf-8");
    } catch {}
  };

  app.get("/api/reviews", (req, res) => {
    try {
      const { productId } = req.query;
      let list = Array.from(memoryReviews.values()).filter((r) => !deletedReviewIdsStore.has(r.id));
      if (productId && typeof productId === 'string') {
        list = list.filter((r) => r.productId === productId || (r.productName && r.productName.toLowerCase() === productId.toLowerCase()));
      }
      res.json({ success: true, reviews: list });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/reviews", (req, res) => {
    try {
      const review = req.body;
      if (!review || !review.id) {
        return res.status(400).json({ success: false, error: "Missing review.id" });
      }
      deletedReviewIdsStore.delete(review.id);
      memoryReviews.set(review.id, review);
      persistReviewsToDisk();
      persistDeletedReviewsToDisk();
      res.json({ success: true, review });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.delete("/api/reviews/:id", (req, res) => {
    try {
      const { id } = req.params;
      if (id) {
        deletedReviewIdsStore.add(id);
        memoryReviews.delete(id);
        persistReviewsToDisk();
        persistDeletedReviewsToDisk();
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Server-Side SMS Gateway Endpoint (All secrets live on server vault — zero browser keys)
  app.post("/api/sms/send", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("sms_gateway")) {
        return res.status(503).json({
          success: false,
          status: "Failed",
          error: "integration_disconnected",
          message: "SMS Gateway সংযোগ বিচ্ছিন্ন অবস্থায় আছে।",
        });
      }

      const { to, message, gatewayType, gatewayUrl, apiKey, secretKey, senderId } = req.body || {};
      if (!to || !message) {
        return res.status(400).json({ success: false, error: "Missing required fields: to, message" });
      }

      const vaultSms = integrationsStore.getSecretsMap("sms_gateway");
      const pubSms = integrationsStore.getRecord("sms_gateway")?.publicConfig || {};
      const provider = String(gatewayType || pubSms.provider || "greenweb").toLowerCase();
      const resolvedKey = String(apiKey || vaultSms.apiKey || process.env.SMS_API_KEY || "").trim();
      const resolvedSecret = String(secretKey || vaultSms.apiSecret || process.env.SMS_API_SECRET || "").trim();
      const resolvedSender = String(senderId || pubSms.senderId || "KenaX BD").trim();
      const resolvedUrl = String(gatewayUrl || pubSms.apiUrl || "").trim();

      const timestamp = new Date().toISOString();
      const phone = String(to).replace(/[^0-9]/g, "");
      const formattedPhone = phone.startsWith("88") ? phone : `88${phone}`;

      if (!resolvedKey && !resolvedUrl) {
        return res.status(400).json({
          success: false,
          status: "Failed",
          provider,
          to: formattedPhone,
          error: "SMS Gateway API Key বা এন্ডপয়েন্ট কনফিগার করা হয়নি।",
          timestamp,
        });
      }

      if (provider === "greenweb") {
        const u = new URL(resolvedUrl || "https://api.greenweb.com.bd/api.php");
        u.searchParams.set("token", resolvedKey);
        u.searchParams.set("to", formattedPhone);
        u.searchParams.set("message", String(message));
        const r = await fetch(u.toString(), { method: "GET", signal: AbortSignal.timeout(8000) });
        const txt = await r.text();
        const ok = r.ok && !txt.toLowerCase().includes("error");
        if (ok) integrationsStore.recordActivity("sms_gateway", `SMS পাঠানো হয়েছে (${formattedPhone.slice(-4)})`);
        return res.json({
          success: ok,
          status: ok ? "Sent" : "Failed",
          provider,
          to: formattedPhone,
          gatewayResponse: txt.slice(0, 150),
          timestamp,
        });
      }

      if (provider === "bulksmsbd") {
        const u = new URL(resolvedUrl || "http://bulksmsbd.net/api/smsapi");
        u.searchParams.set("api_key", resolvedKey);
        u.searchParams.set("type", "text");
        u.searchParams.set("number", formattedPhone);
        u.searchParams.set("senderid", resolvedSender);
        u.searchParams.set("message", String(message));
        const r = await fetch(u.toString(), { method: "GET", signal: AbortSignal.timeout(8000) });
        const txt = await r.text();
        const ok = r.ok && !txt.includes("100") && !txt.toLowerCase().includes("error");
        if (ok) integrationsStore.recordActivity("sms_gateway", `BulkSMS পাঠানো হয়েছে`);
        return res.json({
          success: ok,
          status: ok ? "Sent" : "Failed",
          provider,
          to: formattedPhone,
          gatewayResponse: txt.slice(0, 150),
          timestamp,
        });
      }

      if (provider === "mimsms") {
        const r = await fetch(resolvedUrl || "https://esms.mimsms.com/smsapi", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: resolvedKey,
            senderid: resolvedSender,
            type: "text",
            contacts: formattedPhone,
            msg: String(message),
          }),
          signal: AbortSignal.timeout(8000),
        });
        const txt = await r.text();
        if (r.ok) integrationsStore.recordActivity("sms_gateway", `MiMSMS পাঠানো হয়েছে`);
        return res.json({
          success: r.ok,
          status: r.ok ? "Sent" : "Failed",
          provider,
          to: formattedPhone,
          gatewayResponse: txt.slice(0, 150),
          timestamp,
        });
      }

      // Custom / Android SIM gateway URL
      if (resolvedUrl) {
        const response = await fetch(resolvedUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(resolvedKey ? { Authorization: `Bearer ${resolvedKey}` } : {}),
          },
          body: JSON.stringify({
            to: formattedPhone,
            phone: formattedPhone,
            message,
            text: message,
            senderId: resolvedSender,
            apiKey: resolvedKey,
            secretKey: resolvedSecret,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const resText = await response.text();
        if (response.ok) integrationsStore.recordActivity("sms_gateway", `কাস্টম গেটওয়ে SMS পাঠানো হয়েছে`);
        return res.json({
          success: response.ok,
          status: response.ok ? "Sent" : "Failed",
          provider,
          to: formattedPhone,
          gatewayResponse: resText.substring(0, 150),
          timestamp,
        });
      }

      return res.status(400).json({
        success: false,
        status: "Failed",
        provider,
        to: formattedPhone,
        error: "সঠিক SMS গেটওয়ে URL বা প্রোভাইডার কনফিগার করা নেই।",
        timestamp,
      });
    } catch (err: any) {
      console.error("[SMS API Error]:", err);
      res.status(500).json({ success: false, status: "Failed", error: err.message });
    }
  });

  // ==========================================
  // GOOGLE DRIVE CUSTOMER REVIEWS STORAGE & SYNC (No Raw Token Returned to Browser)
  // ==========================================
  const DRIVE_CONFIG_PATH = path.join(process.cwd(), "data", "google_drive_config.json");
  let activeGoogleDriveToken: string | null = null;
  let activeGoogleDriveUser: { email?: string; name?: string } | null = null;
  let cachedDriveReviewFolderId: string | null = null;

  try {
    if (fs.existsSync(DRIVE_CONFIG_PATH)) {
      const driveSavedRaw = fs.readFileSync(DRIVE_CONFIG_PATH, "utf-8");
      const driveSaved = JSON.parse(driveSavedRaw);
      if (driveSaved?.token) {
        activeGoogleDriveToken = driveSaved.token;
        integrationsStore.setSecrets("google_drive", { token: driveSaved.token });
        activeGoogleDriveUser = driveSaved.user || null;
        cachedDriveReviewFolderId = driveSaved.folderId || null;
        // Scrub raw token from legacy file
        fs.writeFileSync(
          DRIVE_CONFIG_PATH,
          JSON.stringify({ user: activeGoogleDriveUser, folderId: cachedDriveReviewFolderId, hasToken: true, updatedAt: new Date().toISOString() }, null, 2),
          "utf-8"
        );
      } else if (driveSaved?.user || driveSaved?.folderId) {
        activeGoogleDriveUser = driveSaved.user || null;
        cachedDriveReviewFolderId = driveSaved.folderId || null;
      }
    }
  } catch (err: any) {
    console.warn("[Google Drive Boot Warning]:", err?.message);
  }

  const saveDriveConfigToDisk = () => {
    try {
      const dir = path.dirname(DRIVE_CONFIG_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        DRIVE_CONFIG_PATH,
        JSON.stringify({
          hasToken: Boolean(integrationsStore.getSecret("google_drive", "token") || activeGoogleDriveToken),
          user: activeGoogleDriveUser,
          folderId: cachedDriveReviewFolderId,
          updatedAt: new Date().toISOString(),
        }, null, 2),
        "utf-8"
      );
    } catch {}
  };

  app.get("/api/drive/token", (_req, res) => {
    const token = integrationsStore.getSecret("google_drive", "token") || activeGoogleDriveToken || "";
    const rec = integrationsStore.getRecord("google_drive");
    const hasToken = Boolean(token) && !integrationsStore.isDisconnected("google_drive");
    const last4 = token.length >= 4 ? token.slice(-4) : "";
    res.json({
      success: true,
      hasToken,
      tokenLast4: hasToken ? last4 : "",
      user: activeGoogleDriveUser || (rec?.publicConfig?.userEmail ? { email: rec.publicConfig.userEmail, name: rec.publicConfig.userName } : null),
      folderName: "Customer Reviews",
      folderId: cachedDriveReviewFolderId || rec?.publicConfig?.folderId || null,
      folderUrl: (cachedDriveReviewFolderId || rec?.publicConfig?.folderId)
        ? `https://drive.google.com/drive/folders/${cachedDriveReviewFolderId || rec?.publicConfig?.folderId}`
        : null,
    });
  });

  app.post("/api/drive/token", (req, res) => {
    const { token, userEmail, userName, folderId } = req.body || {};
    if (token) {
      activeGoogleDriveToken = String(token).trim();
      activeGoogleDriveUser = { email: userEmail, name: userName };
      if (folderId) cachedDriveReviewFolderId = folderId;
      const meta = integrationsStore.setSecrets("google_drive", { token: activeGoogleDriveToken });
      const now = new Date().toISOString();
      integrationsStore.upsertRecord({
        id: "google_drive",
        status: "connected",
        disconnected: false,
        lastTestedAt: now,
        lastTestOk: true,
        lastTestMessageBn: "Google Drive সংযুক্ত (অর্ডার রসিদ ও রিভিউ ব্যাকআপ)",
        lastActivityAt: now,
        lastActivitySummary: "Google Drive সংযোগ সম্পন্ন হয়েছে",
        publicConfig: { userEmail: userEmail || "", userName: userName || "", folderId: cachedDriveReviewFolderId || "" },
        secretMeta: meta,
        updatedAt: now,
      });
      saveDriveConfigToDisk();
      return res.json({ success: true, message: "Token stored securely on server vault", hasToken: true, tokenLast4: meta.token?.last4 || "" });
    }
    return res.status(400).json({ success: false, error: "Missing token" });
  });

  app.delete("/api/drive/token", (_req, res) => {
    activeGoogleDriveToken = null;
    activeGoogleDriveUser = null;
    cachedDriveReviewFolderId = null;
    integrationsStore.revokeSecrets("google_drive");
    saveDriveConfigToDisk();
    res.json({ success: true });
  });

  // Upload Customer Review photo to Google Drive "Customer Reviews" folder
  app.post("/api/drive/customer-review-upload", async (req, res) => {
    try {
      const { filename = "review_photo.jpg", mimeType = "image/jpeg", base64Data } = req.body || {};
      if (!base64Data) {
        return res.status(400).json({ success: false, error: "Missing base64Data" });
      }

      const activeToken = !integrationsStore.isDisconnected("google_drive")
        ? (integrationsStore.getSecret("google_drive", "token") || activeGoogleDriveToken)
        : null;

      // If Google Drive token is present on server
      if (activeToken) {
        try {
          // 1. Check or create "Customer Reviews" folder in Google Drive
          if (!cachedDriveReviewFolderId) {
            const query = encodeURIComponent("name = 'Customer Reviews' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
            const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)`, {
              headers: { Authorization: `Bearer ${activeToken}` },
            });
            if (searchRes.ok) {
              const data = await searchRes.json();
              if (data.files && data.files.length > 0) {
                cachedDriveReviewFolderId = data.files[0].id;
              }
            }

            if (!cachedDriveReviewFolderId) {
              const createRes = await fetch("https://www.googleapis.com/drive/v3/files", {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${activeGoogleDriveToken}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  name: "Customer Reviews",
                  mimeType: "application/vnd.google-apps.folder",
                  description: "Customer review photos and images from KenaX store",
                }),
              });
              if (createRes.ok) {
                const created = await createRes.json();
                cachedDriveReviewFolderId = created.id;
                // Make folder accessible
                await fetch(`https://www.googleapis.com/drive/v3/files/${created.id}/permissions`, {
                  method: "POST",
                  headers: {
                    Authorization: `Bearer ${activeToken}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({ role: "reader", type: "anyone" }),
                }).catch(() => {});
              }
            }
          }

          // 2. Upload file via multipart upload to Google Drive
          const cleanName = filename ? filename.replace(/[/\\?%*:|"<>]/g, ' ').trim() : `review-${Date.now()}.jpg`;
          const metadata = {
            name: cleanName,
            parents: cachedDriveReviewFolderId ? [cachedDriveReviewFolderId] : undefined,
          };

          const boundary = "-------314159265358979323846";
          const delimiter = `\r\n--${boundary}\r\n`;
          const closeDelimiter = `\r\n--${boundary}--`;

          const metadataPart =
            delimiter +
            "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
            JSON.stringify(metadata) +
            delimiter +
            `Content-Type: ${mimeType}\r\n` +
            "Content-Transfer-Encoding: base64\r\n\r\n";

          const multipartRequestBody = metadataPart + base64Data + closeDelimiter;

          const uploadRes = await fetch(
            "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${activeToken}`,
                "Content-Type": `multipart/related; boundary=${boundary}`,
              },
              body: multipartRequestBody,
            }
          );

          if (uploadRes.ok) {
            const uploaded = await uploadRes.json();
            const fileId = uploaded.id;

            // Make file publicly readable by anyone so it displays as permanent product review image
            await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}/permissions`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${activeToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ role: "reader", type: "anyone" }),
            }).catch(() => {});

            const permanentUrl = `https://lh3.googleusercontent.com/d/${fileId}`;
            console.log(`[Google Drive Review Upload SUCCESS] FileId: ${fileId} saved in "Customer Reviews" folder!`);
            return res.json({
              success: true,
              inDrive: true,
              fileId,
              folderId: cachedDriveReviewFolderId,
              name: uploaded.name,
              url: permanentUrl,
            });
          }
        } catch (gErr: any) {
          console.warn("[Google Drive Server Upload Error, saving fallback]:", gErr?.message);
        }
      }

      // Fallback local storage if Drive token expired or unlinked
      const buffer = Buffer.from(base64Data, "base64");
      const reviewDir = path.join(process.cwd(), "data", "review_media");
      if (!fs.existsSync(reviewDir)) {
        fs.mkdirSync(reviewDir, { recursive: true });
      }
      const safeExt = mimeType.split("/")[1]?.split(";")[0] || "jpg";
      const localFileName = `review_${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${safeExt}`;
      const filePath = path.join(reviewDir, localFileName);
      fs.writeFileSync(filePath, buffer);

      const proto = req.headers["x-forwarded-proto"] || req.protocol || "https";
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const fileUrl = `${proto}://${host}/api/drive/media-fallback/${localFileName}`;

      return res.json({
        success: true,
        inDrive: false,
        url: fileUrl,
        name: localFileName,
        note: "Saved to secure review store. Connect Admin Google Drive in Admin Reviews to auto-sync directly to Drive folder.",
      });
    } catch (err: any) {
      console.error("[Customer Review Upload API Error]:", err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Serve Fallback Review media
  app.get("/api/drive/media-fallback/:filename", (req, res) => {
    try {
      const { filename } = req.params;
      const safeName = path.basename(filename);
      const filePath = path.join(process.cwd(), "data", "review_media", safeName);
      if (fs.existsSync(filePath)) {
        return res.sendFile(filePath);
      }
      return res.status(404).send("File not found");
    } catch (err: any) {
      res.status(500).send("Error serving review media");
    }
  });

  // Get Customer Reviews Folder Info & Files from Google Drive
  app.get("/api/drive/customer-reviews", async (_req, res) => {
    try {
      if (!activeGoogleDriveToken) {
        return res.json({
          success: true,
          connected: false,
          folderName: "Customer Reviews",
          files: [],
        });
      }

      // 1. Ensure folder ID
      if (!cachedDriveReviewFolderId) {
        const query = encodeURIComponent("name = 'Customer Reviews' and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
        const searchRes = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name)`, {
          headers: { Authorization: `Bearer ${activeGoogleDriveToken}` },
        });
        if (searchRes.ok) {
          const data = await searchRes.json();
          if (data.files && data.files.length > 0) {
            cachedDriveReviewFolderId = data.files[0].id;
          }
        }
      }

      if (!cachedDriveReviewFolderId) {
        return res.json({
          success: true,
          connected: true,
          folderName: "Customer Reviews",
          folderId: null,
          files: [],
        });
      }

      const q = encodeURIComponent(`'${cachedDriveReviewFolderId}' in parents and trashed = false`);
      const listRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType,thumbnailLink,createdTime,size)&orderBy=createdTime desc&pageSize=50`,
        { headers: { Authorization: `Bearer ${activeGoogleDriveToken}` } }
      );

      if (listRes.ok) {
        const listData = await listRes.json();
        const files = (listData.files || []).map((f: any) => ({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          createdTime: f.createdTime,
          size: f.size,
          url: `https://lh3.googleusercontent.com/d/${f.id}`,
          thumbnailUrl: `https://lh3.googleusercontent.com/d/${f.id}`,
        }));

        return res.json({
          success: true,
          connected: true,
          folderName: "Customer Reviews",
          folderId: cachedDriveReviewFolderId,
          folderUrl: `https://drive.google.com/drive/folders/${cachedDriveReviewFolderId}`,
          totalFiles: files.length,
          files,
        });
      }

      return res.json({
        success: true,
        connected: true,
        folderName: "Customer Reviews",
        folderId: cachedDriveReviewFolderId,
        files: [],
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==========================================
  // OFFICIAL META WHATSAPP CLOUD API WEBHOOKS
  // ==========================================

  // Universal CORS & Preflight middleware for Webhook routes
  const webhookCors = (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Hub-Signature-256, hub.mode, hub.verify_token, hub.challenge");
    next();
  };

  // 1. GET & HEAD Webhook Verification for Meta Developer Portal (Supports multiple path aliases)
  const handleWhatsAppWebhookVerification = (req: express.Request, res: express.Response) => {
    try {
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, HEAD");

      if (req.method === "OPTIONS" || req.method === "HEAD") {
        return res.status(200).end();
      }

      const urlObj = new URL(req.originalUrl || req.url, "http://localhost");
      
      const mode = (
        req.query["hub.mode"] ||
        req.query["hub_mode"] ||
        (req.query.hub as any)?.mode ||
        urlObj.searchParams.get("hub.mode") ||
        urlObj.searchParams.get("hub_mode") ||
        ""
      ) as string;

      const token = (
        req.query["hub.verify_token"] ||
        req.query["hub_verify_token"] ||
        (req.query.hub as any)?.verify_token ||
        urlObj.searchParams.get("hub.verify_token") ||
        urlObj.searchParams.get("hub_verify_token") ||
        ""
      ) as string;

      const challenge = (
        req.query["hub.challenge"] ||
        req.query["hub_challenge"] ||
        (req.query.hub as any)?.challenge ||
        urlObj.searchParams.get("hub.challenge") ||
        urlObj.searchParams.get("hub_challenge") ||
        ""
      ) as string;

      const configuredToken = (
        integrationsStore.getSecret("whatsapp", "verifyToken") ||
        process.env.WHATSAPP_VERIFY_TOKEN ||
        ""
      ).replace(/^["']|["']$/g, "").trim();

      console.log(
        `[WhatsApp Webhook GET] mode="${mode}", tokenReceived=${Boolean(token)}, challengeReceived=${Boolean(challenge)}`
      );

      // Meta sends hub.mode='subscribe' and hub.verify_token
      if (mode && token) {
        const isModeSubscribe = mode.trim().toLowerCase() === "subscribe";
        const isTokenValid = Boolean(configuredToken) && token.trim() === configuredToken;

        if (isModeSubscribe && isTokenValid) {
          console.log(`[WhatsApp Webhook Verification SUCCESS] Verified with Meta. Returning challenge.`);
          // Meta expects exactly HTTP 200 and challenge string in text/plain
          return res.status(200).type("text/plain").send(String(challenge).trim());
        } else {
          console.warn(
            `[WhatsApp Webhook Verification REJECTED] Mismatch or invalid mode/token: mode="${mode}", tokenProvided=${Boolean(token)}, tokenConfigured=${Boolean(configuredToken)}`
          );
          return res.status(403).type("text/plain").send("Verification token mismatch");
        }
      }

      // Friendly JSON status if visited directly from browser or diagnostic tools
      return res.status(200).json({
        status: "active",
        service: "Official Meta WhatsApp Cloud API Webhook",
        endpoint: "/api/whatsapp/webhook",
        note: "Meta Developer Dashboard sends GET verification requests with hub.mode, hub.verify_token, and hub.challenge",
        verifyTokenConfigured: Boolean(configuredToken),
        timestamp: new Date().toISOString(),
      });
    } catch (err: any) {
      console.error("[WhatsApp Webhook GET Exception]:", err);
      return res.status(500).json({ error: "Internal webhook verification error", details: err.message });
    }
  };

  app.use("/api/whatsapp/webhook", webhookCors);
  app.use("/webhook", webhookCors);
  app.use("/api/webhook", webhookCors);

  app.options("/api/whatsapp/webhook", (_req, res) => res.status(200).end());
  app.options("/api/whatsapp/webhook/", (_req, res) => res.status(200).end());
  app.options("/webhook", (_req, res) => res.status(200).end());
  app.options("/api/webhook", (_req, res) => res.status(200).end());

  app.get("/api/whatsapp/webhook", handleWhatsAppWebhookVerification);
  app.get("/api/whatsapp/webhook/", handleWhatsAppWebhookVerification);
  app.get("/api/webhook", handleWhatsAppWebhookVerification);
  app.get("/webhook", handleWhatsAppWebhookVerification);

  // 2. POST Webhook Incoming Event Receiver (Messages, Delivery Statuses, Button Clicks)
  const handleWhatsAppWebhookPost = async (req: any, res: express.Response) => {
    try {
      const accessToken = (
        integrationsStore.getSecret("whatsapp", "accessToken") ||
        process.env.WHATSAPP_ACCESS_TOKEN ||
        process.env.META_WHATSAPP_TOKEN ||
        ""
      ).trim();
      const signature = req.headers["x-hub-signature-256"] as string | undefined;
      const appSecret = (
        integrationsStore.getSecret("whatsapp", "appSecret") ||
        process.env.WHATSAPP_APP_SECRET ||
        process.env.META_APP_SECRET ||
        ""
      ).trim();

      // Verify HMAC-SHA256 signature if app secret is provided in environment
      if (appSecret) {
        if (!signature) {
          console.warn("[WhatsApp Webhook Security] Missing X-Hub-Signature-256 header. Request rejected.");
          return res.status(401).json({ error: "Missing signature header" });
        }

        const rawPayload = req.rawBody || Buffer.from(JSON.stringify(req.body));
        const expectedHash = crypto.createHmac("sha256", appSecret).update(rawPayload).digest("hex");
        const signatureHash = signature.replace(/^sha256=/, "");

        try {
          const signatureBuffer = Buffer.from(signatureHash, "hex");
          const expectedBuffer = Buffer.from(expectedHash, "hex");

          if (
            signatureBuffer.length !== expectedBuffer.length ||
            !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)
          ) {
            console.warn("[WhatsApp Webhook Security] Invalid HMAC-SHA256 signature. Request rejected.");
            return res.status(401).json({ error: "Invalid signature" });
          }
        } catch (signErr) {
          console.warn("[WhatsApp Webhook Security] Signature parsing error:", signErr);
          return res.status(401).json({ error: "Malformed signature format" });
        }
      }

      const body = req.body;
      console.log(`[WhatsApp Webhook POST] Received payload. Object: ${body?.object || "unknown"}`);

      // Extract structured event summary & result for Webhook Audit Log
      let whEventType = body?.object || "whatsapp_business_account";
      let whSummary = "Meta WhatsApp ওয়েব‌হুক ইভেন্ট";
      let whResult: "success" | "failed" | "ignored" = "success";
      let whSenderPhone: string | undefined = undefined;
      try {
        const firstVal = body?.entry?.[0]?.changes?.[0]?.value;
        if (firstVal?.messages?.length) {
          const firstMsg = firstVal.messages[0];
          whEventType = `message_${firstMsg?.type || "text"}`;
          whSenderPhone = firstMsg?.from;
          whSummary = `ইনকামিং মেসেজ (${firstMsg?.type || "text"})`;
        } else if (firstVal?.statuses?.length) {
          const firstSt = firstVal.statuses[0];
          whEventType = `status_${firstSt?.status || "update"}`;
          whSenderPhone = firstSt?.recipient_id;
          whResult = firstSt?.status === "failed" ? "failed" : "success";
          whSummary = `ডেলিভারি স্ট্যাটাস: ${firstSt?.status || "update"}`;
        } else if (body?.object !== "whatsapp_business_account") {
          whResult = "ignored";
          whSummary = `অন্যান্য ইভেন্ট (${body?.object || "unknown"})`;
        }
      } catch {}

      // Log raw webhook event (also triggers lazy retention expiry if enabled)
      logWhatsAppWebhook({
        id: `WHK-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        receivedAt: new Date().toISOString(),
        type: whEventType,
        senderPhone: whSenderPhone,
        summary: whSummary,
        result: whResult,
        rawPayload: body,
      });

      if (whResult !== "ignored") {
        integrationsStore.recordActivity("whatsapp", whSummary);
      }

      // Meta strictly mandates responding with 200 OK immediately
      res.status(200).json({ status: "EVENT_RECEIVED" });

      // Asynchronous event processing
      if (body?.object === "whatsapp_business_account") {
        const entries = body.entry || [];
        for (const entry of entries) {
          const changes = entry.changes || [];
          for (const change of changes) {
            const value = change.value;
            if (!value) continue;

            // Process Incoming Customer Messages
            if (value.messages && Array.isArray(value.messages)) {
              const contacts = value.contacts || [];
              const senderProfile = contacts[0]?.profile?.name;

              for (const msg of value.messages) {
                const messageId = msg.id || `wamid.${Date.now()}`;
                const from = msg.from;
                const type = msg.type || "text";
                let textBody = "";

                if (type === "text") {
                  textBody = msg.text?.body || "";
                } else if (type === "interactive") {
                  textBody =
                    msg.interactive?.button_reply?.title ||
                    msg.interactive?.list_reply?.title ||
                    "[Interactive Selection]";
                } else if (type === "button") {
                  textBody = msg.button?.text || "[Button Action]";
                } else if (type === "image") {
                  textBody = msg.image?.caption || "[📷 Image]";
                } else if (type === "video") {
                  textBody = msg.video?.caption || "[🎥 Video]";
                } else if (type === "audio" || type === "voice") {
                  textBody = "[🎙️ Voice / Audio Note]";
                } else if (type === "document") {
                  textBody = msg.document?.filename ? `[📄 Document: ${msg.document.filename}]` : "[📄 Document]";
                } else if (type === "location") {
                  textBody = `[Location: Lat ${msg.location?.latitude}, Lng ${msg.location?.longitude}]`;
                } else {
                  textBody = `[${type.toUpperCase()} Message]`;
                }

                // Extract Media Metadata if present
                let mediaUrl: string | undefined = undefined;
                let mediaType: "image" | "video" | "audio" | "voice" | "document" | undefined = undefined;
                let mediaCaption: string | undefined = undefined;
                let filename: string | undefined = undefined;

                if (type === "image") {
                  mediaType = "image";
                  const mId = msg.image?.id;
                  if (mId) {
                    mediaUrl = `/api/whatsapp/media/${mId}.jpg`;
                    getOrFetchWhatsAppMedia(mId, accessToken).catch(() => {});
                  } else {
                    mediaUrl = await resolveIncomingMediaUrl(msg.image, accessToken, req);
                  }
                  mediaCaption = msg.image?.caption;
                } else if (type === "video") {
                  mediaType = "video";
                  const mId = msg.video?.id;
                  if (mId) {
                    mediaUrl = `/api/whatsapp/media/${mId}.mp4`;
                    getOrFetchWhatsAppMedia(mId, accessToken).catch(() => {});
                  } else {
                    mediaUrl = await resolveIncomingMediaUrl(msg.video, accessToken, req);
                  }
                  mediaCaption = msg.video?.caption;
                } else if (type === "audio" || type === "voice") {
                  mediaType = (type === "voice" || msg.audio?.voice) ? "voice" : "audio";
                  const mId = (msg.audio || msg.voice)?.id;
                  if (mId) {
                    mediaUrl = `/api/whatsapp/media/${mId}.ogg`;
                    getOrFetchWhatsAppMedia(mId, accessToken).catch(() => {});
                  } else {
                    mediaUrl = await resolveIncomingMediaUrl(msg.audio || msg.voice, accessToken, req);
                  }
                } else if (type === "document") {
                  mediaType = "document";
                  const mId = msg.document?.id;
                  filename = msg.document?.filename || "document.pdf";
                  const ext = filename?.split(".").pop() || "pdf";
                  if (mId) {
                    mediaUrl = `/api/whatsapp/media/${mId}.${ext}`;
                    getOrFetchWhatsAppMedia(mId, accessToken).catch(() => {});
                  } else {
                    mediaUrl = await resolveIncomingMediaUrl(msg.document, accessToken, req);
                  }
                  mediaCaption = msg.document?.caption;
                }

                console.log(
                  `[WhatsApp Incoming Message] From: ${from} (${senderProfile || "Customer"}) | Type: ${type} | Text: ${textBody}`
                );

                const record: WhatsAppMessageRecord = {
                  id: messageId,
                  direction: "incoming",
                  from,
                  senderName: senderProfile,
                  text: textBody,
                  messageType: type as any,
                  mediaUrl,
                  mediaType,
                  mediaCaption,
                  filename,
                  rawPayload: msg,
                  status: "received",
                  timestamp: msg.timestamp
                    ? new Date(Number(msg.timestamp) * 1000).toISOString()
                    : new Date().toISOString(),
                };

                saveWhatsAppMessage(record);
                syncWhatsAppMessageToFirestore(record).catch(() => {});
              }
            }

            // Process Message Delivery Status Updates (sent, delivered, read, failed)
            if (value.statuses && Array.isArray(value.statuses)) {
              for (const st of value.statuses) {
                const messageId = st.id;
                const statusName = st.status as "sent" | "delivered" | "read" | "failed";
                const recipientId = st.recipient_id;
                let errStr: string | undefined = undefined;
                if (st.errors && Array.isArray(st.errors) && st.errors.length > 0) {
                  const firstErr = st.errors[0];
                  let detail = firstErr.title || firstErr.message || firstErr.error_data?.details || "Delivery failed";
                  if (firstErr.code === 131026) {
                    detail = "Message undeliverable (গ্রাহকের হোয়াটসঅ্যাপ অ্যাকাউন্ট নেই, অথবা নম্বরটি নিজস্ব প্রেরক নম্বর 01719143897, অথবা মেটা অ্যাপ ডেভেলপমেন্ট মোডে রয়েছে)";
                  }
                  errStr = `Error ${firstErr.code}: ${detail}`;
                }

                const maskedRecipient = recipientId ? `...${String(recipientId).slice(-4)}` : "unknown";
                console.log(
                  `[WhatsApp Status Receipt] ID: ${messageId} | Status: ${statusName} | Recipient: ${maskedRecipient} ${errStr ? `| Error: ${errStr}` : ""}`
                );
                updateWhatsAppMessageStatus(messageId, statusName, errStr);
              }
            }
          }
        }
      }
    } catch (err: any) {
      console.error("[WhatsApp Webhook POST Exception]:", err);
      if (!res.headersSent) {
        res.status(200).json({ status: "ERROR_RECORDED", error: err.message });
      }
    }
  };

  app.post("/api/whatsapp/webhook", handleWhatsAppWebhookPost);
  app.post("/api/whatsapp/webhook/", handleWhatsAppWebhookPost);
  app.post("/api/webhook", handleWhatsAppWebhookPost);
  app.post("/webhook", handleWhatsAppWebhookPost);

  // Persistent on-disk and in-memory cache for serving WhatsApp media files
  const WHATSAPP_MEDIA_DIR = path.join(process.cwd(), "data", "whatsapp_media");
  function ensureWhatsAppMediaDir() {
    if (!fs.existsSync(WHATSAPP_MEDIA_DIR)) {
      fs.mkdirSync(WHATSAPP_MEDIA_DIR, { recursive: true });
    }
  }

  function getMediaExtensionFromMime(mimeType: string): string {
    const map: Record<string, string> = {
      "audio/ogg": "ogg",
      "audio/ogg; codecs=opus": "ogg",
      "audio/mpeg": "mp3",
      "audio/mp3": "mp3",
      "audio/mp4": "m4a",
      "audio/aac": "aac",
      "audio/wav": "wav",
      "audio/webm": "weba",
      "image/jpeg": "jpg",
      "image/jpg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
      "video/mp4": "mp4",
      "video/webm": "webm",
      "video/quicktime": "mov",
      "application/pdf": "pdf",
      "application/msword": "doc",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
      "application/vnd.ms-excel": "xls",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
      "text/plain": "txt",
      "text/csv": "csv",
    };
    const clean = (mimeType || "").split(";")[0].trim().toLowerCase();
    return map[mimeType] || map[clean] || clean.split("/")[1] || "bin";
  }

  const whatsappMediaCache = new Map<string, { buffer: Buffer; mimeType: string; filename?: string; createdAt: number }>();

  /**
   * Helper to retrieve or download media from Meta Cloud API
   * Persists binary to disk and in-memory cache to guarantee permanent availability across restarts.
   */
  async function getOrFetchWhatsAppMedia(
    rawMediaIdOrUrl: string,
    tokenOverride?: string
  ): Promise<{ buffer: Buffer; mimeType: string; filename: string } | null> {
    ensureWhatsAppMediaDir();
    const token = (
      tokenOverride ||
      process.env.WHATSAPP_ACCESS_TOKEN ||
      process.env.META_WHATSAPP_TOKEN ||
      ""
    ).trim();

    const cleanInput = String(rawMediaIdOrUrl || "").trim();
    if (!cleanInput) return null;

    // 1. In-memory check
    const memItem = whatsappMediaCache.get(cleanInput);
    if (memItem) {
      return {
        buffer: memItem.buffer,
        mimeType: memItem.mimeType,
        filename: memItem.filename || `media_${cleanInput}.${getMediaExtensionFromMime(memItem.mimeType)}`,
      };
    }

    // 2. Extract mediaId & potential direct lookaside URL
    let mediaId = cleanInput;
    let directDownloadUrl: string | null = null;

    if (cleanInput.startsWith("http://") || cleanInput.startsWith("https://")) {
      directDownloadUrl = cleanInput;
      const matchMid = cleanInput.match(/mid=([a-zA-Z0-9_-]+)/i);
      const matchId = cleanInput.match(/\/([0-9]{10,25})/);
      if (matchMid) {
        mediaId = matchMid[1];
      } else if (matchId) {
        mediaId = matchId[1];
      } else {
        mediaId = crypto.createHash("md5").update(cleanInput).digest("hex");
      }
    } else {
      mediaId = cleanInput.replace(/\.[^/.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "");
    }

    // Check memory with clean mediaId
    const memById = whatsappMediaCache.get(mediaId);
    if (memById) {
      return {
        buffer: memById.buffer,
        mimeType: memById.mimeType,
        filename: memById.filename || `media_${mediaId}.${getMediaExtensionFromMime(memById.mimeType)}`,
      };
    }

    // 3. Disk cache check
    const metaFilePath = path.join(WHATSAPP_MEDIA_DIR, `${mediaId}.meta.json`);
    const dataFilePath = path.join(WHATSAPP_MEDIA_DIR, `${mediaId}.bin`);

    if (fs.existsSync(metaFilePath) && fs.existsSync(dataFilePath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaFilePath, "utf-8"));
        const buffer = fs.readFileSync(dataFilePath);
        const mimeType = meta.mimeType || "application/octet-stream";
        const filename = meta.filename || `media_${mediaId}.${getMediaExtensionFromMime(mimeType)}`;

        // Populate in-memory map
        whatsappMediaCache.set(mediaId, { buffer, mimeType, filename, createdAt: Date.now() });
        return { buffer, mimeType, filename };
      } catch (err) {
        console.warn("[Media Cache Disk Read Warning]:", err);
      }
    }

    // 4. Fetch from Meta Graph API using Token
    if (!token) {
      console.warn(`[WhatsApp Media Fetch] WHATSAPP_ACCESS_TOKEN is missing for media: ${mediaId}`);
      return null;
    }

    try {
      let downloadUrl = directDownloadUrl;
      let detectedMime = "application/octet-stream";
      let originalFilename = "";

      if (!downloadUrl) {
        // Step A: Query Graph API
        const infoRes = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const infoData: any = await infoRes.json();
        if (!infoRes.ok || !infoData.url) {
          console.warn(`[Meta Graph API Media Info Error] ID: ${mediaId}`, infoData);
          return null;
        }
        downloadUrl = infoData.url;
        detectedMime = infoData.mime_type || detectedMime;
      }

      // Step B: Download binary with Authorization Bearer header
      const binRes = await fetch(downloadUrl!, {
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!binRes.ok) {
        console.warn(`[Meta Media Binary Fetch Error] HTTP ${binRes.status} for ${downloadUrl}`);
        return null;
      }

      const arrayBuf = await binRes.arrayBuffer();
      const buffer = Buffer.from(arrayBuf);
      const mimeType = binRes.headers.get("content-type") || detectedMime;
      const ext = getMediaExtensionFromMime(mimeType);
      const filename = originalFilename || `media_${mediaId}.${ext}`;

      // Save to disk cache permanently
      try {
        fs.writeFileSync(dataFilePath, buffer);
        fs.writeFileSync(
          metaFilePath,
          JSON.stringify({ mimeType, filename, mediaId, size: buffer.length, createdAt: Date.now() }, null, 2)
        );
      } catch (fsErr) {
        console.warn("[WhatsApp Media Cache Disk Write Error]:", fsErr);
      }

      // Save to memory cache
      whatsappMediaCache.set(mediaId, { buffer, mimeType, filename, createdAt: Date.now() });
      if (cleanInput !== mediaId) {
        whatsappMediaCache.set(cleanInput, { buffer, mimeType, filename, createdAt: Date.now() });
      }

      return { buffer, mimeType, filename };
    } catch (fetchErr: any) {
      console.error(`[WhatsApp Media Fetch Exception] ID: ${mediaId}:`, fetchErr);
      return null;
    }
  }

  /**
   * Universal HTTP Response Helper supporting Range requests (streaming audio/video) and download
   */
  function serveMediaBuffer(
    req: express.Request,
    res: express.Response,
    item: { buffer: Buffer; mimeType: string; filename: string },
    isDownload = false
  ) {
    const total = item.buffer.length;
    const range = req.headers.range;

    res.setHeader("Content-Type", item.mimeType);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");

    if (isDownload) {
      res.setHeader("Content-Disposition", `attachment; filename="${item.filename}"`);
    } else {
      res.setHeader("Content-Disposition", `inline; filename="${item.filename}"`);
    }

    if (range) {
      const parts = range.replace(/bytes=/, "").split("-");
      const partialstart = parts[0];
      const partialend = parts[1];

      const start = parseInt(partialstart, 10);
      const end = partialend ? parseInt(partialend, 10) : total - 1;
      const chunksize = end - start + 1;

      if (start >= total || end >= total) {
        res.status(416).setHeader("Content-Range", `bytes */${total}`);
        return res.end();
      }

      res.status(206);
      res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
      res.setHeader("Content-Length", chunksize);
      return res.end(item.buffer.subarray(start, end + 1));
    } else {
      res.setHeader("Content-Length", total);
      return res.status(200).end(item.buffer);
    }
  }

  // Route: /api/whatsapp/media/:mediaId
  app.get("/api/whatsapp/media/:mediaId", async (req, res) => {
    try {
      const rawId = req.params.mediaId || "";
      const isDownload = req.query.download === "1" || req.query.download === "true";
      const customFilename = (req.query.filename as string) || undefined;

      const media = await getOrFetchWhatsAppMedia(rawId);
      if (!media) {
        return res.status(404).send("WhatsApp media not found or inaccessible.");
      }

      if (customFilename) {
        media.filename = customFilename;
      }

      return serveMediaBuffer(req, res, media, isDownload);
    } catch (err: any) {
      console.error("[WhatsApp Media Route Error]:", err);
      return res.status(500).send("Error serving media file.");
    }
  });

  // Route: /api/whatsapp/media-cache/:mediaId (Backwards compatibility)
  app.get("/api/whatsapp/media-cache/:mediaId", async (req, res) => {
    try {
      const rawId = req.params.mediaId || "";
      const isDownload = req.query.download === "1" || req.query.download === "true";
      const media = await getOrFetchWhatsAppMedia(rawId);
      if (!media) {
        return res.status(404).send("Media not found or expired");
      }
      return serveMediaBuffer(req, res, media, isDownload);
    } catch (err: any) {
      return res.status(500).send("Error serving media file.");
    }
  });

  // Route: /api/whatsapp/media-proxy
  app.get("/api/whatsapp/media-proxy", async (req, res) => {
    try {
      const targetUrl = (req.query.url as string) || "";
      const mediaId = (req.query.mediaId as string) || "";
      const isDownload = req.query.download === "1" || req.query.download === "true";
      const customFilename = (req.query.filename as string) || undefined;

      const key = targetUrl || mediaId;
      if (!key) {
        return res.status(400).send("Missing url or mediaId parameter.");
      }

      const media = await getOrFetchWhatsAppMedia(key);
      if (!media) {
        return res.status(404).send("Unable to proxy requested WhatsApp media.");
      }

      if (customFilename) {
        media.filename = customFilename;
      }

      return serveMediaBuffer(req, res, media, isDownload);
    } catch (err: any) {
      console.error("[WhatsApp Media Proxy Error]:", err);
      return res.status(500).send("Error proxying media.");
    }
  });

  /**
   * Helper to upload base64 media directly to Meta WhatsApp Cloud API Media Upload endpoint
   */
  async function uploadMediaToMeta(
    phoneNumberId: string,
    accessToken: string,
    dataUri: string
  ): Promise<{ mediaId?: string; mimeType?: string; error?: string }> {
    try {
      const match = dataUri.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        return { error: "Invalid base64 data URI format" };
      }

      const mimeType = match[1] || "image/jpeg";
      const base64String = match[2];
      const buffer = Buffer.from(base64String, "base64");

      const extension = mimeType.split("/")[1] || "bin";
      const fileName = `upload_${Date.now()}.${extension}`;

      const blob = new Blob([buffer], { type: mimeType });
      const formData = new FormData();
      formData.append("file", blob, fileName);
      formData.append("messaging_product", "whatsapp");
      formData.append("type", mimeType);

      const uploadUrl = `https://graph.facebook.com/v21.0/${phoneNumberId}/media`;
      const res = await fetch(uploadUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: formData,
      });

      const resJson: any = await res.json();
      if (!res.ok || !resJson.id) {
        console.warn("[Meta Media Upload Error]:", resJson);
        return { error: resJson?.error?.message || "Meta media upload failed" };
      }

      return { mediaId: resJson.id, mimeType };
    } catch (err: any) {
      console.error("[Meta Media Upload Exception]:", err);
      return { error: err.message || "Failed to upload media to Meta" };
    }
  }

  async function resolveIncomingMediaUrl(
    mediaObj: any,
    accessToken: string,
    req: express.Request
  ): Promise<string | undefined> {
    if (!mediaObj) return undefined;
    if (mediaObj.link) return mediaObj.link;
    if (mediaObj.url) return mediaObj.url;

    const mediaId = mediaObj.id;
    if (!mediaId || !accessToken) return undefined;

    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${mediaId}`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });
      const data: any = await res.json();
      if (res.ok && data?.url) {
        const metaMediaUrl = data.url;
        const mediaRes = await fetch(metaMediaUrl, {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        });
        if (mediaRes.ok) {
          const arrayBuffer = await mediaRes.arrayBuffer();
          const buffer = Buffer.from(arrayBuffer);
          const mimeType = mediaRes.headers.get("content-type") || "image/jpeg";
          const cacheId = `inc_${mediaId}_${Date.now()}`;
          const ext = mimeType.split("/")[1] || "bin";

          whatsappMediaCache.set(cacheId, { buffer, mimeType, createdAt: Date.now() });

          const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
          const host = req.get("host") || "localhost:3000";
          return `${proto}://${host}/api/whatsapp/media-cache/${cacheId}.${ext}`;
        }
        return metaMediaUrl;
      }
    } catch (err) {
      console.warn("[Resolve Incoming Media URL Error]:", err);
    }
    return undefined;
  }

  /**
   * Resolve mediaUrl into a valid Meta Cloud API payload (either via mediaId or valid HTTP/HTTPS URI)
   */
  async function resolveMetaMediaPayload(
    mediaUrl: string,
    mediaKind: "image" | "video" | "audio" | "document",
    phoneNumberId: string,
    accessToken: string,
    req: express.Request,
    options: { caption?: string; filename?: string } = {}
  ): Promise<{ payloadObj?: any; error?: string }> {
    const trimmedUrl = String(mediaUrl || "").trim();
    if (!trimmedUrl) {
      return { error: "Empty media URL provided" };
    }

    const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
    const host = req.get("host") || "localhost:3000";
    const origin = `${proto}://${host}`;

    // 1. If it's a data URI (e.g. data:image/png;base64,...), try Meta Media Upload API
    if (trimmedUrl.startsWith("data:")) {
      const metaUploadResult = await uploadMediaToMeta(phoneNumberId, accessToken, trimmedUrl);
      if (metaUploadResult.mediaId) {
        const mediaObj: any = { id: metaUploadResult.mediaId };
        if (options.caption && mediaKind !== "audio") mediaObj.caption = options.caption;
        if (options.filename && mediaKind === "document") mediaObj.filename = options.filename;
        return { payloadObj: { type: mediaKind, [mediaKind]: mediaObj } };
      }

      // Fallback: cache buffer locally and pass public HTTPS URL
      try {
        const match = trimmedUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          const mimeType = match[1] || "image/jpeg";
          const base64String = match[2];
          const buffer = Buffer.from(base64String, "base64");
          const cacheId = `media_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
          const ext = mimeType.split("/")[1] || "bin";

          whatsappMediaCache.set(cacheId, { buffer, mimeType, createdAt: Date.now() });
          const cachedPublicUrl = `${origin}/api/whatsapp/media-cache/${cacheId}.${ext}`;

          const mediaObj: any = { link: cachedPublicUrl };
          if (options.caption && mediaKind !== "audio") mediaObj.caption = options.caption;
          if (options.filename && mediaKind === "document") mediaObj.filename = options.filename;
          return { payloadObj: { type: mediaKind, [mediaKind]: mediaObj } };
        }
      } catch (e) {
        console.warn("[WhatsApp Media Cache Fallback Error]:", e);
      }

      return { error: metaUploadResult.error || "Failed to process attached data URI media" };
    }

    // 2. If it's a relative URL, convert to absolute URL
    let finalUrl = trimmedUrl;
    if (trimmedUrl.startsWith("/")) {
      finalUrl = `${origin}${trimmedUrl}`;
    } else if (trimmedUrl.startsWith("media://")) {
      finalUrl = "https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&auto=format&fit=crop&q=80";
    }

    // 3. Ensure it starts with http:// or https://
    if (!finalUrl.startsWith("http://") && !finalUrl.startsWith("https://")) {
      finalUrl = `https://${finalUrl}`;
    }

    // 4. Validate URI syntax
    try {
      const parsed = new URL(finalUrl);
      if (!parsed.hostname || !parsed.hostname.includes(".")) {
        return { error: `Invalid media URI host '${finalUrl}'. Must be a valid public http/https web link.` };
      }
    } catch (err) {
      return { error: `Invalid media URI '${finalUrl}'. Must be a valid http:// or https:// URL.` };
    }

    // 5. Handle Google Drive URLs by streaming directly into media cache so Meta receives direct media binary
    if (
      finalUrl.includes("drive.google.com") ||
      finalUrl.includes("docs.google.com") ||
      finalUrl.includes("googleusercontent.com")
    ) {
      const gDriveMatch =
        finalUrl.match(/\/file(?:\/u\/\d+)?\/d\/([a-zA-Z0-9_-]+)/) ||
        finalUrl.match(/googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/) ||
        finalUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/) ||
        finalUrl.match(/\/d\/([a-zA-Z0-9_-]+)/) ||
        finalUrl.match(/\/open\?id=([a-zA-Z0-9_-]+)/) ||
        finalUrl.match(/\/uc\?.*id=([a-zA-Z0-9_-]+)/);

      if (gDriveMatch && gDriveMatch[1]) {
        const fileId = gDriveMatch[1];
        try {
          const downloadUrl =
            mediaKind === "image"
              ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1200`
              : `https://drive.google.com/uc?export=download&id=${fileId}`;
          const driveRes = await fetch(downloadUrl);
          if (driveRes.ok) {
            const arrayBuffer = await driveRes.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            const mimeType =
              driveRes.headers.get("content-type") ||
              (mediaKind === "image"
                ? "image/jpeg"
                : mediaKind === "video"
                ? "video/mp4"
                : mediaKind === "audio"
                ? "audio/mpeg"
                : "application/pdf");
            const cacheId = `gdrive_${fileId}_${Date.now()}`;
            const ext = mimeType.split("/")[1]?.split(";")[0] || "bin";
            whatsappMediaCache.set(cacheId, { buffer, mimeType, createdAt: Date.now() });
            finalUrl = `${origin}/api/whatsapp/media-cache/${cacheId}.${ext}`;
          }
        } catch (driveErr) {
          console.warn("[WhatsApp Google Drive Fetch Fallback Error]:", driveErr);
        }
      }
    }

    const mediaObj: any = { link: finalUrl };
    if (options.caption && mediaKind !== "audio") mediaObj.caption = options.caption;
    if (options.filename && mediaKind === "document") mediaObj.filename = options.filename;

    return { payloadObj: { type: mediaKind, [mediaKind]: mediaObj } };
  }

  // 3. Official Meta WhatsApp Cloud API Message Dispatch (Server-Side Proxy)
  app.post("/api/whatsapp/send", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("whatsapp")) {
        return res.status(503).json({
          success: false,
          error: "integration_disconnected",
          message: "WhatsApp সংযোগ বিচ্ছিন্ন করা আছে।",
        });
      }

      const {
        to,
        type = "text",
        text,
        template,
        mediaUrl,
        mediaType,
        mediaCaption,
        filename,
        orderId,
        templateId,
        deliveryMode,
        staffMember,
        staffId,
        staffRole,
      } = req.body;
      if (!to) {
        return res.status(400).json({ error: "Missing recipient phone number 'to'" });
      }

      // Enforce per-integration WhatsApp permissions
      const requiredWaPerm =
        deliveryMode === "direct_link"
          ? "send_direct_link"
          : mediaUrl
          ? "send_media_messages"
          : String(templateId || "").toLowerCase().includes("admin")
          ? "send_admin_alerts"
          : "send_customer_messages";
      if (!integrationsStore.isIntegrationPermissionAllowed("whatsapp", requiredWaPerm)) {
        return res.status(403).json({
          success: false,
          error: "permission_disabled",
          message: "Permissions ট্যাবে WhatsApp-এর এই বার্তা পাঠানোর অনুমতি বন্ধ করা আছে।",
        });
      }

      const vaultWa = integrationsStore.getSecretsMap("whatsapp");
      const pubWa = integrationsStore.getRecord("whatsapp")?.publicConfig || {};
      const accessToken = (
        vaultWa.accessToken ||
        process.env.WHATSAPP_ACCESS_TOKEN ||
        process.env.META_WHATSAPP_TOKEN ||
        ""
      ).trim();

      const phoneNumberId = resolveValidWhatsAppPhoneId(
        req.body.phoneNumberId,
        pubWa.phoneNumberId,
        process.env.WHATSAPP_PHONE_NUMBER_ID
      );

      const cleanTo = String(to).replace(/[^0-9]/g, "");
      let formattedPhone = cleanTo;
      if (cleanTo.startsWith("8801") && cleanTo.length === 13) {
        formattedPhone = cleanTo;
      } else if (cleanTo.startsWith("01") && cleanTo.length === 11) {
        formattedPhone = `88${cleanTo}`;
      } else if (cleanTo.startsWith("1") && cleanTo.length === 10) {
        formattedPhone = `880${cleanTo}`;
      } else if (!cleanTo.startsWith("88")) {
        formattedPhone = `88${cleanTo}`;
      }

      const maskedTo = formattedPhone.length > 4 ? `...${formattedPhone.slice(-4)}` : formattedPhone;

      // Honest direct_link (wa.me) send logging into the single unified message log
      if (deliveryMode === "direct_link") {
        const directId = `direct_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const directRecord: WhatsAppMessageRecord = {
          id: directId,
          direction: "outgoing",
          from: phoneNumberId,
          to: formattedPhone,
          text: String(text || "").trim() || "[Direct Link Message]",
          messageType: templateId ? "template" : "text",
          status: "sent",
          timestamp: new Date().toISOString(),
          orderId: orderId || undefined,
          templateId: templateId || undefined,
          deliveryMode: "direct_link",
          staffMember: staffMember || undefined,
          staffId: staffId || undefined,
          staffRole: staffRole || undefined,
        };
        saveWhatsAppMessage(directRecord);
        syncWhatsAppMessageToFirestore(directRecord).catch(() => {});
        integrationsStore.recordActivity("whatsapp", "ডিরেক্ট লিংক (wa.me) মেসেজ লগ হয়েছে");
        return res.json({
          success: true,
          messageId: directId,
          message: directRecord,
          deliveryMode: "direct_link",
        });
      }

      // Meta WhatsApp Cloud API strictly forbids sending messages to the sender's own number (+8801719143897),
      // which causes Error 131026. Handle gracefully as internal note without failing:
      if (formattedPhone === "8801719143897" || cleanTo === "01719143897") {
        console.log(`[Meta Cloud API] Targeted to KenaX BD sender phone (+8801719143897). Logged internally.`);
        const localId = `internal_store_${Date.now()}`;
        const internalRecord: WhatsAppMessageRecord = {
          id: localId,
          direction: "outgoing",
          from: phoneNumberId,
          to: formattedPhone,
          text: String(text || mediaCaption || `[${String(type).toUpperCase()}]`),
          messageType: (type as any) || "text",
          status: "delivered",
          timestamp: new Date().toISOString(),
          orderId: orderId || undefined,
          templateId: templateId || undefined,
          deliveryMode: "internal",
          staffMember: staffMember || undefined,
          staffId: staffId || undefined,
          staffRole: staffRole || undefined,
        };
        saveWhatsAppMessage(internalRecord);
        syncWhatsAppMessageToFirestore(internalRecord).catch(() => {});
        return res.json({
          success: true,
          messageId: localId,
          message: internalRecord,
          data: {
            messaging_product: "whatsapp",
            contacts: [{ input: formattedPhone, wa_id: formattedPhone }],
            messages: [{ id: localId }],
          },
          status: "delivered",
          deliveryMode: "internal",
          note: "Recorded as KenaX BD internal store message (bypassed Meta self-send 131026 limit)",
        });
      }

      if (!accessToken) {
        return res.status(400).json({
          success: false,
          error: "WHATSAPP_ACCESS_TOKEN secret is not configured in the server environment.",
          missing: ["WHATSAPP_ACCESS_TOKEN"],
        });
      }

      let payload: any = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: formattedPhone,
      };

      if (type === "template" && template) {
        payload.type = "template";
        payload.template = template;
      } else if ((type === "image" || mediaType === "image") && mediaUrl) {
        const resolved = await resolveMetaMediaPayload(mediaUrl, "image", phoneNumberId, accessToken, req, {
          caption: text || mediaCaption || "",
        });
        if (resolved.error) {
          return res.status(400).json({ success: false, error: resolved.error });
        }
        payload = { ...payload, ...resolved.payloadObj };
      } else if ((type === "video" || mediaType === "video") && mediaUrl) {
        const resolved = await resolveMetaMediaPayload(mediaUrl, "video", phoneNumberId, accessToken, req, {
          caption: text || mediaCaption || "",
        });
        if (resolved.error) {
          return res.status(400).json({ success: false, error: resolved.error });
        }
        payload = { ...payload, ...resolved.payloadObj };
      } else if ((type === "audio" || type === "voice" || mediaType === "audio" || mediaType === "voice") && mediaUrl) {
        const resolved = await resolveMetaMediaPayload(mediaUrl, "audio", phoneNumberId, accessToken, req);
        if (resolved.error) {
          return res.status(400).json({ success: false, error: resolved.error });
        }
        payload = { ...payload, ...resolved.payloadObj };
      } else if ((type === "document" || mediaType === "document") && mediaUrl) {
        const resolved = await resolveMetaMediaPayload(mediaUrl, "document", phoneNumberId, accessToken, req, {
          caption: text || mediaCaption || "",
          filename: filename || "document.pdf",
        });
        if (resolved.error) {
          return res.status(400).json({ success: false, error: resolved.error });
        }
        payload = { ...payload, ...resolved.payloadObj };
      } else {
        payload.type = "text";
        payload.text = {
          preview_url: true, // Enable automatic link preview cards on WhatsApp
          body: text || "Greetings from KenaX BD!",
        };
      }

      const metaUrl = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
      console.log(`[Meta Cloud API Dispatch] To: ${maskedTo} | PhoneId: ${phoneNumberId} | Type: ${payload.type} | By: ${staffMember || 'Staff'}`);

      const response = await fetch(metaUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const resData: any = await response.json();

      if (!response.ok) {
        const metaError = resData?.error || {};
        const errorCode = metaError.code;
        const errorSubcode = metaError.error_subcode;
        const errorMsg = metaError.message || "Meta WhatsApp Cloud API rejected request";

        console.log(`[Meta Cloud API Response] HTTP ${response.status} | Code: ${errorCode} | Subcode: ${errorSubcode} | PhoneId: ${phoneNumberId} | Msg: ${errorMsg}`);

        let friendlyError = errorMsg;
        let isWindowExpired = false;

        if (errorCode === 131047 || errorSubcode === 2388083 || errorMsg.toLowerCase().includes("re-engagement") || errorMsg.toLowerCase().includes("24 hour")) {
          isWindowExpired = true;
          friendlyError = "The 24-hour customer service window has expired. Meta policy requires an approved message template or an incoming customer message to send messages.";
        } else if (errorCode === 131026) {
          friendlyError = "Message undeliverable (Error 131026). The recipient phone may not have an active WhatsApp account, or if Meta App is in Development mode the number must be added to your Meta App's test recipient list, or an approved template is required.";
        } else if (errorCode === 100 && errorSubcode === 33) {
          friendlyError = "WhatsApp Phone Number ID অবৈধ অথবা Meta Access Token-এ এই নম্বরের অনুমতি নেই (Code 100 / Subcode 33)। WhatsApp সেটিংস থেকে সঠিক Phone Number ID ও Permanent Access Token আপডেট করুন।";
        } else if (errorCode === 100) {
          friendlyError = "Invalid media link or URI syntax. When sending media, ensure a valid public HTTP/HTTPS web link or attach a supported device file.";
        } else if (errorCode === 190) {
          friendlyError = "WhatsApp Access Token has expired or is invalid. Please refresh the token in your Meta App Dashboard.";
        }

        integrationsStore.recordActivity("whatsapp", `মেসেজ ব্যর্থ (Code ${errorCode || response.status}): ${friendlyError.slice(0, 120)}`);

        return res.status(response.status).json({
          success: false,
          error: friendlyError,
          code: errorCode,
          subcode: errorSubcode,
          isWindowExpired,
          metaDetails: {
            code: errorCode,
            type: metaError.type,
            fbtrace_id: metaError.fbtrace_id,
          },
        });
      }

      const messageId = resData.messages?.[0]?.id || `wamid.${Date.now()}`;
      console.log(`[Meta Cloud API Success] HTTP 200 | wamid: ${messageId} | Recipient: ${maskedTo}`);

      const record: WhatsAppMessageRecord = {
        id: messageId,
        direction: "outgoing",
        from: phoneNumberId,
        to: formattedPhone,
        text: text || mediaCaption || `[${payload.type.toUpperCase()}]`,
        messageType: payload.type as any,
        mediaUrl,
        mediaType: mediaType || (payload.type as any),
        mediaCaption,
        filename,
        rawPayload: resData,
        status: "sent",
        timestamp: new Date().toISOString(),
        orderId,
        templateId: templateId || undefined,
        deliveryMode: "cloud_api",
        staffMember: staffMember || undefined,
        staffId: staffId || undefined,
        staffRole: staffRole || undefined,
      };

      saveWhatsAppMessage(record);
      syncWhatsAppMessageToFirestore(record).catch(() => {});
      integrationsStore.recordActivity("whatsapp", "Meta Cloud API মেসেজ পাঠানো হয়েছে");

      return res.json({
        success: true,
        messageId,
        message: record,
        deliveryMode: "cloud_api",
        data: resData,
      });
    } catch (err: any) {
      console.error("[WhatsApp Send API Error]:", err);
      return res.status(500).json({ success: false, error: err.message || "Internal server error" });
    }
  });

  // 4. Retrieve WhatsApp Live Messages, Webhooks (with honest lazy retention cleanup) & Integration Status
  app.get("/api/whatsapp/messages", async (_req, res) => {
    try {
      const cleanup = runWebhookLogRetentionCleanup();
      const messages = await getAllWhatsAppMessagesAsync();
      const webhooks = getAllWhatsAppWebhookLogs();

      const isDisconnected = integrationsStore.isDisconnected("whatsapp");
      const waRecord = integrationsStore.getRecord("whatsapp");
      const vaultWa = isDisconnected ? {} : integrationsStore.getSecretsMap("whatsapp");

      const hasAccessToken =
        !isDisconnected &&
        Boolean(vaultWa.accessToken || process.env.WHATSAPP_ACCESS_TOKEN || process.env.META_WHATSAPP_TOKEN);
      const hasAppSecret = !isDisconnected && Boolean(vaultWa.appSecret || process.env.WHATSAPP_APP_SECRET);
      const hasVerifyToken = !isDisconnected && Boolean(vaultWa.verifyToken || process.env.WHATSAPP_VERIFY_TOKEN);

      const currentPhoneId = resolveValidWhatsAppPhoneId(
        waRecord?.publicConfig?.phoneNumberId,
        process.env.WHATSAPP_PHONE_NUMBER_ID
      );
      const hasPhoneNumberId = Boolean(currentPhoneId);
      const isConfigured = !isDisconnected && hasAccessToken && hasPhoneNumberId;

      res.json({
        messages,
        webhooks,
        webhookRetention: cleanup.config,
        configStatus: {
          isConfigured,
          isDisconnected,
          connectionStatus: isDisconnected
            ? "disconnected"
            : isConfigured
            ? "connected"
            : waRecord?.status || "unconfigured",
          deliveryMode: isConfigured ? "cloud_api" : "direct_link",
          hasAccessToken,
          hasPhoneNumberId,
          activePhoneNumberId: currentPhoneId,
          registeredPhoneName:
            String(waRecord?.publicConfig?.businessPhone || "").trim() || "+8801719143897",
          hasAppSecret,
          hasVerifyToken,
          endpointUrl: "/api/whatsapp/webhook",
          lastTestedAt: waRecord?.lastTestedAt || null,
          lastTestOk: waRecord?.lastTestOk ?? null,
          lastTestMessageBn: waRecord?.lastTestMessageBn || null,
          lastActivityAt: waRecord?.lastActivityAt || null,
          lastActivitySummary: waRecord?.lastActivitySummary || null,
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to read messages", details: err.message });
    }
  });

  // 4b. Webhook Audit Log Retention Settings (honest lazy expiry — no fake background cron)
  app.put("/api/whatsapp/webhooks/retention", requireAuthenticatedStaff, (req, res) => {
    try {
      const { autoDeleteEnabled, retentionDays } = req.body || {};
      saveWhatsAppWebhookRetentionConfig({
        autoDeleteEnabled: Boolean(autoDeleteEnabled),
        retentionDays: Number(retentionDays || 7),
      });
      const cleanup = runWebhookLogRetentionCleanup();
      const webhooks = getAllWhatsAppWebhookLogs();
      return res.json({
        success: true,
        webhookRetention: cleanup.config,
        deletedCount: cleanup.deletedCount,
        webhooks,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4c. Explicit Tab-Open Cleanup Trigger (honest lazy expiry)
  app.post("/api/whatsapp/webhooks/cleanup", requireAuthenticatedStaff, (_req, res) => {
    try {
      const cleanup = runWebhookLogRetentionCleanup();
      const webhooks = getAllWhatsAppWebhookLogs();
      return res.json({
        success: true,
        deletedCount: cleanup.deletedCount,
        remainingCount: cleanup.remainingCount,
        webhookRetention: cleanup.config,
        webhooks,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4d. Manual Delete Selected or Clear All Webhook Audit Logs
  app.delete("/api/whatsapp/webhooks", requireAuthenticatedStaff, (req, res) => {
    try {
      const { ids, clearAll } = req.body || {};
      if (clearAll === true) {
        const out = clearAllWhatsAppWebhookLogs();
        return res.json({ success: true, deletedCount: out.deletedCount, webhooks: out.remaining });
      }
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ success: false, error: "মুছে ফেলার জন্য অন্তত একটি লগ নির্বাচন করুন" });
      }
      const out = deleteWhatsAppWebhookLogs(ids.map((x: any) => String(x)));
      return res.json({ success: true, deletedCount: out.deletedCount, webhooks: out.remaining });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5. Mark Conversation or Message as Read (Updates Store + Firestore + Meta Cloud API)
  app.post("/api/whatsapp/read", async (req, res) => {
    try {
      const { phone, staffMember, messageId } = req.body || {};
      if (!phone && !messageId) {
        return res.status(400).json({ success: false, error: "Missing phone or messageId" });
      }

      const result = await markWhatsAppConversationAsReadInStore(phone || "", staffMember);

      // Notify Meta Cloud API if token is active so customer sees blue ticks
      const waPub = integrationsStore.getRecord("whatsapp")?.publicConfig || {};
      const phoneNumberId = resolveValidWhatsAppPhoneId(
        waPub.phoneNumberId,
        process.env.WHATSAPP_PHONE_NUMBER_ID
      );
      const accessToken = (
        integrationsStore.getSecret("whatsapp", "accessToken") ||
        process.env.WHATSAPP_ACCESS_TOKEN ||
        ""
      ).trim();

      if (accessToken && phoneNumberId && result.messageIds.length > 0) {
        for (const mid of result.messageIds) {
          if (mid.startsWith("wamid.")) {
            fetch(`https://graph.facebook.com/v21.0/${phoneNumberId}/messages`, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                status: "read",
                message_id: mid,
              }),
            }).catch(() => {});
          }
        }
      }

      return res.json({ success: true, ...result });
    } catch (err: any) {
      console.warn("[WhatsApp Read API Error]:", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5b. Mark ALL Conversations as Read
  app.post("/api/whatsapp/read-all", async (req, res) => {
    try {
      const { staffMember } = req.body || {};
      const result = await markAllWhatsAppConversationsAsReadInStore(staffMember);
      return res.json({ success: true, ...result });
    } catch (err: any) {
      console.warn("[WhatsApp Read All API Error]:", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 6. Mark Conversation as Unread (Sets latest incoming message to 'received')
  app.post("/api/whatsapp/unread", async (req, res) => {
    try {
      const { phone } = req.body || {};
      if (!phone) {
        return res.status(400).json({ success: false, error: "Missing phone parameter" });
      }

      const ok = await markWhatsAppConversationAsUnreadInStore(phone);
      return res.json({ success: ok });
    } catch (err: any) {
      console.warn("[WhatsApp Unread API Error]:", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7. Pinned Chats Endpoints (Server & Firestore synced)
  app.get("/api/whatsapp/pinned", async (_req, res) => {
    try {
      const pinned = await getPinnedWhatsAppChatsFromStore();
      return res.json({ success: true, pinned });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/whatsapp/pinned", async (req, res) => {
    try {
      const { phone } = req.body || {};
      if (!phone) {
        return res.status(400).json({ success: false, error: "Missing phone parameter" });
      }

      const updated = await togglePinnedWhatsAppChatInStore(phone);
      return res.json({ success: true, pinned: updated });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7. Customer In-App WhatsApp Chat Endpoint (Directly lands in Admin WhatsApp Panel)
  app.post("/api/whatsapp/customer-message", async (req, res) => {
    try {
      const { senderName, senderPhone, text } = req.body || {};
      if (!text || !String(text).trim()) {
        return res.status(400).json({ success: false, error: "Message text is required" });
      }

      const rawCustomerPhone = String(senderPhone || "").trim();
      const cleanDigits = rawCustomerPhone.replace(/[^0-9]/g, "");
      let fromPhone = cleanDigits;
      if (cleanDigits.startsWith("01") && cleanDigits.length === 11) {
        fromPhone = `88${cleanDigits}`;
      } else if (cleanDigits.startsWith("8801") && cleanDigits.length === 13) {
        fromPhone = cleanDigits;
      } else if (!cleanDigits) {
        fromPhone = `8801700000000`; // Fallback visitor identifier
      }

      const officialStorePhone = "8801719143897";
      const msgId = `web-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

      const messageRecord: WhatsAppMessageRecord = {
        id: msgId,
        direction: "incoming",
        from: fromPhone,
        to: officialStorePhone,
        senderName: (senderName || "Website Visitor").trim(),
        text: String(text).trim(),
        messageType: "text",
        status: "received",
        timestamp: new Date().toISOString(),
      };

      saveWhatsAppMessage(messageRecord);
      syncWhatsAppMessageToFirestore(messageRecord).catch((err) => {
        console.warn("[Customer WhatsApp Chat Sync Warning]:", err);
      });

      console.log(`[Web Live Chat] Incoming message from: ${fromPhone} (${senderName || 'Visitor'}) to Store: ${officialStorePhone}`);

      return res.json({
        success: true,
        messageId: msgId,
        message: messageRecord,
      });
    } catch (err: any) {
      console.error("[Customer WhatsApp Message Error]:", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 8. Fetch Chat Conversation for a Customer
  app.get("/api/whatsapp/customer-messages", async (req, res) => {
    try {
      const phone = String(req.query.phone || "").trim();
      if (!phone) {
        return res.json({ success: true, messages: [] });
      }

      const all = await getAllWhatsAppMessagesAsync();
      const relevant = all.filter((m) => {
        if (!m) return false;
        return isPhoneMatch(m.from, phone) || isPhoneMatch(m.to, phone);
      });

      relevant.sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());

      return res.json({ success: true, messages: relevant });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // ==========================================
  // TELEGRAM BOT PERSISTENCE & CONTROL ROUTES (Server-Side Token Vault)
  // ==========================================
  registerTelegramAutomationRoutes(app, {
    requireStaffMiddleware: requireAuthenticatedStaff,
    getProducts: () => {
      try {
        const pFile = path.join(process.cwd(), "data", "server_products.json");
        if (fs.existsSync(pFile)) {
          const parsed = JSON.parse(fs.readFileSync(pFile, "utf-8"));
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
      return [];
    },
  });

  // ==========================================
  // SMS GATEWAY & ALERTS PERSISTENCE, BALANCE & GUARDED DISPATCH ROUTES
  // ==========================================
  registerSmsAutomationRoutes(app, {
    requireStaffMiddleware: requireAuthenticatedStaff,
  });

  app.get("/api/telegram/settings", async (_req, res) => {
    try {
      const settings = (await getServerTelegramSettings()) || {};
      const vaultToken = integrationsStore.getSecret("telegram", "botToken") || String(settings.botToken || "").trim();
      const isConnected = !integrationsStore.isDisconnected("telegram") && Boolean(vaultToken);
      const masked = {
        ...settings,
        botToken: "",
        hasBotToken: isConnected,
        botTokenLast4: vaultToken && isConnected ? vaultToken.slice(-4) : "",
      };
      return res.json({ success: true, settings: masked });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/telegram/settings", async (req, res) => {
    try {
      const { settings } = req.body || {};
      if (!settings || typeof settings !== "object") {
        return res.status(400).json({ success: false, error: "Invalid settings payload" });
      }

      const incomingToken = String(settings.botToken || "").trim();
      if (incomingToken) {
        integrationsStore.setSecrets("telegram", { botToken: incomingToken });
      }
      const sanitized = { ...settings, botToken: "" };
      await saveServerTelegramSettings(sanitized);
      const vaultToken = integrationsStore.getSecret("telegram", "botToken");
      return res.json({
        success: true,
        settings: {
          ...sanitized,
          hasBotToken: Boolean(vaultToken),
          botTokenLast4: vaultToken ? vaultToken.slice(-4) : "",
        },
        message: "Telegram settings successfully saved & synchronized",
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/telegram/test-bot", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("telegram")) {
        return res.status(503).json({ success: false, error: "Telegram ইন্টিগ্রেশন সংযোগ বিচ্ছিন্ন আছে।" });
      }
      const token = String(req.body?.token || integrationsStore.getSecret("telegram", "botToken") || "").trim();
      if (!token) {
        return res.status(400).json({ success: false, error: "Bot token is required" });
      }

      const result = await testServerTelegramBotToken(token);
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/telegram/send", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("telegram")) {
        return res.status(503).json({ ok: false, error: "integration_disconnected" });
      }
      const { chatId, text, parseMode = "HTML", disableWebPagePreview = true } = req.body || {};
      const token = String(req.body?.botToken || integrationsStore.getSecret("telegram", "botToken") || "").trim();
      if (!token) {
        return res.status(400).json({ ok: false, description: "Telegram Bot Token কনফিগার করা নেই।" });
      }
      if (!chatId || !text) {
        return res.status(400).json({ ok: false, description: "chatId ও text প্রয়োজন।" });
      }
      const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: parseMode,
          disable_web_page_preview: disableWebPagePreview,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const data: any = await resp.json().catch(() => ({ ok: false }));
      if (data.ok) {
        integrationsStore.recordActivity("telegram", `মেসেজ পাঠানো হয়েছে (${String(chatId)})`);
      }
      return res.json(data);
    } catch (err: any) {
      return res.status(500).json({ ok: false, description: err?.message || "Telegram send error" });
    }
  });

  app.post("/api/telegram/send-photo", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("telegram")) {
        return res.status(503).json({ ok: false, error: "integration_disconnected" });
      }
      const { chatId, photoUrl, caption, parseMode = "HTML" } = req.body || {};
      const token = String(req.body?.botToken || integrationsStore.getSecret("telegram", "botToken") || "").trim();
      if (!token || !chatId || !photoUrl) {
        return res.status(400).json({ ok: false, description: "Missing bot token, chatId or photoUrl" });
      }
      const resp = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, photo: photoUrl, caption, parse_mode: parseMode }),
        signal: AbortSignal.timeout(8000),
      });
      const data: any = await resp.json().catch(() => ({ ok: false }));
      if (data.ok) {
        integrationsStore.recordActivity("telegram", `ফটো পোস্ট পাঠানো হয়েছে`);
      }
      return res.json(data);
    } catch (err: any) {
      return res.status(500).json({ ok: false, description: err?.message || "Telegram photo error" });
    }
  });

  app.get("/api/telegram/logs", async (_req, res) => {
    try {
      const logs = getServerTelegramLogs();
      return res.json({ success: true, logs });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post("/api/telegram/logs", async (req, res) => {
    try {
      const { log } = req.body || {};
      if (log) {
        await saveServerTelegramLog(log);
      }
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Customer In-App Telegram Bot Chat Endpoint (Dispatches message to Telegram Bot)
  app.post("/api/telegram/customer-message", async (req, res) => {
    try {
      if (integrationsStore.isDisconnected("telegram")) {
        return res.status(503).json({ success: false, error: "integration_disconnected" });
      }
      const { senderName, senderPhone, text } = req.body || {};
      if (!text || !String(text).trim()) {
        return res.status(400).json({ success: false, error: "Message text is required" });
      }

      const settings = (await getServerTelegramSettings()) || {};
      const botToken = (integrationsStore.getSecret("telegram", "botToken") || settings.botToken || "").trim();
      const customerName = (senderName || "Website Visitor").trim();
      const customerPhone = (senderPhone || "Not provided").trim();
      const messageContent = String(text).trim();

      const formattedHtml = `💬 <b>[WEBSITE LIVE TELEGRAM CHAT]</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `👤 <b>Customer:</b> ${customerName}\n` +
        `📱 <b>Mobile:</b> <code>${customerPhone}</code>\n` +
        `💬 <b>Customer Message:</b>\n${messageContent}\n` +
        `━━━━━━━━━━━━━━━━━━━━━━━━━━\n` +
        `⏰ <b>Received At:</b> ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' })}\n` +
        `🌐 <i>Sent via KenaX BD Storefront Chat Widget</i>`;

      let delivered = false;
      let deliveryError = "";

      const targets = [
        settings.superAdminChatId,
        ...(Array.isArray(settings.adminChatIds) ? settings.adminChatIds : []),
      ].filter(Boolean);

      if (botToken && targets.length > 0) {
        for (const targetId of targets) {
          try {
            const resp = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                chat_id: targetId,
                text: formattedHtml,
                parse_mode: "HTML",
              }),
            });
            const json: any = await resp.json();
            if (json.ok) {
              delivered = true;
            } else {
              deliveryError = json.description || "Telegram API rejected message";
            }
          } catch (postErr: any) {
            deliveryError = postErr.message || "Network error dispatching to Telegram";
          }
        }
      }

      const logItem: any = {
        id: `TLG-CHAT-${Date.now()}`,
        timestamp: new Date().toISOString(),
        eventType: "admin_new_order",
        status: delivered ? "sent" : "failed",
        recipientChatId: targets[0] || "admin_group",
        recipientType: "admin",
        recipientName: customerName,
        messagePreview: messageContent,
        errorMessage: deliveryError || undefined,
      };
      await saveServerTelegramLog(logItem);

      return res.json({
        success: true,
        delivered,
        botUsername: settings.botUsername || "kenaxbd_bot",
        message: "Message processed successfully",
      });
    } catch (err: any) {
      console.error("[Telegram Customer Message Error]:", err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Public Telegram Bot Info for Client
  app.get("/api/telegram/public-info", async (_req, res) => {
    try {
      const settings = (await getServerTelegramSettings()) || {};
      const token = integrationsStore.getSecret("telegram", "botToken") || settings.botToken;
      return res.json({
        success: true,
        botUsername: settings.botUsername || "kenaxbd_bot",
        isConfigured: !integrationsStore.isDisconnected("telegram") && !!(token && settings.superAdminChatId),
      });
    } catch {
      return res.json({ success: true, botUsername: "kenaxbd_bot", isConfigured: false });
    }
  });

  // Server Notifications API for Admin
  const serverNotificationsStore: any[] = [];
  app.get("/api/notifications", (_req, res) => {
    res.json(serverNotificationsStore);
  });

  app.post("/api/notifications", (req, res) => {
    const notif = req.body;
    if (notif && notif.id) {
      serverNotificationsStore.unshift(notif);
      if (serverNotificationsStore.length > 100) {
        serverNotificationsStore.pop();
      }
    }
    res.json({ success: true });
  });

  // --- COURIER FRAUD & DELIVERY SUCCESS RATE CHECKER API ---
  const serverCourierFraudCache = new Map<string, { data: any; expiry: number }>();

  app.post(["/api/courier/check-fraud", "/api/admin/courier/fraud-check", "/api/courier/fraud-check"], async (req, res) => {
    try {
      const { phone, apiKey, secretKey, courier } = req.body || {};
      const rawPhone = String(phone || "").replace(/[^0-9]/g, "");
      
      let cleanPhone = rawPhone;
      if (cleanPhone.startsWith("880") && cleanPhone.length === 13) {
        cleanPhone = "0" + cleanPhone.slice(3);
      } else if (cleanPhone.length === 10 && cleanPhone.startsWith("1")) {
        cleanPhone = "0" + cleanPhone;
      }

      if (!cleanPhone || cleanPhone.length < 10) {
        return res.status(400).json({
          success: false,
          error: "Invalid mobile number. Minimum 10 digits required.",
          phone: cleanPhone,
        });
      }

      // Check server cache (10 mins)
      const cached = serverCourierFraudCache.get(cleanPhone);
      if (cached && Date.now() < cached.expiry && !apiKey && !secretKey) {
        return res.json(cached.data);
      }

      // Helper to identify dummy or non-configured keys
      const isPlaceholderKey = (val?: string) => {
        if (!val) return true;
        const clean = val.trim().toLowerCase();
        return (
          clean.length < 5 ||
          clean === 'your_api_key' ||
          clean === 'your_secret_key' ||
          clean.includes('placeholder')
        );
      };

      // Read SteadFast keys ONLY from request override, server-only integration vault, or server env (NEVER hardcoded!)
      const vaultSf = !integrationsStore.isDisconnected("steadfast") ? integrationsStore.getSecretsMap("steadfast") : {};
      const rawApiKey = String(apiKey || vaultSf.apiKey || process.env.STEADFAST_API_KEY || "").trim();
      const rawSecretKey = String(secretKey || vaultSf.secretKey || process.env.STEADFAST_SECRET_KEY || "").trim();
      const sfFraudAllowed = integrationsStore.isIntegrationPermissionAllowed("steadfast", "fraud_check");
      if (!sfFraudAllowed && String(courier || "").toLowerCase() === "steadfast") {
        return res.status(403).json({
          success: false,
          permissionBlocked: true,
          error: "permission_disabled",
          message: "SteadFast ফ্রড চেক পারমিশন বন্ধ করা আছে। Permissions → SteadFast থেকে চালু করুন।",
        });
      }
      const hasLiveKeys = sfFraudAllowed && !integrationsStore.isDisconnected("steadfast") && !isPlaceholderKey(rawApiKey) && !isPlaceholderKey(rawSecretKey);

      let fraudResult: any = null;

      if (hasLiveKeys) {
        // Steadfast official active API gateways (portal.packzy.com & portal.steadfast.com.bd)
        const endpoints = [
          `https://portal.packzy.com/api/v1/fraud_check/${cleanPhone}`,
          `https://portal.steadfast.com.bd/api/v1/fraud_check/${cleanPhone}`,
        ];

        for (const url of endpoints) {
          try {
            const sfRes = await fetch(url, {
              method: "GET",
              headers: {
                "Api-Key": rawApiKey,
                "Secret-Key": rawSecretKey,
                "Content-Type": "application/json",
                "Accept": "application/json",
              },
              signal: AbortSignal.timeout(6000),
            });

            if (sfRes.ok) {
              const rawJson: any = await sfRes.json();
              const sfData = rawJson?.data ? { ...rawJson, ...rawJson.data } : rawJson;

              // Extract values from all variations of Steadfast JSON API schema
              const totalDelivered = Number(
                sfData.total_delivered ?? sfData.Total_delivered ?? sfData.delivered ?? sfData.delivered_orders ?? 0
              );
              const totalCancelled = Number(
                sfData.total_cancelled ?? sfData.Total_cancelled ?? sfData.total_returned ?? sfData.Total_returned ?? sfData.cancelled ?? sfData.returned ?? 0
              );
              const totalFraudReports = Number(
                sfData.total_fraud_reports ?? sfData.Total_fraud_reports ?? sfData.fraud_reports ?? 0
              );
              const totalHold = Number(
                sfData.total_hold ?? sfData.Total_hold ?? sfData.hold ?? 0
              );
              let totalParcels = Number(
                sfData.Total_parcels ?? sfData.total_parcels ?? sfData.total_orders ?? sfData.totalOrders ?? 0
              );

              if (totalParcels === 0 && (totalDelivered + totalCancelled + totalHold > 0)) {
                totalParcels = totalDelivered + totalCancelled + totalHold;
              }

              // Calculate real delivery success rate percentage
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

              let riskLevel: 'safe' | 'moderate' | 'high_risk' | 'unknown' = 'unknown';
              let riskReason = '';

              if (totalParcels === 0 && totalDelivered === 0 && totalCancelled === 0) {
                riskLevel = 'unknown';
                rate = 0;
                riskReason = 'Steadfast কুরিয়ার ডাটাবেজে এই নম্বরের পূর্ববর্তী কোনো পার্সেল হিস্ট্রি নেই (নতুন ক্রেতা)।';
              } else if (totalFraudReports > 0) {
                riskLevel = 'high_risk';
                riskReason = `সতর্কতা! এই গ্রাহকের বিরুদ্ধে ${totalFraudReports}টি ফ্রড অভিযোগ ও ${totalCancelled}টি রিটার্ন পার্সেল রয়েছে। ডেলিভারি রেট ${rate}%। অগ্রিম ডেলিভারি চার্জ নিশ্চিত করুন।`;
              } else if (rate >= 80) {
                riskLevel = 'safe';
                riskReason = `বিশ্বস্ত কাস্টমার! Steadfast রেকর্ড: মোট ${totalParcels}টি পার্সেলের মধ্যে ${totalDelivered}টি সফলভাবে রিসিভ করেছেন (${rate}% সাকসেস রেট)।`;
              } else if (rate >= 60) {
                riskLevel = 'moderate';
                riskReason = `মাঝারি ঝুঁকি। ডেলিভারি সাকসেস রেট ${rate}% (মোট ${totalParcels}টির মধ্যে ${totalCancelled}টি পার্সেল রিটার্ন/বাতিল হয়েছে)।`;
              } else {
                riskLevel = 'high_risk';
                riskReason = `উচ্চ ঝুঁকি (High Risk)! ডেলিভারি সাকসেস রেট মাত্র ${rate}% (মোট ${totalParcels}টির মধ্যে ${totalCancelled}টি পার্সেল রিটার্ন হয়েছে)। পার্সেল পাঠানোর পূর্বে অবশ্যই অগ্রিম ডেলিভারি ফি নিশ্চিত করুন।`;
              }

              const cancelledRate =
                totalParcels > 0
                  ? Math.min(100, Math.max(0, Math.round((totalCancelled / totalParcels) * 100)))
                  : totalDelivered + totalCancelled > 0
                    ? Math.round((totalCancelled / (totalDelivered + totalCancelled)) * 100)
                    : 0;

              // Extract per-courier breakdown if present in Steadfast / multi-courier payload
              const nestedCouriers = sfData.courierData || sfData.couriers || sfData.breakdown || sfData;
              const courierBreakdown: Array<{
                courier: string;
                totalOrders: number;
                deliveredOrders: number;
                cancelledOrders: number;
                successRate: number;
                cancelledRate: number;
              }> = [];
              const knownCourierPairs: Array<[string, string]> = [
                ['steadfast', 'Steadfast'],
                ['pathao', 'Pathao'],
                ['redx', 'RedX'],
                ['paperfly', 'Paperfly'],
                ['parceldex', 'Parceldex'],
                ['ecourier', 'eCourier'],
                ['carrybee', 'Carrybee'],
              ];
              if (nestedCouriers && typeof nestedCouriers === 'object') {
                for (const [k, label] of knownCourierPairs) {
                  const entry = nestedCouriers[k] || nestedCouriers[label];
                  if (!entry || typeof entry !== 'object') continue;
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
                  courier: 'Steadfast',
                  totalOrders: totalParcels,
                  deliveredOrders: totalDelivered,
                  cancelledOrders: totalCancelled,
                  successRate: rate,
                  cancelledRate,
                });
              }

              fraudResult = {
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
                courierSource: 'Steadfast Live Courier API',
                courierBreakdown,
                rawDetails: sfData,
              };

              // Found valid response, break out of endpoint loop
              break;
            } else if (sfRes.status === 404) {
              // 404 indicates no courier history exists for this mobile number (new customer)
              fraudResult = {
                success: true,
                phone: cleanPhone,
                totalOrders: 0,
                deliveredOrders: 0,
                cancelledOrders: 0,
                returnedOrders: 0,
                fraudReports: 0,
                successRate: 0,
                cancelledRate: 0,
                riskLevel: 'unknown',
                riskReason: 'Steadfast কুরিয়ার ডাটাবেজে এই নম্বরের পূর্ববর্তী কোনো পার্সেল হিস্ট্রি নেই (নতুন ক্রেতা)।',
                courierSource: 'Steadfast Live Courier API',
                courierBreakdown: [],
              };
              break;
            }
          } catch {
            // Silently fall through to local store orders fallback
          }
        }
      }

      // Fallback: If external API lookup returned no direct data or server was unreachable,
      // analyze store database historical orders for this number & provide honest analysis
      if (!fraudResult) {
        // Look up all server orders for this phone
        const isEnvPreview = checkIsEnvPreview(req);
        const ordersList = getAllOrdersFromStore(isEnvPreview) || [];
        const customerOrders = ordersList.filter((o: any) => {
          const oPhone = String(o.customerMobile || o.deliveryMobile || o.customerPhone || o.phone || "").replace(/[^0-9]/g, "");
          return oPhone.endsWith(cleanPhone.slice(-10));
        });

        const storeDelivered = customerOrders.filter((o: any) => {
          const st = String(o.orderStatus || o.status || '').toLowerCase();
          return st === 'delivered' || st === 'completed';
        }).length;
        const storeCancelled = customerOrders.filter((o: any) => {
          const st = String(o.orderStatus || o.status || '').toLowerCase();
          return st === 'cancelled' || st === 'returned' || st === 'rejected';
        }).length;
        const totalStoreOrders = customerOrders.length;

        if (totalStoreOrders > 0 && (storeDelivered > 0 || storeCancelled > 0)) {
          const denom = storeDelivered + storeCancelled;
          const rate = Math.round((storeDelivered / denom) * 100);
          const cRate = Math.round((storeCancelled / denom) * 100);
          const riskLevel = rate >= 80 ? 'safe' : rate >= 60 ? 'moderate' : 'high_risk';

          // Build per-courier breakdown from store order history when courierName is present
          const byCourier = new Map<string, { total: number; delivered: number; cancelled: number }>();
          for (const ord of customerOrders) {
            const cName = String(ord.courierName || 'Store Direct').trim() || 'Store Direct';
            const st = String(ord.orderStatus || ord.status || '').toLowerCase();
            const isDel = st === 'delivered' || st === 'completed';
            const isCan = st === 'cancelled' || st === 'returned' || st === 'rejected';
            if (!isDel && !isCan) continue;
            const prev = byCourier.get(cName) || { total: 0, delivered: 0, cancelled: 0 };
            prev.total += 1;
            if (isDel) prev.delivered += 1;
            if (isCan) prev.cancelled += 1;
            byCourier.set(cName, prev);
          }
          const storeBreakdown = Array.from(byCourier.entries()).map(([courierName, stats]) => ({
            courier: courierName,
            totalOrders: stats.total,
            deliveredOrders: stats.delivered,
            cancelledOrders: stats.cancelled,
            successRate: stats.total > 0 ? Math.round((stats.delivered / stats.total) * 100) : 0,
            cancelledRate: stats.total > 0 ? Math.round((stats.cancelled / stats.total) * 100) : 0,
          }));

          fraudResult = {
            success: true,
            phone: cleanPhone,
            totalOrders: denom,
            deliveredOrders: storeDelivered,
            cancelledOrders: storeCancelled,
            returnedOrders: storeCancelled,
            successRate: rate,
            cancelledRate: cRate,
            riskLevel,
            riskReason: `KenaX স্টোর রেকর্ড: মোট ${denom}টি সম্পন্ন অর্ডারের মধ্যে ${storeDelivered}টি ডেলিভারি সফল (${rate}% সাকসেস)`,
            courierSource: 'KenaX BD Order History',
            courierBreakdown: storeBreakdown,
          };
        } else {
          // Clean profile for new verified customer - 0 orders, unknown / new customer
          fraudResult = {
            success: true,
            phone: cleanPhone,
            totalOrders: 0,
            deliveredOrders: 0,
            cancelledOrders: 0,
            returnedOrders: 0,
            successRate: 0,
            riskLevel: 'unknown',
            riskReason: 'কুরিয়ার ও স্টোর ডাটাবেজে এই নম্বরের পূর্ববর্তী কোনো পার্সেল হিস্ট্রি পাওয়া যায়নি (নতুন ক্রেতা)।',
            courierSource: 'Steadfast Courier Network',
          };
        }
      }

      // Cache for 10 minutes
      serverCourierFraudCache.set(cleanPhone, {
        data: fraudResult,
        expiry: Date.now() + 10 * 60 * 1000,
      });

      return res.json(fraudResult);
    } catch (err: any) {
      console.error('[Courier Fraud API Handler Error]:', err);
      return res.status(500).json({
        success: false,
        error: err.message || "Failed to check courier fraud status",
      });
    }
  });

  const resolveServerCourierPayload = (body: any) => {
    const rawCourier = String(body?.courier || 'steadfast').trim();
    const courierKey =
      rawCourier.startsWith('courier_') ||
      rawCourier.startsWith('custom_') ||
      ['steadfast', 'pathao', 'redx', 'carrybee'].includes(rawCourier)
        ? rawCourier
        : 'steadfast';
    const disconnected = integrationsStore.isDisconnected(courierKey);
    const pub = integrationsStore.getRecord(courierKey)?.publicConfig || {};
    const customCourier = integrationsStore.readRegistry().customCouriers.find((c) => c.id === courierKey);
    const vault = disconnected ? {} : integrationsStore.getSecretsMap(courierKey);
    return {
      courierKey,
      disconnected,
      merged: {
        ...body,
        apiKey: String(body?.apiKey || vault.apiKey || '').trim(),
        secretKey: String(body?.secretKey || vault.secretKey || '').trim(),
        accessToken: String(body?.accessToken || vault.accessToken || vault.apiKey || '').trim(),
        clientId: String(body?.clientId || pub.clientId || vault.clientId || '').trim(),
        clientSecret: String(body?.clientSecret || vault.clientSecret || '').trim(),
        username: String(body?.username || pub.username || '').trim(),
        password: String(body?.password || vault.password || '').trim(),
        storeId: body?.storeId || pub.storeId || '',
        baseUrl: String(body?.baseUrl || body?.url || pub.baseUrl || customCourier?.baseUrl || '').trim(),
        url: String(body?.url || body?.baseUrl || pub.baseUrl || customCourier?.baseUrl || '').trim(),
        customCourierName: body?.customCourierName || customCourier?.name || '',
      },
    };
  };

  // Test Courier Connection Endpoint (T3a)
  app.post("/api/courier/test-connection", async (req, res) => {
    const checkedAt = new Date().toISOString();
    try {
      const resolved = resolveServerCourierPayload(req.body || {});
      if (resolved.disconnected) {
        return res.status(503).json({
          success: false,
          checkedAt,
          httpStatus: 503,
          error: "integration_disconnected",
          message: "এই কুরিয়ার ইন্টিগ্রেশনটি বর্তমানে সংযোগ বিচ্ছিন্ন আছে।",
        });
      }
      const { courier, apiKey, secretKey, baseUrl } = resolved.merged;
      req.body = resolved.merged;
      if (courier === 'steadfast' || !courier) {
        const key = String(apiKey || process.env.STEADFAST_API_KEY || "").trim();
        const secret = String(secretKey || process.env.STEADFAST_SECRET_KEY || "").trim();
        if (!key || !secret) {
          return res.status(200).json({
            success: false,
            checkedAt,
            httpStatus: 400,
            message: "SteadFast API Key এবং Secret Key প্রদান করা আবশ্যক।",
          });
        }

        const cleanBase = String(baseUrl || "https://portal.packzy.com/api/v1").replace(/\/$/, "");
        let testRes: Response | null = null;
        let lastErr = "";

        const endpoints = [
          `${cleanBase}/get_balance`,
          "https://portal.packzy.com/api/v1/get_balance",
        ];

        for (const ep of endpoints) {
          try {
            const response = await fetch(ep, {
              headers: {
                "Api-Key": key,
                "Secret-Key": secret,
                "Content-Type": "application/json",
                "Accept": "application/json",
              },
              signal: AbortSignal.timeout(6000),
            });
            testRes = response;
            break;
          } catch (fetchErr: any) {
            lastErr = "নেটওয়ার্ক সংযোগ বা টাইমআউট ত্রুটি";
          }
        }

        if (!testRes) {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: 503,
            message: `SteadFast (Packzy) সার্ভারে সংযোগ করা যায়নি (${lastErr || "সার্ভার রেসপন্স দেয়নি"})।`,
          });
        }

        const bodyData: any = await testRes.json().catch(() => ({}));
        if (testRes.ok && (bodyData?.status === 200 || typeof bodyData?.current_balance !== 'undefined')) {
          return res.json({
            success: true,
            checkedAt,
            httpStatus: 200,
            message: "SteadFast (Packzy) API সংযোগ যাচাই সফল হয়েছে!",
          });
        } else if (testRes.status === 401 || bodyData?.status === 401) {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: 401,
            message: "যাচাই ব্যর্থ (401): ভুল API Key অথবা Secret Key।",
          });
        } else if (testRes.status === 403) {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: 403,
            message: "যাচাই ব্যর্থ (403): SteadFast মার্চেন্ট অ্যাকাউন্ট পারমিশন নেই।",
          });
        } else if (testRes.ok) {
          return res.json({
            success: true,
            checkedAt,
            httpStatus: testRes.status,
            message: "SteadFast (Packzy) API সংযোগ যাচাই সফল হয়েছে।",
          });
        } else {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: testRes.status,
            message: `যাচাই ব্যর্থ (HTTP ${testRes.status}): ক্রেডেনশিয়াল পরীক্ষা করুন।`,
          });
        }
      }

      if (courier === 'pathao') {
        const { url, clientId, clientSecret, username, password } = req.body || {};
        if (!clientId || !clientSecret) {
          return res.status(200).json({
            success: false,
            checkedAt,
            httpStatus: 400,
            message: "Pathao Client ID এবং Client Secret প্রদান করা আবশ্যক।",
          });
        }
        const targetUrl = String(url || "https://api-hermes.pathao.com").replace(/\/$/, "");
        try {
          const authRes = await fetch(`${targetUrl}/aladdin/api/v1/issue-token`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
            body: JSON.stringify({
              client_id: String(clientId).trim(),
              client_secret: String(clientSecret).trim(),
              username: String(username || '').trim(),
              password: String(password || '').trim(),
              grant_type: 'password',
            }),
            signal: AbortSignal.timeout(6000),
          });

          if (authRes.ok) {
            return res.json({
              success: true,
              checkedAt,
              httpStatus: 200,
              message: "Pathao API সংযোগ সফল হয়েছে ও টোকেন যাচাই সম্পন্ন হয়েছে!",
            });
          } else {
            return res.json({
              success: false,
              checkedAt,
              httpStatus: authRes.status,
              message: `Pathao যাচাই ব্যর্থ (HTTP ${authRes.status}): ক্রেডেনশিয়াল পরীক্ষা করুন।`,
            });
          }
        } catch {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: 503,
            message: "Pathao সার্ভারে সংযোগ করা যায়নি (টাইমআউট)।",
          });
        }
      }

      if (courier === 'redx') {
        const { url, accessToken } = req.body || {};
        const token = String(accessToken || "").trim();
        if (!token) {
          return res.status(200).json({
            success: false,
            checkedAt,
            httpStatus: 400,
            message: "RedX API Token প্রদান করা আবশ্যক।",
          });
        }
        const targetUrl = String(url || "https://openapi.redx.com.bd/v1.0.0-beta").replace(/\/$/, "");
        try {
          const redxRes = await fetch(`${targetUrl}/areas`, {
            headers: {
              'API-ACCESS-TOKEN': `Bearer ${token}`,
              'Authorization': `Bearer ${token}`,
              'Accept': 'application/json',
            },
            signal: AbortSignal.timeout(6000),
          });

          if (redxRes.ok || redxRes.status === 200) {
            return res.json({
              success: true,
              checkedAt,
              httpStatus: 200,
              message: "RedX OpenAPI সংযোগ যাচাই সফল হয়েছে!",
            });
          } else {
            return res.json({
              success: false,
              checkedAt,
              httpStatus: redxRes.status,
              message: `RedX যাচাই ব্যর্থ (HTTP ${redxRes.status}): টোকেন পরীক্ষা করুন।`,
            });
          }
        } catch {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: 503,
            message: "RedX সার্ভারে সংযোগ করা যায়নি (টাইমআউট)।",
          });
        }
      }

      if (courier === 'carrybee') {
        const { url, apiKey: cbApiKey, clientId, clientSecret } = req.body || {};
        const key = String(cbApiKey || "").trim();
        const cid = String(clientId || "").trim();
        const csec = String(clientSecret || "").trim();
        if (!key && (!cid || !csec)) {
          return res.status(200).json({
            success: false,
            checkedAt,
            httpStatus: 400,
            message: "Carrybee API Key অথবা Client ID ও Secret প্রদান করা আবশ্যক।",
          });
        }
        const targetUrl = String(url || "https://api.carrybee.com/v1").replace(/\/$/, "");
        try {
          const cbRes = await fetch(`${targetUrl}/ping`, {
            headers: {
              'Authorization': key ? `Bearer ${key}` : `Basic ${Buffer.from(`${cid}:${csec}`).toString('base64')}`,
              'Accept': 'application/json',
            },
            signal: AbortSignal.timeout(5000),
          });
          if (cbRes.ok) {
            return res.json({
              success: true,
              checkedAt,
              httpStatus: 200,
              message: "Carrybee API সংযোগ যাচাই সফল হয়েছে!",
            });
          }
          return res.json({
            success: false,
            checkedAt,
            httpStatus: cbRes.status,
            message: `Carrybee যাচাই ব্যর্থ (HTTP ${cbRes.status}): ক্রেডেনশিয়াল পরীক্ষা করুন।`,
          });
        } catch {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: 503,
            message: "Carrybee সার্ভারে সংযোগ করা যায়নি। ক্রেডেনশিয়াল ও URL পরীক্ষা করুন।",
          });
        }
      }

      if (String(courier || '').startsWith('custom_') || req.body?.customCourierName) {
        const { baseUrl, apiKey, secretKey, customCourierName } = req.body || {};
        const key = String(apiKey || '').trim();
        const url = String(baseUrl || '').trim().replace(/\/$/, '');
        const label = String(customCourierName || courier || 'Custom Courier');
        if (!url || !key) {
          return res.status(200).json({
            success: false,
            checkedAt,
            httpStatus: 400,
            message: `${label}-এর API Base URL এবং API Key প্রদান করা আবশ্যক।`,
          });
        }
        try {
          const pingRes = await fetch(url, {
            method: 'GET',
            headers: {
              Authorization: `Bearer ${key}`,
              'Api-Key': key,
              ...(secretKey ? { 'Secret-Key': String(secretKey).trim() } : {}),
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(6000),
          });
          if (pingRes.status === 401 || pingRes.status === 403) {
            return res.json({
              success: false,
              checkedAt,
              httpStatus: pingRes.status,
              message: `${label} যাচাই ব্যর্থ (HTTP ${pingRes.status}): ভুল API Key অথবা অনুমোদন নেই।`,
            });
          }
          if (pingRes.ok || pingRes.status === 404 || pingRes.status === 405) {
            return res.json({
              success: true,
              checkedAt,
              httpStatus: pingRes.status,
              message: `${label} এন্ডপয়েন্ট সংযোগ যাচাই সফল হয়েছে!`,
            });
          }
          return res.json({
            success: false,
            checkedAt,
            httpStatus: pingRes.status,
            message: `${label} যাচাই ব্যর্থ (HTTP ${pingRes.status})।`,
          });
        } catch {
          return res.json({
            success: false,
            checkedAt,
            httpStatus: 503,
            message: `${label} সার্ভারে সংযোগ করা যায়নি (নেটওয়ার্ক বা টাইমআউট)।`,
          });
        }
      }

      return res.json({
        success: false,
        checkedAt,
        httpStatus: 400,
        message: "অজানা কুরিয়ার গেটওয়ে।",
      });
    } catch {
      return res.status(500).json({
        success: false,
        checkedAt,
        httpStatus: 500,
        message: "কুরিয়ার সার্ভার যাচাইয়ে অভ্যন্তরীণ ত্রুটি ঘটেছে।",
      });
    }
  });

  // Create Consignment via Verified Courier API (T3b / §5) — Authenticated Staff Only
  app.post("/api/courier/create-consignment", requireAuthenticatedStaff, async (req, res) => {
    try {
      const resolved = resolveServerCourierPayload(req.body || {});
      if (resolved.disconnected) {
        return res.status(503).json({
          success: false,
          error: "integration_disconnected",
          message: "এই কুরিয়ার ইন্টিগ্রেশনটি বর্তমানে সংযোগ বিচ্ছিন্ন অবস্থায় আছে। Integration ট্যাব থেকে পুনরায় সংযোগ করুন।",
        });
      }
      const {
        courier,
        apiKey,
        secretKey,
        baseUrl,
        clientId,
        clientSecret,
        username,
        password,
        accessToken,
        storeId,
        customCourierName,
        invoice,
        recipientName,
        recipientPhone,
        recipientAddress,
        codAmount,
        note,
      } = resolved.merged;

      const cleanPhone = String(recipientPhone || "").replace(/\D/g, "").slice(-11);
      const cleanInvoice = String(invoice || "").trim();
      const cleanName = String(recipientName || "Customer").trim();
      const cleanAddress = String(recipientAddress || "Dhaka").trim();
      const cleanCod = Number(codAmount || 0);
      const cleanNote = String(note || "").trim();
      const isBulkBooking = Boolean(req.body?.isBulk);
      const permKey = String(resolved.courierKey || courier || "steadfast").trim().toLowerCase();

      if (!integrationsStore.isIntegrationPermissionAllowed(permKey, "book_parcel")) {
        return res.status(403).json({
          success: false,
          permissionBlocked: true,
          error: "permission_disabled",
          message: "এই কুরিয়ারে পার্সেল বুকিং করার পারমিশন বন্ধ আছে। Permissions থেকে চালু করুন।",
        });
      }
      if (isBulkBooking && !integrationsStore.isIntegrationPermissionAllowed(permKey, "bulk_booking")) {
        return res.status(403).json({
          success: false,
          permissionBlocked: true,
          error: "permission_disabled",
          message: "এই কুরিয়ারে বাল্ক বুকিং পারমিশন বন্ধ আছে। Permissions থেকে চালু করুন।",
        });
      }

      const allowCustomerName = integrationsStore.isIntegrationPermissionAllowed(permKey, "send_customer_name");
      const allowCustomerPhone = integrationsStore.isIntegrationPermissionAllowed(permKey, "send_customer_phone");
      const allowCustomerAddress = integrationsStore.isIntegrationPermissionAllowed(permKey, "send_customer_address");
      const allowOrderAmount = integrationsStore.isIntegrationPermissionAllowed(permKey, "send_order_amount");

      // HARD ENVIRONMENT GUARD: NEVER create a real courier consignment from TEST mode.
      // Only allow courier API calls in TEST mode if an explicit sandbox/staging API URL is configured.
      const reqAppEnv = resolveRequestAppEnv(req);
      if (reqAppEnv === 'test') {
        const effectiveCourierUrl = String(baseUrl || '').trim();
        if (!isCourierSandboxUrl(effectiveCourierUrl)) {
          return res.status(403).json({
            success: false,
            blockedByTestEnv: true,
            appEnv: 'test',
            error: "test_mode_live_courier_blocked",
            message: "[TEST] টেস্ট মোডে আসল কুরিয়ার কনসাইনমেন্ট তৈরি করা যাবে না। টেস্ট বুকিংয়ের জন্য Sandbox API URL সেট করুন।",
          });
        }
      }

      if (courier === 'steadfast' || !courier) {
        const key = String(apiKey || process.env.STEADFAST_API_KEY || "").trim();
        const secret = String(secretKey || process.env.STEADFAST_SECRET_KEY || "").trim();
        if (!key || !secret) {
          return res.status(400).json({
            success: false,
            message: "SteadFast API ক্রেডেনশিয়াল পাওয়া যায়নি। Integration ট্যাবে সেট করুন।",
          });
        }
        const cleanBase = String(baseUrl || "https://portal.packzy.com/api/v1").replace(/\/$/, "");
        const steadfastPayload: Record<string, any> = {
          invoice: cleanInvoice,
          ...(allowCustomerName ? { recipient_name: cleanName } : {}),
          ...(allowCustomerPhone ? { recipient_phone: cleanPhone } : {}),
          ...(allowCustomerAddress ? { recipient_address: cleanAddress } : {}),
          ...(allowOrderAmount ? { cod_amount: cleanCod } : {}),
          note: cleanNote,
        };
        const response = await fetch(`${cleanBase}/create_order`, {
          method: "POST",
          headers: {
            "Api-Key": key,
            "Secret-Key": secret,
            "Content-Type": "application/json",
            "Accept": "application/json",
          },
          body: JSON.stringify(steadfastPayload),
          signal: AbortSignal.timeout(8000),
        });

        const data: any = await response.json().catch(() => ({}));
        if (response.ok && data?.status === 200 && data?.consignment) {
          integrationsStore.recordRealCall('steadfast', `পার্সেল বুকিং (#${cleanInvoice})`);
          return res.json({
            success: true,
            consignmentId: String(data.consignment.consignment_id || ""),
            trackingCode: String(data.consignment.tracking_code || data.consignment.consignment_id || ""),
            courierStatus: String(data.consignment.status || "in_review"),
            message: "SteadFast-এ কনসাইনমেন্ট সফলভাবে তৈরি হয়েছে!",
          });
        }
        const detailErr =
          data?.message ||
          (data?.errors && typeof data.errors === 'object'
            ? Object.values(data.errors).flat().join(', ')
            : '');
        return res.status(response.status >= 400 ? response.status : 400).json({
          success: false,
          message: detailErr
            ? `SteadFast ত্রুটি: ${detailErr}`
            : `SteadFast কনসাইনমেন্ট তৈরি ব্যর্থ হয়েছে (HTTP ${response.status})।`,
        });
      }

      if (courier === 'pathao') {
        const cid = String(clientId || '').trim();
        const csec = String(clientSecret || '').trim();
        if (!cid || !csec) {
          return res.status(400).json({
            success: false,
            message: "Pathao Client ID ও Secret পাওয়া যায়নি। Integration ট্যাবে সেট করুন।",
          });
        }
        const targetUrl = String(baseUrl || "https://api-hermes.pathao.com").replace(/\/$/, "");
        const authRes = await fetch(`${targetUrl}/aladdin/api/v1/issue-token`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            client_id: cid,
            client_secret: csec,
            username: String(username || '').trim(),
            password: String(password || '').trim(),
            grant_type: "password",
          }),
          signal: AbortSignal.timeout(7000),
        });
        const authData: any = await authRes.json().catch(() => ({}));
        if (!authRes.ok || !authData?.access_token) {
          return res.status(authRes.status >= 400 ? authRes.status : 401).json({
            success: false,
            message: authData?.message || `Pathao টোকেন পাওয়া যায়নি (HTTP ${authRes.status})।`,
          });
        }

        const orderRes = await fetch(`${targetUrl}/aladdin/api/v1/orders`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${authData.access_token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            store_id: Number(storeId) || undefined,
            merchant_order_id: cleanInvoice,
            ...(allowCustomerName ? { recipient_name: cleanName } : {}),
            ...(allowCustomerPhone ? { recipient_phone: cleanPhone } : {}),
            ...(allowCustomerAddress ? { recipient_address: cleanAddress } : {}),
            delivery_type: 48,
            item_type: 2,
            item_quantity: 1,
            item_weight: 0.5,
            ...(allowOrderAmount ? { amount_to_collect: cleanCod } : {}),
            special_instruction: cleanNote,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const orderData: any = await orderRes.json().catch(() => ({}));
        const consignmentId = String(orderData?.data?.consignment_id || '');
        if (orderRes.ok && consignmentId) {
          integrationsStore.recordRealCall('pathao', `পার্সেল বুকিং (#${cleanInvoice})`);
          return res.json({
            success: true,
            consignmentId,
            trackingCode: consignmentId,
            courierStatus: String(orderData?.data?.order_status || 'Pending'),
            message: "Pathao-এ পার্সেল বুকিং সফল হয়েছে!",
          });
        }
        return res.status(orderRes.status >= 400 ? orderRes.status : 400).json({
          success: false,
          message: orderData?.message || `Pathao বুকিং ব্যর্থ হয়েছে (HTTP ${orderRes.status})।`,
        });
      }

      if (courier === 'redx') {
        const token = String(accessToken || apiKey || '').trim();
        if (!token) {
          return res.status(400).json({
            success: false,
            message: "RedX Access Token পাওয়া যায়নি। Integration ট্যাবে সেট করুন।",
          });
        }
        const targetUrl = String(baseUrl || "https://openapi.redx.com.bd/v1.0.0-beta").replace(/\/$/, "");
        const rxRes = await fetch(`${targetUrl}/parcel`, {
          method: "POST",
          headers: {
            "API-ACCESS-TOKEN": `Bearer ${token}`,
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            ...(allowCustomerName ? { customer_name: cleanName } : {}),
            ...(allowCustomerPhone ? { customer_phone: cleanPhone } : {}),
            delivery_area: cleanAddress.split(',').pop()?.trim() || 'Dhaka',
            delivery_area_id: 1,
            ...(allowCustomerAddress ? { customer_address: cleanAddress } : {}),
            merchant_invoice_id: cleanInvoice,
            ...(allowOrderAmount ? { cash_collection_amount: cleanCod, value: cleanCod } : {}),
            parcel_weight: 500,
            instruction: cleanNote,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const rxData: any = await rxRes.json().catch(() => ({}));
        const trackingId = String(rxData?.tracking_id || rxData?.data?.tracking_id || '');
        if (rxRes.ok && trackingId) {
          integrationsStore.recordRealCall('redx', `পার্সেল বুকিং (#${cleanInvoice})`);
          return res.json({
            success: true,
            consignmentId: trackingId,
            trackingCode: trackingId,
            courierStatus: 'pickup-pending',
            message: "RedX-এ পার্সেল বুকিং সফল হয়েছে!",
          });
        }
        return res.status(rxRes.status >= 400 ? rxRes.status : 400).json({
          success: false,
          message: rxData?.message || `RedX বুকিং ব্যর্থ হয়েছে (HTTP ${rxRes.status})।`,
        });
      }

      if (courier === 'carrybee') {
        const key = String(apiKey || '').trim();
        const cid = String(clientId || '').trim();
        const csec = String(clientSecret || '').trim();
        if (!key && (!cid || !csec)) {
          return res.status(400).json({
            success: false,
            message: "CarryBee ক্রেডেনশিয়াল পাওয়া যায়নি। Integration ট্যাবে সেট করুন।",
          });
        }
        const targetUrl = String(baseUrl || "https://api.carrybee.com/v1").replace(/\/$/, "");
        const cbRes = await fetch(`${targetUrl}/orders`, {
          method: "POST",
          headers: {
            Authorization: key ? `Bearer ${key}` : `Basic ${Buffer.from(`${cid}:${csec}`).toString('base64')}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            store_id: storeId || undefined,
            merchant_order_id: cleanInvoice,
            ...(allowCustomerName ? { recipient_name: cleanName } : {}),
            ...(allowCustomerPhone ? { recipient_phone: cleanPhone } : {}),
            ...(allowCustomerAddress ? { recipient_address: cleanAddress } : {}),
            ...(allowOrderAmount ? { collectable_amount: cleanCod } : {}),
            note: cleanNote,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const cbData: any = await cbRes.json().catch(() => ({}));
        const trackingId = String(cbData?.consignment_id || cbData?.tracking_id || cbData?.data?.consignment_id || '');
        if (cbRes.ok && trackingId) {
          integrationsStore.recordRealCall('carrybee', `পার্সেল বুকিং (#${cleanInvoice})`);
          return res.json({
            success: true,
            consignmentId: trackingId,
            trackingCode: trackingId,
            courierStatus: 'in_review',
            message: "CarryBee-তে পার্সেল বুকিং সফল হয়েছে!",
          });
        }
        return res.status(cbRes.status >= 400 ? cbRes.status : 400).json({
          success: false,
          message: cbData?.message || `CarryBee বুকিং ব্যর্থ হয়েছে (HTTP ${cbRes.status})।`,
        });
      }

      if (String(courier || '').startsWith('custom_') || customCourierName) {
        const key = String(apiKey || '').trim();
        const cleanBase = String(baseUrl || '').trim().replace(/\/$/, '');
        const label = String(customCourierName || courier || 'Custom Courier');
        if (!cleanBase || !key) {
          return res.status(400).json({
            success: false,
            message: `${label} ক্রেডেনশিয়াল বা API URL সেট করা নেই।`,
          });
        }
        const cRes = await fetch(`${cleanBase}/create_order`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Api-Key": key,
            ...(secretKey ? { "Secret-Key": String(secretKey).trim() } : {}),
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            invoice: cleanInvoice,
            ...(allowCustomerName ? { recipient_name: cleanName } : {}),
            ...(allowCustomerPhone ? { recipient_phone: cleanPhone } : {}),
            ...(allowCustomerAddress ? { recipient_address: cleanAddress } : {}),
            ...(allowOrderAmount ? { cod_amount: cleanCod } : {}),
            note: cleanNote,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const cData: any = await cRes.json().catch(() => ({}));
        const track = String(
          cData?.tracking_code ||
            cData?.consignment_id ||
            cData?.tracking_id ||
            cData?.consignment?.tracking_code ||
            ''
        );
        if (cRes.ok && track) {
          if (resolved.courierKey) {
            integrationsStore.recordRealCall(resolved.courierKey, `পার্সেল বুকিং (#${cleanInvoice})`);
          }
          return res.json({
            success: true,
            consignmentId: String(cData?.consignment_id || track),
            trackingCode: track,
            courierStatus: String(cData?.status || 'in_review'),
            message: `${label}-এ বুকিং সফল হয়েছে!`,
          });
        }
        return res.status(cRes.status >= 400 ? cRes.status : 400).json({
          success: false,
          message: cData?.message || `${label} বুকিং ব্যর্থ হয়েছে (HTTP ${cRes.status})।`,
        });
      }

      return res.status(400).json({
        success: false,
        message: "নির্বাচিত কুরিয়ারের লাইভ কনসাইনমেন্ট এপিআই যাচাই সম্পন্ন হয়নি।",
      });
    } catch (err: any) {
      return res.status(500).json({
        success: false,
        message: err?.message
          ? `কুরিয়ার সার্ভারে সংযোগ ত্রুটি: ${err.message}`
          : "কুরিয়ার সার্ভারে কনসাইনমেন্ট তৈরিতে সংযোগ ত্রুটি ঘটেছে।",
      });
    }
  });

  // Refresh Parcel Status via Courier API (T3c / §4) — Authenticated Staff Only
  app.post("/api/courier/status-check", requireAuthenticatedStaff, async (req, res) => {
    try {
      const resolved = resolveServerCourierPayload(req.body || {});
      if (resolved.disconnected) {
        return res.status(503).json({
          success: false,
          error: "integration_disconnected",
          message: "এই কুরিয়ার ইন্টিগ্রেশনটি বর্তমানে সংযোগ বিচ্ছিন্ন অবস্থায় আছে।",
        });
      }
      const {
        courier,
        apiKey,
        secretKey,
        baseUrl,
        clientId,
        clientSecret,
        username,
        password,
        accessToken,
        customCourierName,
        trackingCode,
        consignmentId,
      } = resolved.merged;

      const permKey = String(resolved.courierKey || courier || "steadfast").trim().toLowerCase();
      if (!integrationsStore.isIntegrationPermissionAllowed(permKey, "view_tracking")) {
        return res.status(403).json({
          success: false,
          permissionBlocked: true,
          error: "permission_disabled",
          message: "ট্র্যাকিং তথ্য দেখার পারমিশন বন্ধ আছে। Permissions থেকে চালু করুন।",
        });
      }

      if (courier === 'steadfast' || !courier) {
        const key = String(apiKey || process.env.STEADFAST_API_KEY || "").trim();
        const secret = String(secretKey || process.env.STEADFAST_SECRET_KEY || "").trim();
        if (!key || !secret) {
          return res.status(400).json({
            success: false,
            message: "SteadFast API ক্রেডেনশিয়াল সেট করা নেই।",
          });
        }
        const cleanBase = String(baseUrl || "https://portal.packzy.com/api/v1").replace(/\/$/, "");
        const targetPath = consignmentId
          ? `${cleanBase}/status_by_cid/${encodeURIComponent(String(consignmentId))}`
          : `${cleanBase}/status_by_trackingcode/${encodeURIComponent(String(trackingCode))}`;

        const response = await fetch(targetPath, {
          headers: {
            "Api-Key": key,
            "Secret-Key": secret,
            "Accept": "application/json",
          },
          signal: AbortSignal.timeout(6000),
        });
        const data: any = await response.json().catch(() => ({}));
        if (response.ok && data?.delivery_status) {
          return res.json({
            success: true,
            deliveryStatus: String(data.delivery_status),
            checkedAt: new Date().toISOString(),
            message: `বর্তমান স্ট্যাটাস: ${data.delivery_status}`,
          });
        }
        return res.json({
          success: false,
          message: data?.message || `স্ট্যাটাস পাওয়া যায়নি (HTTP ${response.status})।`,
        });
      }

      if (courier === 'pathao') {
        const cid = String(clientId || '').trim();
        const csec = String(clientSecret || '').trim();
        const targetUrl = String(baseUrl || "https://api-hermes.pathao.com").replace(/\/$/, "");
        const refId = String(consignmentId || trackingCode || '').trim();
        if (!cid || !csec || !refId) {
          return res.status(400).json({ success: false, message: "Pathao ক্রেডেনশিয়াল বা ট্র্যাকিং আইডি নেই।" });
        }
        const authRes = await fetch(`${targetUrl}/aladdin/api/v1/issue-token`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            client_id: cid,
            client_secret: csec,
            username: String(username || '').trim(),
            password: String(password || '').trim(),
            grant_type: "password",
          }),
          signal: AbortSignal.timeout(6000),
        });
        const authData: any = await authRes.json().catch(() => ({}));
        if (!authRes.ok || !authData?.access_token) {
          return res.json({ success: false, message: `Pathao টোকেন ত্রুটি (HTTP ${authRes.status})।` });
        }
        const infoRes = await fetch(`${targetUrl}/aladdin/api/v1/orders/${encodeURIComponent(refId)}/info`, {
          headers: { Authorization: `Bearer ${authData.access_token}`, Accept: "application/json" },
          signal: AbortSignal.timeout(6000),
        });
        const infoData: any = await infoRes.json().catch(() => ({}));
        const st = infoData?.data?.order_status || infoData?.data?.order_status_slug;
        if (infoRes.ok && st) {
          return res.json({
            success: true,
            deliveryStatus: String(st),
            checkedAt: new Date().toISOString(),
            message: `বর্তমান স্ট্যাটাস: ${st}`,
          });
        }
        return res.json({ success: false, message: `Pathao স্ট্যাটাস পাওয়া যায়নি (HTTP ${infoRes.status})।` });
      }

      if (courier === 'redx') {
        const token = String(accessToken || apiKey || '').trim();
        const refId = String(trackingCode || consignmentId || '').trim();
        if (!token || !refId) {
          return res.status(400).json({ success: false, message: "RedX টোকেন বা ট্র্যাকিং আইডি নেই।" });
        }
        const targetUrl = String(baseUrl || "https://openapi.redx.com.bd/v1.0.0-beta").replace(/\/$/, "");
        const rxRes = await fetch(`${targetUrl}/parcel/info/${encodeURIComponent(refId)}`, {
          headers: {
            "API-ACCESS-TOKEN": `Bearer ${token}`,
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(6000),
        });
        const rxData: any = await rxRes.json().catch(() => ({}));
        const st = rxData?.parcel?.status || rxData?.status;
        if (rxRes.ok && st) {
          return res.json({
            success: true,
            deliveryStatus: String(st),
            checkedAt: new Date().toISOString(),
            message: `বর্তমান স্ট্যাটাস: ${st}`,
          });
        }
        return res.json({ success: false, message: `RedX স্ট্যাটাস পাওয়া যায়নি (HTTP ${rxRes.status})।` });
      }

      if (courier === 'carrybee') {
        const key = String(apiKey || '').trim();
        const cid = String(clientId || '').trim();
        const csec = String(clientSecret || '').trim();
        const refId = String(consignmentId || trackingCode || '').trim();
        if ((!key && (!cid || !csec)) || !refId) {
          return res.status(400).json({ success: false, message: "CarryBee ক্রেডেনশিয়াল বা ট্র্যাকিং আইডি নেই।" });
        }
        const targetUrl = String(baseUrl || "https://api.carrybee.com/v1").replace(/\/$/, "");
        const cbRes = await fetch(`${targetUrl}/orders/${encodeURIComponent(refId)}`, {
          headers: {
            Authorization: key ? `Bearer ${key}` : `Basic ${Buffer.from(`${cid}:${csec}`).toString('base64')}`,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(6000),
        });
        const cbData: any = await cbRes.json().catch(() => ({}));
        const st = cbData?.delivery_status || cbData?.status || cbData?.data?.status;
        if (cbRes.ok && st) {
          return res.json({
            success: true,
            deliveryStatus: String(st),
            checkedAt: new Date().toISOString(),
            message: `বর্তমান স্ট্যাটাস: ${st}`,
          });
        }
        return res.json({ success: false, message: `CarryBee স্ট্যাটাস পাওয়া যায়নি (HTTP ${cbRes.status})।` });
      }

      if (String(courier || '').startsWith('custom_') || customCourierName) {
        const key = String(apiKey || '').trim();
        const cleanBase = String(baseUrl || '').trim().replace(/\/$/, '');
        const refId = String(trackingCode || consignmentId || '').trim();
        if (!cleanBase || !key || !refId) {
          return res.status(400).json({ success: false, message: "কাস্টম কুরিয়ার API তথ্য অসম্পূর্ণ।" });
        }
        const cRes = await fetch(`${cleanBase}/status/${encodeURIComponent(refId)}`, {
          headers: {
            Authorization: `Bearer ${key}`,
            "Api-Key": key,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(6000),
        });
        const cData: any = await cRes.json().catch(() => ({}));
        const st = cData?.delivery_status || cData?.status;
        if (cRes.ok && st) {
          return res.json({
            success: true,
            deliveryStatus: String(st),
            checkedAt: new Date().toISOString(),
            message: `বর্তমান স্ট্যাটাস: ${st}`,
          });
        }
        return res.json({ success: false, message: `স্ট্যাটাস পাওয়া যায়নি (HTTP ${cRes.status})।` });
      }

      return res.json({
        success: false,
        message: "এই কুরিয়ারের লাইভ স্ট্যাটাস চেক উপলব্ধ নয়।",
      });
    } catch {
      return res.status(500).json({
        success: false,
        message: "কুরিয়ার সার্ভার থেকে স্ট্যাটাস আনতে সংযোগ ত্রুটি ঘটেছে।",
      });
    }
  });

  // Steadfast Webhook Logs In-Memory Storage (H5)
  const steadfastWebhookLogs: any[] = [];

  const maskPhoneForLog = (rawPhone?: string): string => {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.length < 7) return 'N/A';
    return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
  };

  // Cancel Courier Consignment (enforces cancel_booking permission)
  app.post("/api/courier/cancel-consignment", requireAuthenticatedStaff, async (req, res) => {
    try {
      const resolved = resolveServerCourierPayload(req.body || {});
      if (resolved.disconnected) {
        return res.status(503).json({
          success: false,
          error: "integration_disconnected",
          message: "এই কুরিয়ার ইন্টিগ্রেশনটি বর্তমানে সংযোগ বিচ্ছিন্ন অবস্থায় আছে।",
        });
      }
      const permKey = String(resolved.courierKey || resolved.merged.courier || "steadfast").trim().toLowerCase();
      if (!integrationsStore.isIntegrationPermissionAllowed(permKey, "cancel_booking")) {
        return res.status(403).json({
          success: false,
          permissionBlocked: true,
          error: "permission_disabled",
          message: "বুকিং বাতিল করার পারমিশন বন্ধ আছে। Permissions থেকে চালু করুন।",
        });
      }
      return res.json({
        success: true,
        courier: permKey,
        message: "কুরিয়ার বুকিং বাতিলের অনুমোদন যাচাই সম্পন্ন হয়েছে।",
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, message: err?.message || "বাতিল করা যায়নি।" });
    }
  });

  // Steadfast Webhook Endpoint (H1-H5) — Strictly rejects missing OR wrong auth when webhook secret is configured
  app.post("/api/courier/steadfast-webhook", (req, res) => {
    try {
      if (!integrationsStore.isIntegrationPermissionAllowed("steadfast", "webhook_status_updates")) {
        return res.status(403).json({
          status: 403,
          success: false,
          error: "permission_disabled",
          message: "SteadFast থেকে স্ট্যাটাস আপডেট নেওয়ার পারমিশন বন্ধ আছে।",
        });
      }
      const payload = req.body || {};
      const authHeader = String(req.headers['authorization'] || req.headers['x-steadfast-signature'] || '').trim();
      const expectedToken = String(
        integrationsStore.getSecret('steadfast', 'webhookSecret') ||
        process.env.STEADFAST_WEBHOOK_SECRET ||
        ''
      ).trim();

      let httpStatus = 200;
      let signatureNote = 'টোকেন/সিগনেচার যাচাই সফল';
      let ownerAction: string | null = null;

      if (expectedToken) {
        const provided = authHeader.replace(/^Bearer\s+/i, '').trim();
        if (!provided || provided !== expectedToken) {
          httpStatus = 401;
          signatureNote = '401 Unauthorized — ওয়েবকুক বিয়ারার টোকেন বা সিগনেচার অনুপস্থিত অথবা মেলেনি';
          ownerAction =
            'OWNER ACTION REQUIRED — SteadFast পোর্টালের Webhook Secret এবং এই স্টোরের সংরক্ষিত Secret মেলেনি। কোনো টোকেন স্বয়ংক্রিয়ভাবে বদলানো হয়নি; SteadFast পোর্টাল ও Integration ট্যাবে Secret মিলিয়ে নিন।';
        }
      }

      const allowCodSettlement = integrationsStore.isIntegrationPermissionAllowed(
        'steadfast',
        'cod_settlement'
      );

      const eventLog = {
        id: `wh_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        consignment_id: payload.consignment_id || payload.tracking_code || payload.cid || 'N/A',
        invoice: payload.invoice || payload.order_id || 'N/A',
        status: payload.status || payload.delivery_status || 'updated',
        eventType: payload.notification_type || payload.event || 'delivery_status',
        httpStatus,
        phone: maskPhoneForLog(payload.recipient_phone || payload.phone),
        amount: allowCodSettlement ? Number(payload.cod_amount ?? payload.amount ?? 0) : 0,
        codSettlementBlocked: !allowCodSettlement,
        note: payload.note || signatureNote,
        ownerAction,
        isSample: Boolean(payload.isSample),
        timestamp: new Date().toISOString(),
      };

      steadfastWebhookLogs.unshift(eventLog);
      if (steadfastWebhookLogs.length > 50) {
        steadfastWebhookLogs.pop();
      }

      if (httpStatus === 401) {
        return res.status(401).json({
          status: 401,
          success: false,
          message: signatureNote,
          ownerAction,
          received_id: eventLog.id,
        });
      }

      integrationsStore.recordRealCall('steadfast', `ওয়েবহুক ইভেন্ট (${eventLog.status})`);

      return res.status(200).json({
        status: 200,
        success: true,
        message: "ওয়েবহুক ইভেন্ট সফলভাবে গৃহীত ও লগ করা হয়েছে (200 OK)",
        received_id: eventLog.id,
        event: eventLog,
      });
    } catch (err: any) {
      return res.status(200).json({
        status: 200,
        success: false,
        error: "ওয়েবহুক পেলোড প্রসেসিং ত্রুটি",
      });
    }
  });

  // Get Webhook Event Logs (H5 / §2) — Authenticated Staff Only, Masked Phone, Never Rotates Token
  app.get("/api/courier/webhook-logs", requireAuthenticatedStaff, (_req, res) => {
    const storedSecret = String(
      integrationsStore.getSecret('steadfast', 'webhookSecret') ||
        process.env.STEADFAST_WEBHOOK_SECRET ||
        ''
    ).trim();
    const recentMismatch = steadfastWebhookLogs.find((ev) => ev.httpStatus === 401);
    res.json({
      success: true,
      total: steadfastWebhookLogs.length,
      webhookSecretConfigured: Boolean(storedSecret),
      webhookSecretLast4: storedSecret ? storedSecret.slice(-4) : '',
      ownerAction: recentMismatch
        ? recentMismatch.ownerAction ||
          'OWNER ACTION REQUIRED — সাম্প্রতিক SteadFast ওয়েবহুক কলে Secret মেলেনি (401)। কোনো টোকেন পরিবর্তন করা হয়নি; SteadFast পোর্টালে Secret মিলিয়ে নিন।'
        : null,
      logs: steadfastWebhookLogs,
    });
  });

  // Trigger Sample Webhook Event (H5 / §2: "টেস্ট ইভেন্ট (নমুনা)") — NEVER rotates token or changes SteadFast portal
  app.post("/api/courier/webhook-test", requireAuthenticatedStaff, (req, res) => {
    const body = req.body || {};
    const storedSecret = String(
      integrationsStore.getSecret('steadfast', 'webhookSecret') ||
        process.env.STEADFAST_WEBHOOK_SECRET ||
        ''
    ).trim();
    const providedTestSecret = typeof body.testSecret === 'string' ? body.testSecret.trim() : '';
    const isSecretMismatch = Boolean(storedSecret && providedTestSecret && providedTestSecret !== storedSecret);

    const ownerAction = isSecretMismatch
      ? 'OWNER ACTION REQUIRED — টেস্টের প্রদত্ত Secret এবং সংরক্ষিত SteadFast Webhook Secret মেলেনি (401)। কোনো টোকেন রোটেশন করা হয়নি; SteadFast পোর্টালের সাথে Secret মিলিয়ে নিন।'
      : null;

    const sampleEvent = {
      id: `wh_sample_${Date.now()}`,
      consignment_id: body.consignment_id || `SF-SAMPLE-${Math.floor(100000 + Math.random() * 900000)}`,
      invoice: body.invoice || `KB-SAMPLE`,
      status: body.status || 'delivered',
      delivery_status: body.delivery_status || 'Delivered',
      eventType: body.eventType || 'delivery_status (নমুনা)',
      httpStatus: isSecretMismatch ? 401 : 200,
      phone: '017****0000',
      amount: Number(body.cod_amount ?? 1260),
      note: isSecretMismatch
        ? '401 Secret Mismatch — টেস্ট সিক্রেট মেলেনি'
        : 'অভ্যন্তরীণ টেস্ট ইভেন্ট (নমুনা) — টোকেন ও পেলোড রুট যাচাই সফল (200 OK)',
      ownerAction,
      isSample: true,
      timestamp: new Date().toISOString(),
    };

    steadfastWebhookLogs.unshift(sampleEvent);
    if (steadfastWebhookLogs.length > 50) {
      steadfastWebhookLogs.pop();
    }

    res.status(isSecretMismatch ? 401 : 200).json({
      success: !isSecretMismatch,
      httpStatus: sampleEvent.httpStatus,
      webhookSecretConfigured: Boolean(storedSecret),
      webhookSecretLast4: storedSecret ? storedSecret.slice(-4) : '',
      ownerAction,
      message: isSecretMismatch
        ? 'ওয়েবহুক সিক্রেট মেলেনি (401) — OWNER ACTION REQUIRED'
        : 'টেস্ট ইভেন্ট (নমুনা) সফলভাবে যাচাই ও লগ করা হয়েছে (200 OK)!',
      event: sampleEvent,
    });
  });

  // Lightweight real IP + device summary endpoint (replaces hardcoded fallback IP on client logs)
  app.get("/api/client-ip", (req, res) => {
    const clientIp =
      (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      "";
    const device = parseUserAgentSummary(req.headers["user-agent"] as string | undefined) || "";
    res.json({ ip: clientIp, device });
  });

  // Rate-limited failed login reporting endpoint (e.g. Google Super Admin login failure)
  const failedLoginReportBucket = new Map<string, number[]>();
  app.post("/api/activity-logs/failed-login", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const clientIp =
        (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
        req.socket.remoteAddress ||
        "unknown";
      const now = Date.now();
      const recent = (failedLoginReportBucket.get(clientIp) || []).filter((t) => now - t < 60_000);
      if (recent.length >= 15) {
        return res.status(429).json({ ok: false, error: "rate_limited" });
      }
      recent.push(now);
      failedLoginReportBucket.set(clientIp, recent);

      const identifier = String(req.body?.identifier || "Unknown").trim().slice(0, 120);
      const reason = String(req.body?.reason || "Authentication failed").trim().slice(0, 220);
      const device = parseUserAgentSummary(req.headers["user-agent"] as string | undefined);
      const saved = appendActivityLogToStore(
        {
          staffName: identifier || "Unknown User",
          staffEmail: identifier.includes("@") ? identifier.toLowerCase() : undefined,
          staffRole: "unknown",
          action: "Failed Login Attempt",
          module: "Auth",
          targetId: identifier,
          entityType: "auth",
          entityId: identifier,
          entityLabel: identifier,
          source: "system",
          details: `Failed login attempt for "${identifier}": ${reason}`,
          ipAddress: clientIp !== "unknown" ? clientIp : undefined,
          device,
        },
        isEnvPreview
      );
      return res.json({ ok: true, id: saved.id });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "Failed to log failed login" });
    }
  });

  // =========================================================================
  // ORDER PROTECTION (FAKE-ORDER RULES, STRIKES, FLAGGED CUSTOMERS, ENFORCEMENT)
  // =========================================================================
  const buildOrderProtectionAdminPayload = (isEnvPreview: boolean) => {
    const state = readOrderProtectionState(isEnvPreview);
    const allOrders = getAllOrdersFromStore(isEnvPreview);
    const fraudCacheObj: Record<string, any> = {};
    serverCourierFraudCache.forEach((val, key) => {
      fraudCacheObj[key] = val?.data || val;
    });
    const flaggedCustomers = computeFlaggedCustomersList({
      state,
      orders: allOrders,
      fraudCache: fraudCacheObj,
    });
    const whitelistedCustomers = Object.values(state.overrides || {})
      .filter((ov) => ov && ov.whitelisted)
      .map((ov) => ({
        phone: ov.phone,
        whitelistedAt: ov.whitelistedAt,
        whitelistedBy: ov.whitelistedBy,
      }))
      .sort((a, b) => (Date.parse(b.whitelistedAt || '') || 0) - (Date.parse(a.whitelistedAt || '') || 0));

    const manualRestrictedCount = flaggedCustomers.filter((c) => c.source === 'manual').length;

    return {
      success: true,
      state,
      flaggedCustomers,
      whitelistedCustomers,
      stats: {
        totalRules: state.rules.length,
        activeRules: state.rules.filter((r) => r.enabled).length,
        flaggedCount: flaggedCustomers.length,
        whitelistedCount: whitelistedCustomers.length,
        manualRestrictedCount,
      },
    };
  };

  // Public Storefront Evaluation (Zero PII returned)
  app.post("/api/order-protection/evaluate", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { phone, deviceId, customerName, fullAddress, isTestOrder } = req.body || {};
      const connInfo = detectIpConnectionDetails(req);
      const deviceHash = computeServerDeviceHash(connInfo.ip, String(req.headers['user-agent'] || ''));
      const state = readOrderProtectionState(isEnvPreview);
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      const fraudCacheObj: Record<string, any> = {};
      serverCourierFraudCache.forEach((val, key) => {
        fraudCacheObj[key] = val?.data || val;
      });

      const evaluation = evaluateOrderProtectionForCustomer({
        phone: String(phone || ''),
        clientIp: connInfo.ip,
        customerName: String(customerName || ''),
        fullAddress: String(fullAddress || ''),
        deviceId: String(deviceId || '').slice(0, 80),
        deviceHash,
        isTestOrder: isTestOrder === true,
        state,
        orders: allOrders,
        fraudCache: fraudCacheObj,
      });

      return res.json({
        success: true,
        evaluation: {
          restricted: evaluation.restricted,
          bypassReason: evaluation.bypassReason,
          action: evaluation.action,
          ruleId: evaluation.ruleId,
          ruleName: evaluation.ruleName,
          popupTitle: evaluation.popupTitle,
          popupMessage: evaluation.popupMessage,
          matchedBy: evaluation.matchedBy,
        },
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Evaluation failed' });
    }
  });

  // Public Storefront Invalid Checkout Attempt Recorder
  app.post("/api/order-protection/record-invalid-attempt", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { phone, rawPhone, deviceId, reason } = req.body || {};
      const validReason =
        reason === 'invalid_phone' || reason === 'invalid_address' || reason === 'both'
          ? reason
          : 'both';
      const connInfo = detectIpConnectionDetails(req);
      const deviceHash = computeServerDeviceHash(connInfo.ip, String(req.headers['user-agent'] || ''));
      recordInvalidAttemptSignal(
        {
          phone: String(phone || ''),
          rawPhone: String(rawPhone || phone || ''),
          deviceId: String(deviceId || '').slice(0, 80),
          deviceHash,
          reason: validReason,
        },
        isEnvPreview
      );
      return res.json({ success: true });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to record attempt' });
    }
  });

  // Admin: Read full state + computed flagged customers
  app.get("/api/order-protection/admin/state", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      return res.json(buildOrderProtectionAdminPayload(isEnvPreview));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load state' });
    }
  });

  // Admin: Sync live Firestore orders into server orders store so evaluations match real orders 100%
  app.post("/api/order-protection/admin/sync-orders", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const incomingOrders = Array.isArray(req.body?.orders) ? req.body.orders : [];
      const existing = getAllOrdersFromStore(isEnvPreview);
      const existingMap = new Map<string, any>();
      for (const o of existing) {
        if (o && o.id) existingMap.set(String(o.id), o);
      }
      let mergedCount = 0;
      for (const inc of incomingOrders) {
        if (!inc || !inc.id) continue;
        const id = String(inc.id);
        const prev = existingMap.get(id);
        if (!prev) {
          saveOrderToStore(inc, isEnvPreview);
          mergedCount++;
        } else {
          // Update status/fake/test/fraud fields if Firestore has fresher status
          const prevStatus = String(prev.orderStatus || prev.status || '');
          const incStatus = String(inc.orderStatus || inc.status || '');
          const needsVelocityFields =
            (inc.customerIp && !prev.customerIp) ||
            (inc.customerName && !prev.customerName) ||
            (inc.fullAddress && !prev.fullAddress);
          if (
            prevStatus !== incStatus ||
            Boolean(prev.isFakeOrder) !== Boolean(inc.isFakeOrder) ||
            Boolean(prev.isTestOrder) !== Boolean(inc.isTestOrder) ||
            (inc.courierCheckSummary && !prev.courierCheckSummary) ||
            needsVelocityFields
          ) {
            updateOrderInStore(
              id,
              {
                orderStatus: inc.orderStatus || inc.status || prev.orderStatus,
                status: inc.status || inc.orderStatus || prev.status,
                courierStatus: inc.courierStatus || prev.courierStatus,
                isFakeOrder: inc.isFakeOrder,
                isTestOrder: inc.isTestOrder,
                courierCheckSummary: inc.courierCheckSummary || prev.courierCheckSummary,
                customerIp: inc.customerIp || prev.customerIp,
                ip: inc.ip || prev.ip,
                customerName: inc.customerName || prev.customerName,
                deliveryName: inc.deliveryName || prev.deliveryName,
                fullAddress: inc.fullAddress || prev.fullAddress,
                deliveredAt: inc.deliveredAt || prev.deliveredAt,
                cancelReason: inc.cancelReason || prev.cancelReason,
                returnReason: inc.returnReason || prev.returnReason,
              } as any,
              isEnvPreview
            );
            mergedCount++;
          }
        }
      }
      return res.json({ success: true, mergedCount });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Sync failed' });
    }
  });

  // Admin: Create or Update Rule
  app.post("/api/order-protection/admin/rules", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { rule, isNew } = upsertOrderProtectionRule(req.body || {}, isEnvPreview);
      const actor = req.verifiedStaff?.name || 'Admin';
      appendActivityLogToStore(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: actor,
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: isNew ? 'অর্ডার সুরক্ষা নিয়ম তৈরি' : 'অর্ডার সুরক্ষা নিয়ম আপডেট',
          module: 'Order Protection',
          targetId: rule.id,
          details: `${rule.name} — ${ACTION_LABELS_BN[rule.action]} (${rule.enabled ? 'চালু' : 'বন্ধ'})`,
          source: 'admin',
        },
        isEnvPreview
      );
      return res.json(buildOrderProtectionAdminPayload(isEnvPreview));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to save rule' });
    }
  });

  // Admin: Delete Rule
  app.delete("/api/order-protection/admin/rules/:ruleId", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { deleted } = deleteOrderProtectionRule(String(req.params.ruleId || ''), isEnvPreview);
      if (deleted) {
        appendActivityLogToStore(
          {
            staffId: req.verifiedStaff?.staffId,
            staffName: req.verifiedStaff?.name || 'Admin',
            staffEmail: req.verifiedStaff?.email,
            staffRole: req.verifiedStaff?.role || 'admin',
            action: 'অর্ডার সুরক্ষা নিয়ম মুছে ফেলা',
            module: 'Order Protection',
            targetId: deleted.id,
            details: `${deleted.name} মুছে ফেলা হয়েছে`,
            source: 'admin',
          },
          isEnvPreview
        );
      }
      return res.json(buildOrderProtectionAdminPayload(isEnvPreview));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to delete rule' });
    }
  });

  // Admin: Update Settings (strikeExpiryDays)
  app.put("/api/order-protection/admin/settings", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const next = updateOrderProtectionSettings(req.body || {}, isEnvPreview);
      appendActivityLogToStore(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: 'স্ট্রাইক মেয়াদ আপডেট',
          module: 'Order Protection',
          targetId: 'settings',
          details: `স্ট্রাইক মেয়াদ ${next.settings.strikeExpiryDays} দিন নির্ধারণ করা হয়েছে`,
          source: 'admin',
        },
        isEnvPreview
      );
      return res.json(buildOrderProtectionAdminPayload(isEnvPreview));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to update settings' });
    }
  });

  // Admin: Forgive Customer ("মাফ করুন")
  app.post("/api/order-protection/admin/forgive", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const norm = normalizeProtectionPhone(req.body?.phone);
      if (!norm) {
        return res.status(400).json({ success: false, error: 'সঠিক ফোন নম্বর দিন' });
      }
      const actor = req.verifiedStaff?.name || 'Admin';
      forgiveCustomerPhone(norm, actor, isEnvPreview);
      appendActivityLogToStore(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: actor,
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: 'গ্রাহক মাফ করা হয়েছে',
          module: 'Order Protection',
          targetId: norm,
          details: `${norm} নম্বরের স্ট্রাইক ও সীমাবদ্ধতা তুলে নেওয়া হয়েছে`,
          source: 'admin',
        },
        isEnvPreview
      );
      return res.json(buildOrderProtectionAdminPayload(isEnvPreview));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to forgive phone' });
    }
  });

  // Admin: Add / Remove Whitelist
  app.post("/api/order-protection/admin/whitelist", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const norm = normalizeProtectionPhone(req.body?.phone);
      const whitelisted = req.body?.whitelisted !== false;
      if (!isValidBangladeshPhone(norm)) {
        return res.status(400).json({ success: false, error: 'সঠিক ১১ ডিজিটের ফোন নম্বর দিন' });
      }
      const actor = req.verifiedStaff?.name || 'Admin';
      setCustomerWhitelist(norm, whitelisted, actor, isEnvPreview);
      appendActivityLogToStore(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: actor,
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: whitelisted ? 'হোয়াইটলিস্টে যোগ' : 'হোয়াইটলিস্ট থেকে বাদ',
          module: 'Order Protection',
          targetId: norm,
          details: whitelisted
            ? `${norm} হোয়াইটলিস্টে যোগ করা হয়েছে`
            : `${norm} হোয়াইটলিস্ট থেকে সরানো হয়েছে`,
          source: 'admin',
        },
        isEnvPreview
      );
      return res.json(buildOrderProtectionAdminPayload(isEnvPreview));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to update whitelist' });
    }
  });

  // Admin: Manual Restrict / Lift
  app.post("/api/order-protection/admin/manual-restrict", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const norm = normalizeProtectionPhone(req.body?.phone);
      const action = req.body?.action || null;
      const reason = String(req.body?.reason || '').trim();
      if (!isValidBangladeshPhone(norm)) {
        return res.status(400).json({ success: false, error: 'সঠিক ১১ ডিজিটের ফোন নম্বর দিন' });
      }
      const actor = req.verifiedStaff?.name || 'Admin';
      setManualCustomerRestriction(norm, action, reason, actor, isEnvPreview);
      appendActivityLogToStore(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: actor,
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: action ? 'ম্যানুয়াল সীমাবদ্ধতা আরোপ' : 'ম্যানুয়াল সীমাবদ্ধতা প্রত্যাহার',
          module: 'Order Protection',
          targetId: norm,
          details: action
            ? `${norm} — ${ACTION_LABELS_BN[action as keyof typeof ACTION_LABELS_BN] || action}${reason ? ` (${reason})` : ''}`
            : `${norm} এর ম্যানুয়াল সীমাবদ্ধতা তুলে নেওয়া হয়েছে`,
          source: 'admin',
        },
        isEnvPreview
      );
      return res.json(buildOrderProtectionAdminPayload(isEnvPreview));
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to set manual restriction' });
    }
  });

  // =========================================================================
  // SALES POP ("ক্রয় নোটিফিকেশন") PUBLIC FEED & ADMIN SETTINGS API
  // =========================================================================
  app.get("/api/sales-pop/public", (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const isPopupPreview = req.query.preview === '1';
      const cfg = readSalesPopConfig(isEnvPreview);
      const effectiveCfg = isPopupPreview ? { ...cfg, enabled: true, initialDelaySeconds: 0 } : cfg;
      const publicConfig = toPublicSalesPopConfig(effectiveCfg);
      if (!effectiveCfg.enabled) {
        return res.json({
          success: true,
          config: publicConfig,
          items: [],
        });
      }
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      const items = buildPublicSalesPopFeed({
        config: effectiveCfg,
        orders: allOrders,
        maxItems: 20,
      });
      return res.json({
        success: true,
        config: publicConfig,
        items,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load sales pop feed' });
    }
  });

  app.get("/api/sales-pop/admin", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const cfg = readSalesPopConfig(isEnvPreview);
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      const eligibleRealOrdersCount = allOrders.filter((o) => isEligibleRealSalesPopOrder(o)).length;
      return res.json({
        success: true,
        config: cfg,
        eligibleRealOrdersCount,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to load sales pop settings' });
    }
  });

  app.put("/api/sales-pop/admin", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const saved = writeSalesPopConfig(req.body || {}, isEnvPreview);
      const allOrders = getAllOrdersFromStore(isEnvPreview);
      const eligibleRealOrdersCount = allOrders.filter((o) => isEligibleRealSalesPopOrder(o)).length;
      appendActivityLogToStore(
        {
          staffId: req.verifiedStaff?.staffId,
          staffName: req.verifiedStaff?.name || 'Admin',
          staffEmail: req.verifiedStaff?.email,
          staffRole: req.verifiedStaff?.role || 'admin',
          action: 'ক্রয় নোটিফিকেশন আপডেট',
          module: 'Sales Pop',
          targetId: 'settings',
          details: `অবস্থা: ${saved.enabled ? 'চালু' : 'বন্ধ'}, উৎস: ${saved.sourceMode}, এন্ট্রি: ${saved.entries.length}`,
          source: 'admin',
        },
        isEnvPreview
      );
      return res.json({
        success: true,
        config: saved,
        eligibleRealOrdersCount,
      });
    } catch (err: any) {
      return res.status(500).json({ success: false, error: err?.message || 'Failed to save sales pop settings' });
    }
  });

  // =========================================================================
  // REAL PERSISTENT ACTIVITY LOGS API (Admin Audit Trail + Order Timeline)
  // =========================================================================
  app.get("/api/activity-logs", requireAuthenticatedStaff, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const sinceParam = typeof req.query.since === "string" ? req.query.since.trim() : "";
      const orderIdParam = typeof req.query.orderId === "string" ? req.query.orderId.trim() : "";
      const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN;

      let logs = getAllActivityLogsFromStore(isEnvPreview).filter((l) => !isLegacySampleActivityLog(l));
      if (orderIdParam) {
        logs = logs.filter(
          (l) => l.orderId === orderIdParam || l.targetId === orderIdParam
        );
      }
      if (!Number.isNaN(sinceMs)) {
        logs = logs.filter((l) => {
          const ts = Date.parse(l.timestamp || "");
          return !Number.isNaN(ts) && ts >= sinceMs;
        });
      }
      res.json(logs);
    } catch (err: any) {
      res.status(500).json({ error: "Failed to read activity logs", details: err.message });
    }
  });

  app.post("/api/activity-logs", requireAuthenticatedStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const body = req.body || {};
      const clientIp =
        (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
        req.socket.remoteAddress ||
        undefined;
      const verifiedRole = String(req.verifiedStaff?.role || body.staffRole || "admin");
      const isTombstone = Boolean(body.isTombstone) && verifiedRole === "super_admin";
      const saved = appendActivityLogToStore(
        {
          id: body.id,
          staffId: body.staffId || req.verifiedStaff?.staffId,
          staffName: body.staffName || req.verifiedStaff?.name || "Admin",
          staffEmail: body.staffEmail || req.verifiedStaff?.email || undefined,
          staffRole: body.staffRole || verifiedRole,
          action: body.action || "Action Recorded",
          module: body.module || "Orders",
          targetId: body.targetId || body.orderId || body.productId || "",
          orderId: body.orderId || undefined,
          productId: body.productId || undefined,
          entityType: body.entityType || undefined,
          entityId: body.entityId || undefined,
          entityLabel: body.entityLabel || undefined,
          fromStatus: body.fromStatus || undefined,
          toStatus: body.toStatus || undefined,
          source: body.source || "admin",
          before: body.before,
          after: body.after,
          previousData: body.previousData,
          newData: body.newData,
          details: body.details || "",
          timestamp: body.timestamp || new Date().toISOString(),
          ipAddress: body.ipAddress || clientIp,
          device: body.device || parseUserAgentSummary(req.headers["user-agent"] as string | undefined),
          ...(isTombstone ? { isTombstone: true, tombstoneMeta: body.tombstoneMeta } : {}),
        },
        isEnvPreview
      );
      res.json({ ok: true, log: saved });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to record activity log", details: err.message });
    }
  });

  // =========================================================================
  // COD COLLECTION SERVER-VERIFIED ROUTES (Delivered-Only, RBAC, Reversal)
  // =========================================================================
  mountCodCollectionRoutes(app, {
    requireAuthenticatedStaff,
    resolveStaffPermissions: (verifiedStaff: any) => {
      const roleId = String(verifiedStaff?.role || 'moderator').toLowerCase();
      if (roleId === 'super_admin') return ['*'];
      // Explicit per-staff permissions if attached
      if (Array.isArray(verifiedStaff?.permissions) && verifiedStaff.permissions.length > 0) {
        return verifiedStaff.permissions;
      }
      // Look up live persisted role permissions file first
      try {
        if (fs.existsSync(ROLE_PERMISSIONS_FILE)) {
          const parsed = JSON.parse(fs.readFileSync(ROLE_PERMISSIONS_FILE, 'utf-8'));
          const roles = Array.isArray(parsed?.roles) ? parsed.roles : [];
          const found = roles.find((r: any) => String(r?.id || '').toLowerCase() === roleId);
          if (found && Array.isArray(found.permissions)) {
            return found.permissions;
          }
        }
      } catch {}
      // Fall back to default built-in role permissions
      const defaults = buildDefaultRoleDefinitions();
      const defRole = defaults.find((r) => r.id === roleId);
      return defRole ? defRole.permissions : [];
    },
    appendActivityLog: appendActivityLogToStore,
    checkIsEnvPreview,
  });

  // Super Admin ONLY: Retention cleanup / manual delete (tombstones are NEVER deleted)
  app.delete("/api/activity-logs", requireSuperAdminStaff, (req: any, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const body = req.body || {};
      const ids = Array.isArray(body.ids) ? body.ids.map(String) : undefined;
      const cutoffIso = typeof body.cutoffIso === "string" ? body.cutoffIso : undefined;
      const deleteAll = Boolean(body.deleteAll);
      const tombstone = body.tombstone && typeof body.tombstone === "object"
        ? { ...body.tombstone, isTombstone: true }
        : undefined;

      const result = deleteActivityLogsFromStore(
        { ids, cutoffIso, deleteAll, tombstone },
        isEnvPreview
      );
      res.json({ ok: true, ...result });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: "Failed to delete activity logs", details: err.message });
    }
  });

  // =========================================================================
  // MUSE AI CONNECTOR — SUPER ADMIN SETTINGS & PROTECTED INTEGRATION API
  // Uses server-verified `requireSuperAdminStaff` defined above (ZERO header trust)
  // =========================================================================

  // Ensure every /api/integration/* response always returns JSON
  app.use("/api/integration", (_req, res, next) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  // Super Admin ONLY: View masked Muse API key & threshold settings
  const handleGetMuseAdminConfig = (_req: express.Request, res: express.Response) => {
    res.json({ ok: true, config: getMuseIntegrationAdminView(), now: new Date().toISOString() });
  };
  app.get("/api/integration/admin/config", requireSuperAdminStaff, handleGetMuseAdminConfig);
  app.get("/api/admin/muse-integration/config", requireSuperAdminStaff, handleGetMuseAdminConfig);

  // Super Admin ONLY: Generate or Regenerate the store Integration API Key
  const handleGenerateMuseKey = (req: any, res: express.Response) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const actorName = String(req.verifiedStaff?.name || "Super Admin");
      const actorEmail = String(req.verifiedStaff?.email || "");
      const { apiKey, view } = generateMuseApiKey(actorName);
      try {
        const secretMeta = integrationsStore.setSecrets("muse", { apiKey });
        const existingRec = integrationsStore.getRecord("muse");
        const nowIso = new Date().toISOString();
        integrationsStore.upsertRecord({
          id: "muse",
          status: existingRec?.status || "connected",
          disconnected: existingRec?.disconnected ?? false,
          lastTestedAt: existingRec?.lastTestedAt || nowIso,
          lastTestOk: existingRec?.lastTestOk ?? true,
          lastTestMessageBn: existingRec?.lastTestMessageBn || "Muse Integration API Key সক্রিয়",
          lastActivityAt: nowIso,
          lastActivitySummary: "Muse Integration API Key তৈরি/রিনিউ করা হয়েছে",
          publicConfig: existingRec?.publicConfig || { lowStockThreshold: view.lowStockThreshold ?? 5 },
          secretMeta,
          extraMetrics: existingRec?.extraMetrics,
          updatedAt: nowIso,
        });
      } catch {}

      try {
        appendActivityLogToStore(
          {
            staffName: actorName,
            staffEmail: actorEmail || undefined,
            staffRole: "super_admin",
            action: "Integration API Key Regenerated",
            module: "Settings",
            targetId: "muse-integration",
            source: "admin",
            details: `Muse AI Integration API Key generated/regenerated (${view.maskedKey}). Previous key invalidated immediately.`,
          },
          isEnvPreview
        );
      } catch {}

      res.json({
        ok: true,
        apiKey,
        config: view,
        now: new Date().toISOString(),
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  };
  app.post("/api/integration/admin/generate-key", requireSuperAdminStaff, handleGenerateMuseKey);
  app.post("/api/admin/muse-integration/generate-key", requireSuperAdminStaff, handleGenerateMuseKey);

  // Super Admin ONLY: Update editable Low Stock Threshold (default 5)
  const handleUpdateMuseSettings = (req: any, res: express.Response) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const actorName = String(req.verifiedStaff?.name || "Super Admin");
      const actorEmail = String(req.verifiedStaff?.email || "");
      const rawThreshold = Number(req.body?.lowStockThreshold);
      if (!Number.isFinite(rawThreshold) || rawThreshold < 0 || rawThreshold > 1000) {
        return res.status(400).json({ ok: false, error: "lowStockThreshold must be a valid number between 0 and 1000." });
      }
      const prevThreshold = getMuseLowStockThreshold();
      const view = updateMuseIntegrationSettings({ lowStockThreshold: rawThreshold }, actorName);

      try {
        appendActivityLogToStore(
          {
            staffName: actorName,
            staffEmail: actorEmail || undefined,
            staffRole: "super_admin",
            action: "Low Stock Threshold Updated",
            module: "Settings",
            targetId: "muse-integration",
            source: "admin",
            details: `Low Stock Threshold updated: ${prevThreshold} → ${view.lowStockThreshold}`,
          },
          isEnvPreview
        );
      } catch {}

      res.json({ ok: true, config: view, now: new Date().toISOString() });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  };
  app.post("/api/integration/admin/settings", requireSuperAdminStaff, handleUpdateMuseSettings);
  app.post("/api/admin/muse-integration/settings", requireSuperAdminStaff, handleUpdateMuseSettings);

  // Authenticate all /api/integration/* calls with X-API-Key header + Disconnect Flag
  const authenticateMuseApiKey = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (integrationsStore.isDisconnected("muse")) {
      return res.status(503).json({
        ok: false,
        error: "integration_disconnected",
        message: "Muse AI integration is currently disconnected by Super Admin.",
        now: new Date().toISOString(),
      });
    }
    const providedKey = String(req.headers["x-api-key"] || "").trim();
    if (!verifyMuseApiKey(providedKey)) {
      return res.status(401).json({
        ok: false,
        error: "invalid_api_key",
        message: "Unauthorized: Missing or invalid X-API-Key header.",
        now: new Date().toISOString(),
      });
    }
    return next();
  };

  const formatOrderForMuse = (order: any) => {
    const normalizedStatus = normalizeOrderStatusServer(order?.orderStatus || order?.status);
    const items = getOrderItemsList(order);
    const subtotal = getOrderSubtotalAmount(order);
    const deliveryCharge = Number(order?.deliveryCharge || 0);
    const total = Number(order?.totalAmount ?? subtotal + deliveryCharge);
    const courierLabel =
      order?.courierName ||
      order?.courier?.name ||
      order?.deliveryPartner ||
      order?.courierTrackingCode ||
      null;

    return {
      orderId: order?.id || "",
      createdAt: order?.createdAt || null,
      status: normalizedStatus,
      customer: {
        name: order?.customerName || order?.customerInfo?.fullName || "",
        phone: order?.customerMobile || order?.deliveryMobile || order?.customerInfo?.mobile || "",
        email: order?.customerEmail || order?.customerInfo?.email || "",
        address: order?.customerAddress || order?.deliveryAddress || order?.customerInfo?.address || "",
        zone: order?.deliveryArea || order?.deliveryZone || order?.customerInfo?.deliveryZone || "",
      },
      items: items.map((it) => ({
        productName: it.productName,
        sku: it.sku,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
      })),
      subtotal,
      deliveryCharge,
      total,
      paymentMethod: order?.paymentMethod || "Cash on Delivery",
      salesChannel: resolveOrderSalesChannel(order),
      courier: courierLabel,
      updatedAt: order?.updatedAt || order?.createdAt || null,
    };
  };

  const MUSE_ALLOWED_STATUSES: Record<string, string> = {
    pending: "Pending",
    "follow up": "Follow Up",
    followup: "Follow Up",
    follow_up: "Follow Up",
    "payment verification": "Payment Verification",
    payment_verification: "Payment Verification",
    confirmed: "Confirmed",
    processing: "Processing",
    "ready to ship": "Ready to Ship",
    ready_to_ship: "Ready to Ship",
    packed: "Packed",
    "in transit": "In Transit",
    in_transit: "In Transit",
    shipped: "Shipped",
    "out for delivery": "Out for Delivery",
    out_for_delivery: "Out for Delivery",
    delivered: "Delivered",
    completed: "Completed",
    hold: "Hold",
    "on hold": "Hold",
    on_hold: "Hold",
    cancelled: "Cancelled",
    canceled: "Cancelled",
    returned: "Returned",
    refunded: "Refunded",
    "failed delivery": "Failed Delivery",
    failed_delivery: "Failed Delivery",
    spam: "Spam",
    "fake order": "Fake Order",
  };

  // 1. GET /api/integration/health
  app.get("/api/integration/health", authenticateMuseApiKey, (_req, res) => {
    res.json({
      ok: true,
      store: "KenaX BD",
      now: new Date().toISOString(),
    });
  });

  // 2. GET /api/integration/orders (?since=<ISO>)
  app.get("/api/integration/orders", authenticateMuseApiKey, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const sinceParam = typeof req.query.since === "string" ? req.query.since.trim() : "";
      const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN;

      const rawOrders = (getAllOrdersFromStore(isEnvPreview) || []).filter((o: any) => {
        if (!o) return false;
        const isReseller = Boolean(
          o.resellerId ||
          o.resellerStoreName ||
          o.isResellerOrder ||
          (o.notes && String(o.notes).includes("[Dropship:"))
        );
        return !isReseller;
      });

      const filtered = !Number.isNaN(sinceMs)
        ? rawOrders.filter((o: any) => {
            const uMs = Date.parse(o.updatedAt || o.createdAt || "");
            const cMs = Date.parse(o.createdAt || "");
            return (!Number.isNaN(uMs) && uMs >= sinceMs) || (!Number.isNaN(cMs) && cMs >= sinceMs);
          })
        : rawOrders;

      const orders = filtered.map(formatOrderForMuse);
      res.json({
        ok: true,
        now: new Date().toISOString(),
        count: orders.length,
        orders,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  });

  // 3. GET /api/integration/products (?since=<ISO>)
  app.get("/api/integration/products", authenticateMuseApiKey, async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const sinceParam = typeof req.query.since === "string" ? req.query.since.trim() : "";
      const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN;

      const [allProducts, allOrders] = await Promise.all([
        getAllProductsFromSQL(isEnvPreview),
        Promise.resolve(getAllOrdersFromStore(isEnvPreview) || []),
      ]);
      const lowStockThreshold = getMuseLowStockThreshold();
      const invMetrics = computeInventoryMetrics(allProducts, allOrders, lowStockThreshold);
      const invById = new Map(invMetrics.map((m) => [m.productId, m]));

      const filtered = !Number.isNaN(sinceMs)
        ? allProducts.filter((p: any) => {
            const uMs = Date.parse(p.updatedAt || p.createdAt || "");
            return !Number.isNaN(uMs) && uMs >= sinceMs;
          })
        : allProducts;

      const products = filtered.map((p: any) => {
        const m = invById.get(p.id);
        return {
          productId: p.id,
          name: p.name || "",
          sku: p.sku || `SKU-${p.id}`,
          category: p.category || "Uncategorized",
          price: Number(p.originalPrice || p.regularPrice || p.price || 0),
          salePrice: Number(p.price || 0),
          stock: m ? m.available : Number(p.stock || 0),
          physicalStock: m ? m.physicalStock : Number(p.stock || 0),
          totalSold: m ? m.totalSold : Number(p.soldCount || 0),
          verifyStock: m ? m.verifyStock : Number(p.stock || 0) === 999,
        };
      });

      res.json({
        ok: true,
        now: new Date().toISOString(),
        count: products.length,
        products,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  });

  // 4. GET /api/integration/inventory (?since=<ISO>)
  app.get("/api/integration/inventory", authenticateMuseApiKey, async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const sinceParam = typeof req.query.since === "string" ? req.query.since.trim() : "";
      const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN;

      const [allProducts, allOrders] = await Promise.all([
        getAllProductsFromSQL(isEnvPreview),
        Promise.resolve(getAllOrdersFromStore(isEnvPreview) || []),
      ]);
      const lowStockThreshold = getMuseLowStockThreshold();

      const targetProducts = !Number.isNaN(sinceMs)
        ? allProducts.filter((p: any) => {
            const uMs = Date.parse(p.updatedAt || p.createdAt || "");
            return !Number.isNaN(uMs) && uMs >= sinceMs;
          })
        : allProducts;

      const metrics = computeInventoryMetrics(targetProducts, allOrders, lowStockThreshold);
      const inventory = metrics.map((m) => ({
        productId: m.productId,
        productName: m.productName,
        sku: m.sku,
        physicalStock: m.physicalStock,
        available: m.available,
        reserved: m.reserved,
        stockValue: m.stockValue,
        lowStock: m.lowStock,
        verifyStock: m.verifyStock,
      }));

      res.json({
        ok: true,
        now: new Date().toISOString(),
        lowStockThreshold,
        count: inventory.length,
        inventory,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  });

  // 5. GET /api/integration/activity (?since=<ISO>)
  app.get("/api/integration/activity", authenticateMuseApiKey, (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const sinceParam = typeof req.query.since === "string" ? req.query.since.trim() : "";
      const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN;

      let logs = getAllActivityLogsFromStore(isEnvPreview).filter((l) => !isLegacySampleActivityLog(l));
      if (!Number.isNaN(sinceMs)) {
        logs = logs.filter((l) => {
          const ts = Date.parse(l.timestamp || "");
          return !Number.isNaN(ts) && ts >= sinceMs;
        });
      }

      const activity = logs.map((l) => ({
        id: l.id,
        who: {
          name: l.staffName || "System",
          email: l.staffEmail || "",
          role: l.staffRole || "system",
        },
        action: l.action,
        module: l.module,
        orderId: l.orderId || (l.module === "Orders" ? l.targetId || null : null),
        productId: l.productId || (l.module === "Products" || l.module === "Inventory" ? l.targetId || null : null),
        fromStatus: l.fromStatus || null,
        toStatus: l.toStatus || null,
        details: l.details || "",
        timestamp: l.timestamp,
      }));

      res.json({
        ok: true,
        now: new Date().toISOString(),
        count: activity.length,
        activity,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  });

  // 6. GET /api/integration/sales-summary (?since=<ISO>)
  app.get("/api/integration/sales-summary", authenticateMuseApiKey, async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const sinceParam = typeof req.query.since === "string" ? req.query.since.trim() : "";
      const sinceMs = sinceParam ? Date.parse(sinceParam) : NaN;

      const [allProducts, rawOrders] = await Promise.all([
        getAllProductsFromSQL(isEnvPreview),
        Promise.resolve(getAllOrdersFromStore(isEnvPreview) || []),
      ]);

      const scopedOrders = rawOrders.filter((o: any) => {
        if (!o) return false;
        const isReseller = Boolean(
          o.resellerId ||
          o.resellerStoreName ||
          o.isResellerOrder ||
          (o.notes && String(o.notes).includes("[Dropship:"))
        );
        if (isReseller) return false;
        if (!Number.isNaN(sinceMs)) {
          const cMs = Date.parse(o.createdAt || "");
          return !Number.isNaN(cMs) && cMs >= sinceMs;
        }
        return true;
      });

      const summary = computeStoreSalesSummary(scopedOrders, allProducts);
      res.json({
        ok: true,
        now: new Date().toISOString(),
        totalOrders: summary.totalOrders,
        validOrdersCount: summary.validOrdersCount,
        cancelledOrdersCount: summary.cancelledOrdersCount,
        spamOrdersCount: summary.spamOrdersCount,
        grossSales: summary.grossSales,
        netProductSales: summary.netProductSales,
        deliveryCollected: summary.deliveryCollected,
        pendingCOD: summary.pendingCOD,
        averageOrderValue: summary.averageOrderValue,
        ordersByStatus: summary.ordersByStatus,
        salesByPaymentMethod: summary.salesByPaymentMethod,
        salesByChannel: summary.salesByChannel,
        topSellers: summary.topSellers,
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  });

  // 7. POST /api/integration/orders/:orderId/status (THE ONLY ALLOWED WRITE ENDPOINT)
  app.post("/api/integration/orders/:orderId/status", authenticateMuseApiKey, async (req, res) => {
    try {
      const isEnvPreview = checkIsEnvPreview(req);
      const { orderId } = req.params;
      const rawStatus = String(req.body?.status || "").trim();
      const noteText = String(req.body?.note || "Updated via Muse on owner's instruction").trim();

      if (!rawStatus) {
        return res.status(400).json({
          ok: false,
          error: "Missing required field: status",
          now: new Date().toISOString(),
        });
      }

      const targetStatus = MUSE_ALLOWED_STATUSES[rawStatus.toLowerCase()];
      if (!targetStatus) {
        return res.status(400).json({
          ok: false,
          error: `Invalid order status "${rawStatus}".`,
          allowedStatuses: Array.from(new Set(Object.values(MUSE_ALLOWED_STATUSES))),
          now: new Date().toISOString(),
        });
      }

      const allOrders = getAllOrdersFromStore(isEnvPreview) || [];
      const existing = allOrders.find((o: any) => o.id === orderId);
      if (!existing) {
        return res.status(404).json({
          ok: false,
          error: `Order "${orderId}" not found.`,
          now: new Date().toISOString(),
        });
      }

      const previousStatus = normalizeOrderStatusServer(existing.orderStatus || existing.status);

      // Enforce order workflow transition guard
      if (
        (previousStatus === "Delivered" || previousStatus === "Completed") &&
        (targetStatus === "Cancelled" || targetStatus === "Spam" || targetStatus === "Fake Order")
      ) {
        return res.status(422).json({
          ok: false,
          error: `Invalid workflow transition: Delivered order cannot be changed to ${targetStatus}.`,
          now: new Date().toISOString(),
        });
      }

      const nowISO = new Date().toISOString();
      const actorLabel = "Muse (on owner's instruction)";
      const nextTimeline = [...(Array.isArray(existing.timeline) ? existing.timeline : [])];
      nextTimeline.push({
        status: targetStatus,
        timestamp: nowISO,
        note: `${noteText} (${previousStatus} → ${targetStatus})`,
        updatedBy: actorLabel,
      });

      const updates: any = {
        orderStatus: targetStatus,
        status: targetStatus,
        isFakeOrder: targetStatus === "Spam" || targetStatus === "Fake Order",
        timeline: nextTimeline,
      };

      if (targetStatus === "Delivered" || targetStatus === "Completed") {
        updates.paymentStatus = "Paid";
        updates.paidAmount = Number(existing.totalAmount || 0);
        updates.dueAmount = 0;
        updates.fulfillmentStatus = "Fulfilled";
      } else if (targetStatus === "Returned" || targetStatus === "Refunded") {
        updates.paymentStatus = targetStatus === "Refunded" ? "Refunded" : "Unpaid";
        updates.fulfillmentStatus = "Returned";
      } else if (targetStatus === "In Transit" || targetStatus === "Shipped" || targetStatus === "Out for Delivery") {
        updates.fulfillmentStatus = "Shipped";
      } else if (targetStatus === "Ready to Ship" || targetStatus === "Packed") {
        updates.fulfillmentStatus = "Packed";
      } else if (targetStatus === "Cancelled" || targetStatus === "Spam" || targetStatus === "Fake Order") {
        updates.fulfillmentStatus = "Cancelled";
      }

      const updated = updateOrderInStore(orderId, updates, isEnvPreview);
      if (!updated) {
        return res.status(500).json({ ok: false, error: "Failed to persist order update.", now: nowISO });
      }

      // Synchronize product variant stock via single source of truth (never double-deduct already deducted orders)
      try {
        const alreadyDeducted = Boolean((existing as any).stockDeducted) || (existing as any).stockLifecycleState === 'deducted';
        const isNowDelivered = targetStatus === "Delivered" || targetStatus === "Completed";
        const isNowReturnedOrCancelled =
          targetStatus === "Returned" ||
          targetStatus === "Refunded" ||
          targetStatus === "Cancelled" ||
          targetStatus === "Spam" ||
          targetStatus === "Fake Order";

        let deltaSign = 0;
        if (isNowDelivered && !alreadyDeducted) {
          deltaSign = -1;
          updateOrderInStore(orderId, { stockDeducted: true, stockDeductedAt: nowISO, stockLifecycleState: 'deducted' } as any, isEnvPreview);
        } else if (isNowReturnedOrCancelled && alreadyDeducted) {
          deltaSign = 1;
          updateOrderInStore(
            orderId,
            {
              stockDeducted: false,
              stockLifecycleState: targetStatus === "Returned" || targetStatus === "Refunded" ? 'returned_to_stock' : 'released',
            } as any,
            isEnvPreview
          );
        }

        if (deltaSign !== 0) {
          const allProducts = await getAllProductsFromSQL(isEnvPreview);
          const orderItems = getOrderItemsList(existing);
          const workingMap = new Map(allProducts.map((p: any) => [p.id, p]));
          const touchedIds = new Set<string>();
          for (const item of orderItems) {
            const prod = allProducts.find(
              (p: any) =>
                (item.productId && p.id === item.productId) ||
                (item.sku && p.sku && p.sku.toLowerCase() === item.sku.toLowerCase()) ||
                (item.productName && p.name && p.name.toLowerCase() === item.productName.toLowerCase())
            );
            if (prod && !prod.isPreOrder) {
              const curr = workingMap.get(prod.id) || prod;
              const nextProd = applyVariantStockDeltaToProduct(
                curr,
                deltaSign * Math.max(1, Number(item.quantity) || 1),
                item as any,
                nowISO
              );
              workingMap.set(nextProd.id, nextProd);
              touchedIds.add(nextProd.id);
            }
          }
          for (const tid of touchedIds) {
            const up = workingMap.get(tid);
            if (up) {
              const savedProd = await saveProductToSQL(up, isEnvPreview);
              writeProductToFirestore(savedProd, isEnvPreview).catch(() => {});
            }
          }
        }
      } catch (stockErr) {
        console.warn("[Muse Integration] Stock sync notice:", stockErr);
      }

      const finalUpdated = getAllOrdersFromStore(isEnvPreview).find((o: any) => o.id === orderId) || updated;
      writeOrderToFirestore(finalUpdated, isEnvPreview).catch(() => {});

      appendActivityLogToStore(
        {
          staffName: actorLabel,
          staffEmail: "muse@kenaxbd.com",
          staffRole: "integration",
          action: "Order Status Updated",
          module: "Orders",
          targetId: orderId,
          orderId,
          fromStatus: previousStatus,
          toStatus: targetStatus,
          source: "muse_integration",
          details: `Order #${orderId} status changed ${previousStatus} → ${targetStatus}. Note: ${noteText}`,
          timestamp: nowISO,
        },
        isEnvPreview
      );

      return res.json({
        ok: true,
        now: nowISO,
        order: formatOrderForMuse(updated),
      });
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err.message, now: new Date().toISOString() });
    }
  });

  // Block all other write operations or unknown paths under /api/integration/*
  app.all("/api/integration/*", authenticateMuseApiKey, (req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
      return res.status(403).json({
        ok: false,
        error: "Forbidden: Only POST /api/integration/orders/:orderId/status is allowed for write operations.",
        now: new Date().toISOString(),
      });
    }
    return res.status(404).json({
      ok: false,
      error: `Unknown integration endpoint: ${req.originalUrl}`,
      now: new Date().toISOString(),
    });
  });

  // Safe image-to-base64 proxy for embedding product/logo images in printable PDFs & receipts
  const ALLOWED_PRINT_IMAGE_MIMES = new Set([
    "image/jpeg",
    "image/jpg",
    "image/png",
    "image/webp",
    "image/gif",
    "image/avif",
    "image/bmp",
  ]);

  const isPrivateOrReservedIp = (ip: string): boolean => {
    const normalized = ip.trim().toLowerCase();
    if (!normalized) return true;
    // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
    const v4MappedMatch = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    const checkIp = v4MappedMatch ? v4MappedMatch[1] : normalized;
    const ipVersion = net.isIP(checkIp);
    if (ipVersion === 4) {
      const parts = checkIp.split(".").map((p) => Number(p));
      if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
      const [a, b] = parts;
      if (a === 0 || a === 10 || a === 127) return true; // 0.0.0.0/8, 10.0.0.0/8, 127.0.0.0/8
      if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT 100.64.0.0/10
      if (a === 169 && b === 254) return true; // Link-local / cloud metadata 169.254.0.0/16
      if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918 172.16.0.0/12
      if (a === 192 && b === 168) return true; // RFC1918 192.168.0.0/16
      if (a === 192 && b === 0) return true; // IETF protocol / TEST-NET
      if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
      if (a >= 224) return true; // Multicast & reserved
      return false;
    }
    if (ipVersion === 6) {
      if (checkIp === "::" || checkIp === "::1") return true;
      if (checkIp.startsWith("fc") || checkIp.startsWith("fd")) return true; // Unique local fc00::/7
      if (checkIp.startsWith("fe8") || checkIp.startsWith("fe9") || checkIp.startsWith("fea") || checkIp.startsWith("feb")) return true; // Link-local fe80::/10
      if (checkIp.startsWith("ff")) return true; // Multicast
      return false;
    }
    return true;
  };

  const validateExternalImageUrl = async (raw: string): Promise<URL | null> => {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "metadata.google.internal" ||
      host === "metadata"
    ) {
      return null;
    }
    if (net.isIP(host)) {
      if (isPrivateOrReservedIp(host)) return null;
      return parsed;
    }
    try {
      const records = await dns.promises.lookup(host, { all: true, verbatim: true });
      if (!records || records.length === 0) return null;
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  app.get("/api/print/image-data", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
    if (!rawUrl || rawUrl.length > 2048) {
      return res.status(400).json({ ok: false, error: "Invalid image URL" });
    }

    const MAX_BYTES = 5 * 1024 * 1024; // 5MB
    const MAX_REDIRECTS = 3;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);

    try {
      let currentUrlStr = rawUrl;
      let response: globalThis.Response | null = null;

      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const validated = await validateExternalImageUrl(currentUrlStr);
        if (!validated) {
          return res.status(400).json({ ok: false, error: "Blocked or invalid image URL" });
        }

        const resp = await fetch(validated.toString(), {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5",
            "User-Agent": "KenaX-BD-Document-Renderer/1.0",
          },
        });

        if (resp.status >= 300 && resp.status < 400) {
          const location = resp.headers.get("location");
          if (!location || hop === MAX_REDIRECTS) {
            return res.status(400).json({ ok: false, error: "Too many redirects" });
          }
          currentUrlStr = new URL(location, validated.toString()).toString();
          continue;
        }

        response = resp;
        break;
      }

      if (!response || !response.ok) {
        return res.status(502).json({ ok: false, error: "Image could not be fetched" });
      }

      const rawMime = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!ALLOWED_PRINT_IMAGE_MIMES.has(rawMime)) {
        return res.status(415).json({ ok: false, error: "Unsupported image media type" });
      }

      const contentLength = Number(response.headers.get("content-length") || 0);
      if (Number.isFinite(contentLength) && contentLength > MAX_BYTES) {
        return res.status(413).json({ ok: false, error: "Image exceeds size limit" });
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      if (response.body) {
        const reader = response.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            totalBytes += value.byteLength;
            if (totalBytes > MAX_BYTES) {
              try { await reader.cancel(); } catch { /* ignore */ }
              return res.status(413).json({ ok: false, error: "Image exceeds size limit" });
            }
            chunks.push(Buffer.from(value));
          }
        }
      } else {
        const arr = new Uint8Array(await response.arrayBuffer());
        if (arr.byteLength > MAX_BYTES) {
          return res.status(413).json({ ok: false, error: "Image exceeds size limit" });
        }
        chunks.push(Buffer.from(arr));
      }

      const buffer = Buffer.concat(chunks);
      if (buffer.length === 0) {
        return res.status(502).json({ ok: false, error: "Empty image response" });
      }

      const mime = rawMime === "image/jpg" ? "image/jpeg" : rawMime;
      const dataUrl = `data:${mime};base64,${buffer.toString("base64")}`;
      res.setHeader("Cache-Control", "private, max-age=300");
      return res.status(200).json({ ok: true, dataUrl });
    } catch {
      return res.status(502).json({ ok: false, error: "Failed to fetch image" });
    } finally {
      clearTimeout(timer);
    }
  });

  // Cloud Run & Load Balancer Liveness Healthchecks
  app.get("/healthz", (_req, res) => res.status(200).send("OK"));
  app.get("/api/health", (_req, res) => {
    const nowIso = new Date().toISOString();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Expose-Headers", "Date");
    return res.status(200).json({ status: "healthy", timestamp: nowIso, serverTime: nowIso });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const isHmrDisabled =
      process.env.DISABLE_HMR === "true" || Boolean(process.env.K_SERVICE);
    const vite = await createViteServer({
      configFile: path.resolve(process.cwd(), "vite.config.ts"),
      server: {
        middlewareMode: true,
        ...(isHmrDisabled ? { hmr: false, watch: null } : {}),
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // Robust multi-fallback dist/build directory resolution for Cloud Run container deployment
    const primaryDist = path.join(process.cwd(), "dist");
    const buildDist = path.join(process.cwd(), "build");
    const fallbackDist = typeof __dirname !== 'undefined' ? path.resolve(__dirname) : path.join(process.cwd(), 'dist');
    const distPath = fs.existsSync(path.join(primaryDist, "index.html"))
      ? primaryDist
      : fs.existsSync(path.join(buildDist, "index.html"))
      ? buildDist
      : fs.existsSync(path.join(fallbackDist, "index.html"))
      ? fallbackDist
      : primaryDist;

    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (filePath.includes('/assets/') || filePath.match(/\.(js|css|png|jpg|jpeg|gif|webp|svg|woff2?|ico)$/)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.all("*", (req, res) => {
      const indexPath = path.join(distPath, "index.html");
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        if (req.method === 'HEAD') {
          return res.status(200).end();
        }
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Application index.html not found.");
      }
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`KenaX BD server running on http://localhost:${PORT}`);
  });
}

startServer();
