import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  type OrderProtectionAction,
  type OrderProtectionDeviceLink,
  type OrderProtectionInvalidSignal,
  type OrderProtectionOverride,
  type OrderProtectionRule,
  type OrderProtectionSettings,
  type OrderProtectionState,
  DEFAULT_ORDER_PROTECTION_SETTINGS,
  DEFAULT_ORDER_PROTECTION_TEXTS,
  buildStarterOrderProtectionRules,
  createEmptyOrderProtectionState,
  normalizeProtectionPhone,
} from '../utils/orderProtectionEngine.ts';

const SERVER_STORE_DIR = path.join(process.cwd(), 'data');

function getProtectionFilePath(isEnvPreview?: boolean): string {
  return path.join(
    SERVER_STORE_DIR,
    isEnvPreview ? 'preview_server_order_protection.json' : 'server_order_protection.json'
  );
}

function ensureStoreDir() {
  if (!fs.existsSync(SERVER_STORE_DIR)) {
    fs.mkdirSync(SERVER_STORE_DIR, { recursive: true });
  }
}

export function computeServerDeviceHash(clientIp: string, userAgent: string): string {
  const cleanIp = String(clientIp || '').trim().toLowerCase();
  const cleanUa = String(userAgent || '').trim().toLowerCase().slice(0, 240);
  if (!cleanIp && !cleanUa) return '';
  return (
    'dh_' +
    crypto
      .createHash('sha256')
      .update(`${cleanIp}|${cleanUa}`)
      .digest('hex')
      .slice(0, 24)
  );
}

export function readOrderProtectionState(isEnvPreview?: boolean): OrderProtectionState {
  try {
    ensureStoreDir();
    const filePath = getProtectionFilePath(isEnvPreview);
    if (!fs.existsSync(filePath)) {
      const initial = createEmptyOrderProtectionState();
      return writeOrderProtectionState(initial, isEnvPreview);
    }
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    const parsedRules = Array.isArray(parsed?.rules) ? parsed.rules : [];
    const shouldSeedStarter = parsed?.starterRulesSeeded !== true && parsedRules.length === 0;
    const state: OrderProtectionState = {
      rules: shouldSeedStarter ? buildStarterOrderProtectionRules() : parsedRules,
      starterRulesSeeded: true,
      settings: {
        strikeExpiryDays: Math.max(
          1,
          Number(parsed?.settings?.strikeExpiryDays || DEFAULT_ORDER_PROTECTION_SETTINGS.strikeExpiryDays)
        ),
        invalidAttemptWindowMinutes: Math.max(
          5,
          Number(
            parsed?.settings?.invalidAttemptWindowMinutes ||
              DEFAULT_ORDER_PROTECTION_SETTINGS.invalidAttemptWindowMinutes
          )
        ),
      },
      overrides:
        parsed?.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
      invalidSignals: Array.isArray(parsed?.invalidSignals) ? parsed.invalidSignals : [],
      deviceLinks:
        parsed?.deviceLinks && typeof parsed.deviceLinks === 'object'
          ? parsed.deviceLinks
          : {},
      updatedAt: parsed?.updatedAt || new Date().toISOString(),
    };
    if (shouldSeedStarter || parsed?.starterRulesSeeded !== true) {
      return writeOrderProtectionState(state, isEnvPreview);
    }
    return state;
  } catch (err) {
    console.error('[orderProtectionStore] Failed to read state:', err);
    return createEmptyOrderProtectionState();
  }
}

export function writeOrderProtectionState(
  state: OrderProtectionState,
  isEnvPreview?: boolean
): OrderProtectionState {
  ensureStoreDir();
  const filePath = getProtectionFilePath(isEnvPreview);
  const next: OrderProtectionState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };
  // Trim very old invalid signals (> 365 days or > 2000 entries) to keep file light
  const cutoff = Date.now() - 365 * 24 * 60 * 60 * 1000;
  if (next.invalidSignals.length > 1500) {
    next.invalidSignals = next.invalidSignals
      .filter((s) => (Date.parse(s.createdAt) || 0) >= cutoff)
      .slice(-1500);
  }
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
  return next;
}

export function upsertOrderProtectionRule(
  ruleInput: Partial<OrderProtectionRule>,
  isEnvPreview?: boolean
): { state: OrderProtectionState; rule: OrderProtectionRule; isNew: boolean } {
  const state = readOrderProtectionState(isEnvPreview);
  const now = new Date().toISOString();
  const action: OrderProtectionAction =
    ruleInput.action === 'warning_popup' ||
    ruleInput.action === 'advance_delivery' ||
    ruleInput.action === 'advance_full' ||
    ruleInput.action === 'block_order'
      ? ruleInput.action
      : 'warning_popup';

  const defaults = DEFAULT_ORDER_PROTECTION_TEXTS[action];
  const validEvents = Array.isArray(ruleInput.strikeEvents)
    ? ruleInput.strikeEvents.filter(
        (e): e is OrderProtectionRule['strikeEvents'][number] =>
          e === 'failed_order' ||
          e === 'invalid_attempts' ||
          e === 'fraud_history' ||
          e === 'same_ip_velocity' ||
          e === 'same_phone_velocity' ||
          e === 'gibberish_pattern'
      )
    : [];

  const existingIdx = ruleInput.id
    ? state.rules.findIndex((r) => r.id === ruleInput.id)
    : -1;

  const isNew = existingIdx < 0;
  const existing = existingIdx >= 0 ? state.rules[existingIdx] : null;
  const parsedWindowHours =
    ruleInput.windowHours !== undefined && ruleInput.windowHours !== null
      ? Math.max(1, Math.min(720, Math.round(Number(ruleInput.windowHours) || 0)))
      : undefined;

  const savedRule: OrderProtectionRule = {
    id:
      existing?.id ||
      (ruleInput.id && String(ruleInput.id).trim()) ||
      `opr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: String(ruleInput.name || '').trim() || 'নতুন সুরক্ষা নিয়ম',
    enabled: ruleInput.enabled !== false,
    strikeEvents: validEvents.length > 0 ? Array.from(new Set(validEvents)) : ['failed_order'],
    strikeThreshold: Math.max(1, Math.min(50, Math.round(Number(ruleInput.strikeThreshold || 1)))),
    windowDays: Math.max(1, Math.min(365, Math.round(Number(ruleInput.windowDays || 30)))),
    ...(parsedWindowHours ? { windowHours: parsedWindowHours } : {}),
    fraudReturnRateThreshold: Math.max(
      1,
      Math.min(100, Math.round(Number(ruleInput.fraudReturnRateThreshold ?? 40)))
    ),
    action,
    popupTitle: String(ruleInput.popupTitle || '').trim() || defaults.title,
    popupMessage: String(ruleInput.popupMessage || '').trim() || defaults.message,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    state.rules[existingIdx] = savedRule;
  } else {
    state.rules.push(savedRule);
  }

  const nextState = writeOrderProtectionState(state, isEnvPreview);
  return { state: nextState, rule: savedRule, isNew };
}

export function deleteOrderProtectionRule(
  ruleId: string,
  isEnvPreview?: boolean
): { state: OrderProtectionState; deleted: OrderProtectionRule | null } {
  const state = readOrderProtectionState(isEnvPreview);
  const idx = state.rules.findIndex((r) => r.id === ruleId);
  if (idx < 0) {
    return { state, deleted: null };
  }
  const [deleted] = state.rules.splice(idx, 1);
  const nextState = writeOrderProtectionState(state, isEnvPreview);
  return { state: nextState, deleted };
}

export function updateOrderProtectionSettings(
  patch: Partial<OrderProtectionSettings>,
  isEnvPreview?: boolean
): OrderProtectionState {
  const state = readOrderProtectionState(isEnvPreview);
  state.settings = {
    strikeExpiryDays: Math.max(
      1,
      Math.min(365, Math.round(Number(patch.strikeExpiryDays ?? state.settings.strikeExpiryDays ?? 90)))
    ),
    invalidAttemptWindowMinutes: Math.max(
      5,
      Math.min(
        1440,
        Math.round(
          Number(
            patch.invalidAttemptWindowMinutes ??
              state.settings.invalidAttemptWindowMinutes ??
              60
          )
        )
      )
    ),
  };
  return writeOrderProtectionState(state, isEnvPreview);
}

export function forgiveCustomerPhone(
  rawPhone: string,
  actorName: string,
  isEnvPreview?: boolean
): { state: OrderProtectionState; phone: string; override: OrderProtectionOverride } {
  const state = readOrderProtectionState(isEnvPreview);
  const phone = normalizeProtectionPhone(rawPhone);
  const now = new Date().toISOString();
  const prev = state.overrides[phone];
  const nextOverride: OrderProtectionOverride = {
    ...(prev || { phone }),
    phone,
    forgivenAt: now,
    forgivenBy: actorName || 'Admin',
    manualAction: null,
    manualReason: undefined,
    updatedAt: now,
  };
  state.overrides[phone] = nextOverride;

  // Also clear device links pointing to this phone so linked device does not keep old restriction
  for (const [deviceKey, link] of Object.entries(state.deviceLinks)) {
    if (!link || !Array.isArray(link.phones)) continue;
    if (link.phones.includes(phone)) {
      const remaining = link.phones.filter((p) => p !== phone);
      if (remaining.length === 0) {
        delete state.deviceLinks[deviceKey];
      } else {
        state.deviceLinks[deviceKey] = {
          ...link,
          phones: remaining,
        };
      }
    }
  }

  // Also clear invalidSignals belonging directly to this phone
  state.invalidSignals = state.invalidSignals.filter(
    (s) => normalizeProtectionPhone(s.phone) !== phone
  );

  const nextState = writeOrderProtectionState(state, isEnvPreview);
  return { state: nextState, phone, override: nextOverride };
}

export function setCustomerWhitelist(
  rawPhone: string,
  whitelisted: boolean,
  actorName: string,
  isEnvPreview?: boolean
): { state: OrderProtectionState; phone: string; override: OrderProtectionOverride } {
  const state = readOrderProtectionState(isEnvPreview);
  const phone = normalizeProtectionPhone(rawPhone);
  const now = new Date().toISOString();
  const prev = state.overrides[phone];
  const nextOverride: OrderProtectionOverride = {
    ...(prev || { phone }),
    phone,
    whitelisted,
    whitelistedAt: whitelisted ? now : undefined,
    whitelistedBy: whitelisted ? actorName || 'Admin' : undefined,
    ...(whitelisted ? { manualAction: null, manualReason: undefined } : {}),
    updatedAt: now,
  };
  state.overrides[phone] = nextOverride;
  const nextState = writeOrderProtectionState(state, isEnvPreview);
  return { state: nextState, phone, override: nextOverride };
}

export function setManualCustomerRestriction(
  rawPhone: string,
  action: OrderProtectionAction | null,
  reason: string,
  actorName: string,
  isEnvPreview?: boolean
): { state: OrderProtectionState; phone: string; override: OrderProtectionOverride } {
  const state = readOrderProtectionState(isEnvPreview);
  const phone = normalizeProtectionPhone(rawPhone);
  const now = new Date().toISOString();
  const prev = state.overrides[phone];
  const nextOverride: OrderProtectionOverride = {
    ...(prev || { phone }),
    phone,
    manualAction: action,
    manualReason: action ? String(reason || '').trim() || undefined : undefined,
    manualSetAt: action ? now : undefined,
    manualSetBy: action ? actorName || 'Admin' : undefined,
    // If explicitly manually restricting, turn off whitelist for that number
    ...(action ? { whitelisted: false } : {}),
    updatedAt: now,
  };
  state.overrides[phone] = nextOverride;
  const nextState = writeOrderProtectionState(state, isEnvPreview);
  return { state: nextState, phone, override: nextOverride };
}

export function recordInvalidAttemptSignal(
  params: {
    phone?: string;
    rawPhone?: string;
    deviceId?: string;
    deviceHash?: string;
    reason: 'invalid_phone' | 'invalid_address' | 'both';
  },
  isEnvPreview?: boolean
): { state: OrderProtectionState; signal: OrderProtectionInvalidSignal } {
  const state = readOrderProtectionState(isEnvPreview);
  const normPhone = normalizeProtectionPhone(params.phone || params.rawPhone);
  const now = new Date().toISOString();
  const signal: OrderProtectionInvalidSignal = {
    id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    phone: normPhone || undefined,
    rawPhone: params.rawPhone ? String(params.rawPhone).slice(0, 32) : undefined,
    deviceId: params.deviceId ? String(params.deviceId).slice(0, 80) : undefined,
    deviceHash: params.deviceHash ? String(params.deviceHash).slice(0, 80) : undefined,
    reason: params.reason,
    createdAt: now,
  };
  state.invalidSignals.push(signal);

  if (normPhone && /^01[3-9]\d{8}$/.test(normPhone)) {
    linkPhoneAndDeviceInState(state, normPhone, [params.deviceId || '', params.deviceHash || '']);
  }

  const nextState = writeOrderProtectionState(state, isEnvPreview);
  return { state: nextState, signal };
}

function linkPhoneAndDeviceInState(
  state: OrderProtectionState,
  normPhone: string,
  deviceKeys: string[]
) {
  if (!normPhone) return;
  const now = new Date().toISOString();
  for (const key of deviceKeys) {
    const cleanKey = String(key || '').trim();
    if (!cleanKey) continue;
    const existing: OrderProtectionDeviceLink = state.deviceLinks[cleanKey] || {
      deviceKey: cleanKey,
      phones: [],
      lastSeenAt: now,
    };
    if (!existing.phones.includes(normPhone)) {
      existing.phones.push(normPhone);
      if (existing.phones.length > 20) {
        existing.phones = existing.phones.slice(-20);
      }
    }
    existing.lastSeenAt = now;
    state.deviceLinks[cleanKey] = existing;
  }
}

export function linkPhoneAndDevice(
  rawPhone: string,
  deviceKeys: string[],
  isEnvPreview?: boolean
): void {
  const normPhone = normalizeProtectionPhone(rawPhone);
  const validKeys = deviceKeys.map((k) => String(k || '').trim()).filter(Boolean);
  if (!normPhone || validKeys.length === 0) return;
  const state = readOrderProtectionState(isEnvPreview);
  linkPhoneAndDeviceInState(state, normPhone, validKeys);
  writeOrderProtectionState(state, isEnvPreview);
}
