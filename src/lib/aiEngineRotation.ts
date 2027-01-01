import type {
  AiBrainConfig,
  AiRotationEngineKey,
  EngineEnabledMap,
} from '../types';

export const ROTATION_ENGINE_ORDER: readonly AiRotationEngineKey[] = [
  'xadik',
  'gemini',
  'builtin',
] as const;

export const DEFAULT_ENGINE_ENABLED: EngineEnabledMap = {
  xadik: true,
  gemini: true,
  builtin: true,
};

export const LAST_ENGINE_GUARD_MESSAGE_BN = 'কমপক্ষে একটি ইঞ্জিন চালু রাখুন';
export const QUOTA_ROTATION_HELPER_BN =
  'একটির কোটা শেষ হলে পরের চালু ইঞ্জিন উত্তর দেবে; কোটা ফিরলে আগেরটিতে ফিরে যাবে।';

export interface RotationEngineMeta {
  rotationKey: AiRotationEngineKey;
  registryKey: 'xadik_ai' | 'gemini' | 'kenax';
  frontendKey: 'xadik_ai' | 'gemini' | 'kenax_default';
  brainId: string;
  displayName: string;
}

export const ROTATION_ENGINE_META: Record<AiRotationEngineKey, RotationEngineMeta> = {
  xadik: {
    rotationKey: 'xadik',
    registryKey: 'xadik_ai',
    frontendKey: 'xadik_ai',
    brainId: 'brain-xadik-ai',
    displayName: 'XADIK AI',
  },
  gemini: {
    rotationKey: 'gemini',
    registryKey: 'gemini',
    frontendKey: 'gemini',
    brainId: 'brain-gemini',
    displayName: 'Google Gemini',
  },
  builtin: {
    rotationKey: 'builtin',
    registryKey: 'kenax',
    frontendKey: 'kenax_default',
    brainId: 'brain-kenax-default',
    displayName: 'KenaX Built-in',
  },
};

export function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);
}

export function getRotationKeyForEngine(
  rawProviderOrBrainId?: string | null
): AiRotationEngineKey | null {
  const s = String(rawProviderOrBrainId || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'xadik' || s.includes('xadik')) return 'xadik';
  if (s === 'builtin' || s.includes('kenax') || s.includes('built-in')) return 'builtin';
  if (s === 'gemini' || s === 'brain-gemini' || s === 'gemini_api' || s === 'ai-setup-gemini') {
    return 'gemini';
  }
  return null;
}

export function normalizeEngineEnabled(
  raw?: Partial<EngineEnabledMap> | Record<string, unknown> | null
): EngineEnabledMap {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_ENGINE_ENABLED };
  }
  const obj = raw as Record<string, unknown>;
  const readBool = (keys: string[], fallback = true): boolean => {
    for (const k of keys) {
      if (typeof obj[k] === 'boolean') {
        return obj[k] as boolean;
      }
    }
    return fallback;
  };
  return {
    xadik: readBool(['xadik', 'xadik_ai', 'brain-xadik-ai'], true),
    gemini: readBool(['gemini', 'brain-gemini'], true),
    builtin: readBool(['builtin', 'kenax', 'kenax_default', 'brain-kenax-default'], true),
  };
}

export function canToggleEngineEnabled(
  current: EngineEnabledMap,
  targetKey: AiRotationEngineKey,
  nextValue: boolean,
  options?: { isGlobalOffMode?: boolean }
): { allowed: boolean; message?: string } {
  if (nextValue) {
    return { allowed: true };
  }
  if (options?.isGlobalOffMode) {
    return { allowed: true };
  }
  const normalized = normalizeEngineEnabled(current);
  const candidate: EngineEnabledMap = {
    ...normalized,
    [targetKey]: false,
  };
  const remainingOn = ROTATION_ENGINE_ORDER.filter((k) => candidate[k]).length;
  if (remainingOn === 0) {
    return {
      allowed: false,
      message: LAST_ENGINE_GUARD_MESSAGE_BN,
    };
  }
  return { allowed: true };
}

export interface TruthfulKeyStatusInput {
  configured?: boolean;
  connected?: boolean;
  hasKey?: boolean;
  keyStatus?: string;
  maskedKey?: string;
  cooldownUntil?: number | string | null;
  quotaCooldownUntil?: number | string | null;
  quotaExhausted?: boolean;
}

export function isEngineTruthfullyConnected(
  specKey: string,
  opts: {
    brain?: Partial<AiBrainConfig> | null;
    keyStatus?: TruthfulKeyStatusInput | null;
    xadikSnapConnected?: boolean;
  }
): boolean {
  if (specKey === 'off') return true;

  const { brain, keyStatus, xadikSnapConnected } = opts;

  if (specKey === 'xadik_ai') {
    return Boolean(
      brain?.isConnected ||
        keyStatus?.connected ||
        (keyStatus?.configured && keyStatus?.keyStatus === 'connected') ||
        xadikSnapConnected
    );
  }

  const masked = String(brain?.maskedKey || keyStatus?.maskedKey || '').trim();
  const isPlaceholderBuiltin = masked === 'Built-in KenaX engine';

  if (brain?.hasKey === true || keyStatus?.hasKey === true) {
    return true;
  }
  if (keyStatus?.configured === true && !isPlaceholderBuiltin) {
    return true;
  }
  if (brain?.configured === true && !isPlaceholderBuiltin && !brain?.isBuiltIn) {
    return true;
  }
  return false;
}

export function parseCooldownUntilMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw > 1e9 ? raw * 1000 : 0;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const asNum = Number(raw);
    if (Number.isFinite(asNum) && asNum > 0) {
      return asNum > 1e12 ? asNum : asNum * 1000;
    }
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return 0;
}

export function resolveEngineCooldownRemainingMs(
  specKey: string,
  opts: {
    brain?: Partial<AiBrainConfig> | null;
    keyStatus?: TruthfulKeyStatusInput | null;
    cooldownsMap?: Record<string, number | string> | null;
    nowMs?: number;
  }
): number {
  const now = opts.nowMs ?? Date.now();
  const candidates: unknown[] = [
    opts.brain?.cooldownUntil,
    opts.brain?.quotaCooldownUntil,
    opts.keyStatus?.cooldownUntil,
    opts.keyStatus?.quotaCooldownUntil,
  ];
  if (opts.cooldownsMap && typeof opts.cooldownsMap === 'object') {
    const aliases =
      specKey === 'xadik_ai'
        ? ['xadik_ai', 'xadik', 'brain-xadik-ai']
        : specKey === 'gemini'
          ? ['gemini', 'brain-gemini']
          : specKey === 'kenax'
            ? ['kenax', 'kenax_default', 'builtin', 'brain-kenax-default']
            : [specKey];
    for (const k of aliases) {
      if (k in opts.cooldownsMap) {
        candidates.push(opts.cooldownsMap[k]);
      }
    }
  }

  let maxRemaining = 0;
  for (const cand of candidates) {
    const until = parseCooldownUntilMs(cand);
    if (until > now) {
      maxRemaining = Math.max(maxRemaining, until - now);
    }
  }
  return maxRemaining;
}

export function formatCooldownRemainingBn(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
  if (remainingMs >= 60_000) {
    return `${toBnDigits(Math.ceil(remainingMs / 60_000))} মিনিট`;
  }
  return `${toBnDigits(Math.max(1, Math.ceil(remainingMs / 1000)))} সেকেন্ড`;
}

export interface RotationCandidateEngine {
  registryKey: string;
  brainId: string;
  isConnected: boolean;
  isOff?: boolean;
  cooldownRemainingMs?: number;
  quotaExhausted?: boolean;
}

/**
 * Resolves the single engine that is currently answering ("সক্রিয়").
 * - If global OFF mode is active -> 'off'
 * - If an external non-rotation engine (openai/grok/claude/custom) is explicitly active and connected -> that engine
 * - Otherwise walks ROTATION_ENGINE_ORDER (xadik -> gemini -> builtin) and selects the first engine
 *   that is enabled (চালু), truthfully connected, and NOT in active quota cooldown.
 * - Returns null if no engine is eligible (never falsely marks a disconnected engine as active).
 */
export function resolveEffectiveActiveEngineKey(params: {
  engines: RotationCandidateEngine[];
  engineEnabled: EngineEnabledMap;
  isGlobalOffMode?: boolean;
  preferredActiveKey?: string | null;
}): string | null {
  const { engines, engineEnabled, isGlobalOffMode = false, preferredActiveKey } = params;
  if (isGlobalOffMode || preferredActiveKey === 'off') {
    return 'off';
  }

  const normalized = normalizeEngineEnabled(engineEnabled);

  if (preferredActiveKey && !getRotationKeyForEngine(preferredActiveKey)) {
    const explicit = engines.find(
      (e) => e.registryKey === preferredActiveKey && !e.isOff && e.isConnected
    );
    if (explicit) {
      return explicit.registryKey;
    }
  }

  const isCoolingDown = (e: RotationCandidateEngine) =>
    Boolean(e.quotaExhausted) || (e.cooldownRemainingMs ?? 0) > 0;

  // Pass 1: ON + connected + NOT in cooldown
  for (const rotKey of ROTATION_ENGINE_ORDER) {
    if (!normalized[rotKey]) continue;
    const meta = ROTATION_ENGINE_META[rotKey];
    const match = engines.find((e) => e.registryKey === meta.registryKey);
    if (match && match.isConnected && !isCoolingDown(match)) {
      return match.registryKey;
    }
  }

  // Pass 2: if all connected ON engines are cooling down, still identify first connected ON engine
  for (const rotKey of ROTATION_ENGINE_ORDER) {
    if (!normalized[rotKey]) continue;
    const meta = ROTATION_ENGINE_META[rotKey];
    const match = engines.find((e) => e.registryKey === meta.registryKey);
    if (match && match.isConnected) {
      return match.registryKey;
    }
  }

  return null;
}
