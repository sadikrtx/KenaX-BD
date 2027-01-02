import type { ReplyKeyPoolEntry, ReplyKeyPoolSlot } from '../types';
import type { AiProviderKeyStatus } from './chatBotApiClient';

export const EXTRA_REPLY_KEY_POOL_SLOTS: readonly ReplyKeyPoolSlot[] = [
  'replyPool1',
  'replyPool2',
  'replyPool3',
  'replyPool4',
  'replyPool5',
  'replyPool6',
  'replyPool7',
  'replyPool8',
  'replyPool9',
  'replyPool10',
] as const;

export const ALLOWED_REPLY_KEY_POOL_SLOTS: ReadonlySet<string> = new Set<string>([
  'gemini',
  'kenax_default',
  ...EXTRA_REPLY_KEY_POOL_SLOTS,
]);

export const DEFAULT_REPLY_KEY_MODEL = 'gemini-4-hydrogen';

export const REPLY_KEY_POOL_NOTE_BN =
  'একই Google project-এর সব key একই কোটা ভাগ করে — আলাদা project/account-এর key দিলে আলাদা কোটা পাবেন। কোটা প্রতিদিন দুপুর ২টায় (শীতে) / ১টায় (গরমে) reset হয়।';

export function isReplyPoolExtraSlot(slot: string): boolean {
  return EXTRA_REPLY_KEY_POOL_SLOTS.includes(slot as ReplyKeyPoolSlot);
}

export function isExistingEnginePoolSlot(slot: string): boolean {
  return slot === 'gemini' || slot === 'kenax_default';
}

export function defaultLabelForSlot(slot: ReplyKeyPoolSlot): string {
  if (slot === 'gemini') return 'Google Gemini';
  if (slot === 'kenax_default') return 'KenaX Built-in';
  const num = slot.replace('replyPool', '');
  return `Key ${num || ''}`.trim();
}

export function allocateNextReplyPoolSlot(
  currentPool: ReplyKeyPoolEntry[],
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>
): ReplyKeyPoolSlot | null {
  const usedInPool = new Set(currentPool.map((e) => e.slot));
  for (const slot of EXTRA_REPLY_KEY_POOL_SLOTS) {
    if (usedInPool.has(slot)) continue;
    const ks = aiKeyStatuses?.[slot];
    // Prefer a completely unused slot so we never accidentally overwrite an unlinked server key
    if (!ks?.configured && !ks?.hasKey) return slot;
  }
  for (const slot of EXTRA_REPLY_KEY_POOL_SLOTS) {
    if (!usedInPool.has(slot)) return slot;
  }
  return null;
}

/**
 * Normalizes a persisted replyKeyPool array:
 * - Strictly excludes photoVision and xadik_ai
 * - Deduplicates by slot preserving priority order
 * - Sanitizes labels and enabled booleans (never keeps raw secret fields)
 */
export function normalizeReplyKeyPool(raw: unknown): ReplyKeyPoolEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ReplyKeyPoolEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const slot = String(rec.slot || rec.id || '').trim();
    if (!ALLOWED_REPLY_KEY_POOL_SLOTS.has(slot)) continue;
    if (slot.toLowerCase() === 'photovision' || slot.toLowerCase().includes('xadik')) continue;
    if (seen.has(slot)) continue;
    seen.add(slot);
    const typedSlot = slot as ReplyKeyPoolSlot;
    const cleanLabel = String(rec.label || '').trim().slice(0, 60) || defaultLabelForSlot(typedSlot);
    out.push({
      id: typedSlot,
      slot: typedSlot,
      label: cleanLabel,
      enabled: rec.enabled !== false,
      model:
        typeof rec.model === 'string' && rec.model.trim()
          ? rec.model.trim().slice(0, 80)
          : DEFAULT_REPLY_KEY_MODEL,
      ...(typeof rec.createdAt === 'string' && rec.createdAt ? { createdAt: rec.createdAt } : {}),
      ...(typeof rec.updatedAt === 'string' && rec.updatedAt ? { updatedAt: rec.updatedAt } : {}),
    });
  }
  return out;
}

/**
 * Resolves the pool to display & edit:
 * - If siteSettings.replyKeyPool was never initialized (undefined/null), auto-seeds
 *   existing saved Gemini, Built-in, and any configured replyPool1..10 slots without re-entering.
 * - If siteSettings.replyKeyPool was explicitly saved as an array (even empty), honors it
 *   and still surfaces any newly-discovered replyPool1..10 slots that already hold a server key.
 */
export function resolveReplyKeyPool(
  savedPool: unknown,
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>
): ReplyKeyPoolEntry[] {
  const isInitialized = Array.isArray(savedPool);
  const base = normalizeReplyKeyPool(savedPool);
  const existingSlots = new Set(base.map((e) => e.slot));

  const hasSlotKey = (slot: ReplyKeyPoolSlot): boolean => {
    const ks = aiKeyStatuses?.[slot];
    return Boolean(ks?.configured || ks?.hasKey);
  };

  if (!isInitialized) {
    if (hasSlotKey('gemini') && !existingSlots.has('gemini')) {
      base.push({
        id: 'gemini',
        slot: 'gemini',
        label: defaultLabelForSlot('gemini'),
        enabled: true,
        model: DEFAULT_REPLY_KEY_MODEL,
        ...(aiKeyStatuses?.gemini?.updatedAt ? { updatedAt: aiKeyStatuses.gemini.updatedAt } : {}),
      });
      existingSlots.add('gemini');
    }
    if (hasSlotKey('kenax_default') && !existingSlots.has('kenax_default')) {
      base.push({
        id: 'kenax_default',
        slot: 'kenax_default',
        label: defaultLabelForSlot('kenax_default'),
        enabled: true,
        model: DEFAULT_REPLY_KEY_MODEL,
        ...(aiKeyStatuses?.kenax_default?.updatedAt
          ? { updatedAt: aiKeyStatuses.kenax_default.updatedAt }
          : {}),
      });
      existingSlots.add('kenax_default');
    }
  }

  // Always surface any extra replyPoolN slot that has a saved key on server even if metadata lagged
  for (const slot of EXTRA_REPLY_KEY_POOL_SLOTS) {
    if (!existingSlots.has(slot) && hasSlotKey(slot)) {
      base.push({
        id: slot,
        slot,
        label: defaultLabelForSlot(slot),
        enabled: true,
        model: DEFAULT_REPLY_KEY_MODEL,
        ...(aiKeyStatuses?.[slot]?.updatedAt ? { updatedAt: aiKeyStatuses[slot].updatedAt } : {}),
      });
      existingSlots.add(slot);
    }
  }

  return base;
}

export type ReplyKeyRuntimeStatus = 'active' | 'waiting' | 'quota_exhausted' | 'off' | 'missing';

export interface ReplyKeyPoolItemStatus {
  status: ReplyKeyRuntimeStatus;
  labelBn: string;
  cooldownRemainingMs: number;
  hasKey: boolean;
  maskedKey: string;
}

export function isSlotQuotaExhausted(
  slot: ReplyKeyPoolSlot,
  keyStatus?: AiProviderKeyStatus,
  cooldownsMap?: Record<string, number | string>,
  nowMs = Date.now()
): { exhausted: boolean; remainingMs: number } {
  const candidates: Array<number | string | null | undefined> = [
    cooldownsMap?.[slot],
    keyStatus?.cooldownUntil,
    keyStatus?.quotaCooldownUntil,
  ];
  let maxRemaining = 0;
  for (const raw of candidates) {
    if (raw === null || raw === undefined || raw === '') continue;
    const ms = typeof raw === 'number' ? raw : new Date(raw).getTime();
    if (Number.isFinite(ms) && ms > nowMs) {
      maxRemaining = Math.max(maxRemaining, ms - nowMs);
    }
  }
  const exhausted = Boolean(keyStatus?.quotaExhausted || maxRemaining > 0);
  return { exhausted, remainingMs: maxRemaining };
}

export function computeReplyKeyPoolStatuses(
  pool: ReplyKeyPoolEntry[],
  aiKeyStatuses?: Record<string, AiProviderKeyStatus>,
  cooldownsMap?: Record<string, number | string>,
  nowMs = Date.now()
): Record<string, ReplyKeyPoolItemStatus> {
  const result: Record<string, ReplyKeyPoolItemStatus> = {};
  let activeAssigned = false;

  for (const entry of pool) {
    const ks = aiKeyStatuses?.[entry.slot];
    const hasKey = Boolean(ks?.configured || ks?.hasKey);
    const maskedKey = String(ks?.maskedKey || '').trim();
    const { exhausted, remainingMs } = isSlotQuotaExhausted(entry.slot, ks, cooldownsMap, nowMs);

    if (!entry.enabled) {
      result[entry.id] = {
        status: 'off',
        labelBn: 'বন্ধ',
        cooldownRemainingMs: remainingMs,
        hasKey,
        maskedKey,
      };
      continue;
    }

    if (!hasKey) {
      result[entry.id] = {
        status: 'missing',
        labelBn: 'কী নেই',
        cooldownRemainingMs: 0,
        hasKey: false,
        maskedKey: '',
      };
      continue;
    }

    if (exhausted) {
      result[entry.id] = {
        status: 'quota_exhausted',
        labelBn: 'কোটা শেষ',
        cooldownRemainingMs: remainingMs,
        hasKey,
        maskedKey,
      };
      continue;
    }

    if (!activeAssigned) {
      activeAssigned = true;
      result[entry.id] = {
        status: 'active',
        labelBn: 'সক্রিয়',
        cooldownRemainingMs: 0,
        hasKey,
        maskedKey,
      };
    } else {
      result[entry.id] = {
        status: 'waiting',
        labelBn: 'অপেক্ষমাণ',
        cooldownRemainingMs: 0,
        hasKey,
        maskedKey,
      };
    }
  }

  return result;
}

export function movePoolEntry(
  pool: ReplyKeyPoolEntry[],
  fromIndex: number,
  toIndex: number
): ReplyKeyPoolEntry[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= pool.length ||
    toIndex >= pool.length ||
    fromIndex === toIndex
  ) {
    return pool;
  }
  const next = [...pool];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}
