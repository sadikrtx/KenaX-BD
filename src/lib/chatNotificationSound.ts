// Crisp Messenger-style double-tone Web Audio notification + per-staff/customer preference storage

let sharedAudioCtx: AudioContext | null = null;
let audioUnlockInstalled = false;
let lastPlayedAtMs = 0;

const STAFF_SOUND_KEY_PREFIX = 'kenax_staff_chat_sound_v1';
const CUSTOMER_SOUND_KEY = 'kenax_customer_chat_sound_v1';
export const STAFF_SOUND_UPDATED_EVENT = 'kenax-staff-chat-sound-updated';

function getAudioContextConstructor(): (typeof AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function getOrCreateAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return sharedAudioCtx;
}

function unlockAudioContext(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // Ignore browser autoplay policy error before user gesture
    });
  }
}

export function installChatAudioUnlock(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (audioUnlockInstalled) return () => {};
  audioUnlockInstalled = true;

  const handler = () => {
    unlockAudioContext();
    if (sharedAudioCtx && sharedAudioCtx.state === 'running') {
      cleanup();
    }
  };

  const cleanup = () => {
    window.removeEventListener('pointerdown', handler, true);
    window.removeEventListener('keydown', handler, true);
    window.removeEventListener('touchstart', handler, true);
    window.removeEventListener('click', handler, true);
  };

  window.addEventListener('pointerdown', handler, { capture: true, passive: true });
  window.addEventListener('keydown', handler, { capture: true, passive: true });
  window.addEventListener('touchstart', handler, { capture: true, passive: true });
  window.addEventListener('click', handler, { capture: true, passive: true });

  return cleanup;
}

/**
 * Plays a clean, soft Messenger-like double pop chime via Web Audio API.
 * Enforces a short cooldown to prevent overlapping bursts.
 */
export function playMessengerNotificationSound(variant: 'admin' | 'customer' = 'admin'): void {
  if (typeof window === 'undefined') return;
  const nowMs = Date.now();
  if (nowMs - lastPlayedAtMs < 260) return;

  const ctx = getOrCreateAudioContext();
  if (!ctx) return;

  const triggerNotes = () => {
    try {
      lastPlayedAtMs = Date.now();
      const t0 = ctx.currentTime + 0.01;

      // Subtle, crisp two-note upward pop (Messenger-like)
      const notes =
        variant === 'admin'
          ? [
              { freq: 659.25, startOffset: 0, duration: 0.095, peak: 0.075 }, // E5
              { freq: 987.77, startOffset: 0.075, duration: 0.14, peak: 0.085 }, // B5
            ]
          : [
              { freq: 587.33, startOffset: 0, duration: 0.09, peak: 0.07 }, // D5
              { freq: 880.0, startOffset: 0.072, duration: 0.135, peak: 0.08 }, // A5
            ];

      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(note.freq, t0 + note.startOffset);
        // Very slight pitch glide on attack for rounded pop character
        osc.frequency.exponentialRampToValueAtTime(
          note.freq * 1.03,
          t0 + note.startOffset + 0.03
        );

        gain.gain.setValueAtTime(0.0001, t0 + note.startOffset);
        gain.gain.exponentialRampToValueAtTime(note.peak, t0 + note.startOffset + 0.014);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.startOffset + note.duration);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0 + note.startOffset);
        osc.stop(t0 + note.startOffset + note.duration + 0.01);
      }
    } catch {
      // Non-blocking sound failure
    }
  };

  if (ctx.state === 'suspended') {
    ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') {
          triggerNotes();
        }
      })
      .catch(() => {
        // Browser hasn't had user gesture yet; ignore silently
      });
    return;
  }

  if (ctx.state === 'running') {
    triggerNotes();
  }
}

export function getStaffSoundPrefKey(staffIdOrEmail?: string | null): string {
  const raw = String(staffIdOrEmail || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_');
  return raw || 'default';
}

function buildStaffStorageKey(staffIdOrEmail?: string | null): string {
  return `${STAFF_SOUND_KEY_PREFIX}:${getStaffSoundPrefKey(staffIdOrEmail)}`;
}

export function getStaffChatSoundEnabled(staffIdOrEmail?: string | null): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(buildStaffStorageKey(staffIdOrEmail));
    if (val === 'false' || val === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setStaffChatSoundEnabled(
  staffIdOrEmail: string | null | undefined,
  enabled: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      buildStaffStorageKey(staffIdOrEmail),
      enabled ? 'true' : 'false'
    );
    window.dispatchEvent(
      new CustomEvent(STAFF_SOUND_UPDATED_EVENT, {
        detail: { key: getStaffSoundPrefKey(staffIdOrEmail), enabled: Boolean(enabled) },
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function subscribeStaffChatSoundPref(
  staffIdOrEmail: string | null | undefined,
  onChange: (enabled: boolean) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const targetKey = getStaffSoundPrefKey(staffIdOrEmail);
  const onCustom = (ev: Event) => {
    const detail = (ev as CustomEvent<{ key?: string; enabled?: boolean }>).detail;
    if (detail && detail.key === targetKey && typeof detail.enabled === 'boolean') {
      onChange(detail.enabled);
    }
  };
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === buildStaffStorageKey(staffIdOrEmail)) {
      onChange(ev.newValue !== 'false' && ev.newValue !== '0');
    }
  };
  window.addEventListener(STAFF_SOUND_UPDATED_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(STAFF_SOUND_UPDATED_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function getCustomerChatSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const val = window.localStorage.getItem(CUSTOMER_SOUND_KEY);
    if (val === 'false' || val === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setCustomerChatSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOMER_SOUND_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeSoundDedupeText(text: unknown): string {
  return String(text || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 240);
}

export function pruneSeenIdSet(set: Set<string>, maxSize = 600): void {
  if (set.size <= maxSize) return;
  const excess = set.size - Math.floor(maxSize * 0.75);
  let removed = 0;
  for (const key of set) {
    set.delete(key);
    removed += 1;
    if (removed >= excess) break;
  }
}
