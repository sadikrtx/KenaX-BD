// Soft Web Audio chime played when a new order arrives live in Admin Panel
// Controlled by `settings.orderSecuritySettings.newOrderSoundEnabled` (default ON).

let audioCtxRef: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtxRef) {
    try {
      audioCtxRef = new Ctx();
    } catch {
      return null;
    }
  }
  return audioCtxRef;
}

export function playNewOrderSoftChime(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    // Gentle two-note warm chime (C6 -> E6)
    playTone(1046.5, 0, 0.22, 0.08);
    playTone(1318.5, 0.14, 0.3, 0.075);
  } catch {
    // Browser autoplay policies may silently prevent audio before interaction
  }
}
