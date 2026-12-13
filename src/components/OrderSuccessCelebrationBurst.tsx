import React, { useEffect, useRef, useState } from 'react';

export interface OrderSuccessCelebrationBurstProps {
  /** Anchor element (the check circle container) whose exact center is the burst origin */
  originRef: React.RefObject<HTMLElement | null>;
  /** Parent card container used to size the canvas strictly to the success card */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Reduced-motion preference: plays one gentle burst only, no loop */
  prefersReducedMotion: boolean;
  /** Unique key per order so a new order restarts cleanly from cycle 1 */
  triggerKey: string;
}

type SparkColor = 'gold' | 'teal' | 'ivory';
type SparkKind = 'streak' | 'dot' | 'star';

interface Particle {
  wave: number;
  kind: SparkKind;
  color: SparkColor;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  gravity: number;
  spawnAtMs: number;
  lifeMs: number;
  baseRadius: number;
  haloScale: number;
  twinkleFreq: number;
  twinklePhase: number;
  flashPeakProgress: number;
  starRotation: number;
  bright: boolean;
  hasEmberTail: boolean;
  spawned: boolean;
}

interface PulseRing {
  spawnAtMs: number;
  lifeMs: number;
  startRadius: number;
  endRadius: number;
  color: 'gold' | 'teal';
}

const BURST_DURATION_MS = 1820;
const REDUCED_MOTION_BURST_MS = 1450;
const PAUSE_BETWEEN_CYCLES_MS = 1200;

// 3 quick waves ~0.3s apart, 26 sparks each; last wave finishes right at ~1.8s
const WAVE_OFFSETS_MS = [0, 300, 600] as const;
const SPARKS_PER_WAVE = 26;

function createSeededRandom(seedInit: number) {
  let s = seedInit >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildBurstEntities(
  originX: number,
  originY: number,
  cardWidth: number,
  cardHeight: number,
  cycleIndex: number,
  reducedMotion: boolean
): { particles: Particle[]; rings: PulseRing[] } {
  const rand = createSeededRandom(cycleIndex * 7919 + 31337);
  const particles: Particle[] = [];
  const rings: PulseRing[] = [];

  // Spread stays roughly the width of the success card, never wider
  const maxHorizontalReach = Math.max(108, Math.min(cardWidth * 0.47, 272));
  const maxUpReach = Math.max(46, Math.min(originY - 8, 92));
  const maxDownReach = Math.max(88, Math.min(cardHeight - originY - 28, 152));

  if (reducedMotion) {
    // One gentle celebratory sparkle burst, softer motion, no loop
    const count = 24;
    for (let i = 0; i < count; i++) {
      const baseAngle = (i / count) * Math.PI * 2 + (rand() - 0.5) * 0.16;
      const reachFactor = 0.52 + rand() * 0.42;
      const cosA = Math.cos(baseAngle);
      const sinA = Math.sin(baseAngle);
      const startR = 30 + rand() * 8;
      const startX = originX + cosA * startR;
      const startY = originY + sinA * startR;

      const targetDx = cosA * (maxHorizontalReach * 0.78 * reachFactor - startR);
      const vReach = sinA < 0 ? maxUpReach : maxDownReach * 0.76;
      const targetDy = sinA * Math.max(18, vReach * reachFactor - startR * 0.6);

      const colorRoll = i % 10;
      const color: SparkColor =
        colorRoll === 2 || colorRoll === 7 ? 'teal' : colorRoll === 4 ? 'ivory' : 'gold';
      const kind: SparkKind = i % 6 === 0 ? 'star' : 'dot';

      const drag = 2.4;
      const lifeMs = 1120 + rand() * 260;
      const travelFactor = (1 - Math.exp(-drag * (lifeMs / 1000))) / drag;

      particles.push({
        wave: 0,
        kind,
        color,
        x: startX,
        y: startY,
        vx: targetDx / Math.max(travelFactor, 0.2),
        vy: targetDy / Math.max(travelFactor, 0.2),
        drag,
        gravity: 20,
        spawnAtMs: Math.round(rand() * 60),
        lifeMs,
        baseRadius: kind === 'star' ? 4.6 + rand() * 1.4 : 2.5 + rand() * 1.3,
        haloScale: kind === 'star' ? 3.8 : 3.2,
        twinkleFreq: 14 + rand() * 8,
        twinklePhase: rand() * Math.PI * 2,
        flashPeakProgress: 0.36 + rand() * 0.24,
        starRotation: rand() * Math.PI * 0.25,
        bright: color !== 'teal' || rand() > 0.4,
        hasEmberTail: false,
        spawned: false,
      });
    }
    return { particles, rings };
  }

  // Full 3-wave celebratory firework glitter burst (~0.3s apart, 26 sparks per wave)
  WAVE_OFFSETS_MS.forEach((waveBaseMs, waveIdx) => {
    rings.push({
      spawnAtMs: waveBaseMs,
      lifeMs: 360 + waveIdx * 35,
      startRadius: 38,
      endRadius: Math.min(maxHorizontalReach * 0.44, 86 + waveIdx * 15),
      color: waveIdx === 1 ? 'teal' : 'gold',
    });

    const waveReachScale = waveIdx === 0 ? 1.0 : waveIdx === 1 ? 0.8 : 0.95;
    const angleOffset = (waveIdx * Math.PI) / SPARKS_PER_WAVE + (cycleIndex % 7) * 0.23;

    for (let i = 0; i < SPARKS_PER_WAVE; i++) {
      const jitter = (rand() - 0.5) * ((Math.PI * 2) / SPARKS_PER_WAVE) * 0.66;
      const angle = (i / SPARKS_PER_WAVE) * Math.PI * 2 + angleOffset + jitter;

      const radialSpread = (0.5 + rand() * 0.5) * waveReachScale;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      // Launch right inside the 40px check circle edge so sparks emerge visibly on frame 1
      const startR = 26 + rand() * 10;
      const startX = originX + cosA * startR;
      const startY = originY + sinA * startR;

      const desiredX = cosA * maxHorizontalReach * radialSpread;
      const verticalCap = sinA < 0 ? maxUpReach : maxDownReach;
      const desiredY = sinA * verticalCap * radialSpread;

      const travelDx = desiredX - cosA * startR;
      const travelDy = desiredY - sinA * startR;

      // Brand-only palette: ~64% Marigold gold #F2A007, ~20% Deep Teal #0F766E, ~16% Warm Ivory white
      const paletteBucket = (i + waveIdx * 3) % 13;
      const color: SparkColor =
        paletteBucket === 2 || paletteBucket === 7 || paletteBucket === 11
          ? 'teal'
          : paletteBucket === 5 || paletteBucket === 10
            ? 'ivory'
            : 'gold';

      // Real firework glitter shapes: tapered comet streaks, glowing dots, and star-shaped glints that flash once
      const kind: SparkKind =
        i % 7 === 0 ? 'star' : (i + waveIdx) % 2 === 0 ? 'streak' : 'dot';

      const drag = kind === 'streak' ? 2.65 + rand() * 0.55 : 2.35 + rand() * 0.55;
      const lifeMs =
        waveIdx === 2
          ? Math.round(960 + rand() * 220)
          : Math.round(1020 + rand() * 240);

      const lifeSec = lifeMs / 1000;
      const travelIntegral = (1 - Math.exp(-drag * lifeSec)) / drag;
      const gravity = 46 + rand() * 34; // slight firework droop toward the end of travel

      const vx = travelDx / Math.max(travelIntegral, 0.2);
      const vy = (travelDy - 0.24 * gravity * lifeSec * lifeSec) / Math.max(travelIntegral, 0.2);

      const baseRadius =
        kind === 'star'
          ? 4.8 + rand() * 2.1
          : kind === 'streak'
            ? 2.2 + rand() * 1.15
            : 2.35 + rand() * 1.65;

      particles.push({
        wave: waveIdx,
        kind,
        color,
        x: startX,
        y: startY,
        vx,
        vy,
        drag,
        gravity,
        spawnAtMs: waveBaseMs + (i === 0 ? 0 : Math.round(rand() * 44)),
        lifeMs,
        baseRadius,
        haloScale: kind === 'star' ? 4.1 : color === 'gold' ? 3.85 : 3.25,
        twinkleFreq: 28 + rand() * 24, // crisp rapid ঝিকিমিকি flicker
        twinklePhase: rand() * Math.PI * 2,
        flashPeakProgress: 0.26 + rand() * 0.34,
        starRotation: rand() * Math.PI * 0.25,
        bright: color === 'gold' ? rand() > 0.16 : color === 'ivory' ? true : rand() > 0.4,
        hasEmberTail: kind === 'streak' && color !== 'teal' && i % 4 === 0,
        spawned: false,
      });
    }
  });

  return { particles, rings };
}

function drawStarGlint(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  innerR: number,
  rotation: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = (i * Math.PI) / 4;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export const OrderSuccessCelebrationBurst: React.FC<OrderSuccessCelebrationBurstProps> = ({
  originRef,
  containerRef,
  prefersReducedMotion,
  triggerKey,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cycleCount, setCycleCount] = useState(1);
  const [phase, setPhase] = useState<'burst' | 'pause' | 'done'>('burst');

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let disposed = false;
    let rafId: number | null = null;
    let pauseTimerId: number | null = null;
    let currentCycle = 1;
    let isPausedByVisibility = typeof document !== 'undefined' && document.hidden;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let originX = 0;
    let originY = 76;

    const measureGeometry = () => {
      const rect = container.getBoundingClientRect();
      const nextW = Math.max(240, Math.round(rect.width));
      const nextH = Math.max(200, Math.round(rect.height));
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (nextW !== width || nextH !== height || nextDpr !== dpr) {
        width = nextW;
        height = nextH;
        dpr = nextDpr;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      const originEl = originRef.current;
      if (originEl) {
        const originRect = originEl.getBoundingClientRect();
        originX = originRect.left - rect.left + originRect.width / 2;
        originY = originRect.top - rect.top + originRect.height / 2;
      } else {
        originX = width / 2;
        originY = 76;
      }
    };

    let particles: Particle[] = [];
    let rings: PulseRing[] = [];
    let cycleStartPerf = 0;
    let lastFramePerf = 0;
    const burstTotalMs = prefersReducedMotion ? REDUCED_MOTION_BURST_MS : BURST_DURATION_MS;

    const clearCanvas = () => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
    };

    const stopAllTimers = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (pauseTimerId !== null) {
        window.clearTimeout(pauseTimerId);
        pauseTimerId = null;
      }
    };

    const drawParticle = (p: Particle, ageMs: number) => {
      const progress = Math.min(1, Math.max(0, ageMs / p.lifeMs));
      if (progress >= 1) return;

      // Instant bright pop-in, lively shimmer, smooth complete fade-out
      const fadeIn = Math.min(1, progress / 0.055);
      const fadeOut = progress < 0.6 ? 1 : Math.pow(1 - (progress - 0.6) / 0.4, 1.55);
      const baseAlpha = fadeIn * fadeOut;
      if (baseAlpha <= 0.01) return;

      // Hard twinkle (ঝিকিমিকি): sharp high-contrast sparkle oscillation
      const ageSec = ageMs / 1000;
      const osc1 = 0.5 + 0.5 * Math.sin(ageSec * p.twinkleFreq + p.twinklePhase);
      const osc2 = 0.5 + 0.5 * Math.sin(ageSec * (p.twinkleFreq * 1.67) + p.twinklePhase * 2.3);
      const twinkle = 0.16 + 0.84 * Math.pow(osc1 * 0.7 + osc2 * 0.3, 1.55);
      const alpha = Math.min(1, baseAlpha * (0.24 + 0.96 * twinkle));

      // Shrink cleanly as the spark burns out
      const shrink = 1 - 0.64 * Math.pow(progress, 1.35);
      const radius = Math.max(0.75, p.baseRadius * shrink);

      const isGold = p.color === 'gold';
      const isTeal = p.color === 'teal';

      // 1. Soft glowing halo so gold & ivory sparks read as radiating light on white
      const haloBoost = p.bright ? 1.2 + 0.38 * twinkle : 0.92;
      const haloRadius = radius * p.haloScale * haloBoost;
      if (haloRadius > 1.8) {
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, haloRadius);
        if (isGold) {
          grad.addColorStop(0, `rgba(255, 249, 236, ${(alpha * 0.98).toFixed(3)})`);
          grad.addColorStop(0.26, `rgba(242, 160, 7, ${(alpha * 0.78).toFixed(3)})`);
          grad.addColorStop(0.58, `rgba(242, 160, 7, ${(alpha * 0.28).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(242, 160, 7, 0)');
        } else if (isTeal) {
          grad.addColorStop(0, `rgba(240, 253, 250, ${(alpha * 0.88).toFixed(3)})`);
          grad.addColorStop(0.3, `rgba(15, 118, 110, ${(alpha * 0.56).toFixed(3)})`);
          grad.addColorStop(0.66, `rgba(15, 118, 110, ${(alpha * 0.18).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(15, 118, 110, 0)');
        } else {
          // Warm ivory incandescent pinpoint framed by luminous marigold glow
          grad.addColorStop(0, `rgba(255, 253, 245, ${(alpha * 0.98).toFixed(3)})`);
          grad.addColorStop(0.3, `rgba(251, 191, 36, ${(alpha * 0.68).toFixed(3)})`);
          grad.addColorStop(0.64, `rgba(242, 160, 7, ${(alpha * 0.24).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(242, 160, 7, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, haloRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Spark shape: thin tapered streak, diamond star glint, or glowing glitter dot
      if (p.kind === 'streak') {
        const speed = Math.hypot(p.vx, p.vy);
        const tailLen = Math.min(24, Math.max(5, speed * 0.044 * (1 - progress * 0.42)));
        const invSpeed = speed > 0.001 ? 1 / speed : 0;
        const tailX = p.x - p.vx * invSpeed * tailLen;
        const tailY = p.y - p.vy * invSpeed * tailLen;

        const streakGrad = ctx.createLinearGradient(tailX, tailY, p.x, p.y);
        if (isGold) {
          streakGrad.addColorStop(0, 'rgba(242, 160, 7, 0)');
          streakGrad.addColorStop(0.42, `rgba(242, 160, 7, ${(alpha * 0.78).toFixed(3)})`);
          streakGrad.addColorStop(0.84, `rgba(251, 191, 36, ${(alpha * 0.96).toFixed(3)})`);
          streakGrad.addColorStop(1, `rgba(255, 249, 236, ${alpha.toFixed(3)})`);
        } else if (isTeal) {
          streakGrad.addColorStop(0, 'rgba(15, 118, 110, 0)');
          streakGrad.addColorStop(0.48, `rgba(15, 118, 110, ${(alpha * 0.78).toFixed(3)})`);
          streakGrad.addColorStop(0.86, `rgba(20, 184, 166, ${(alpha * 0.94).toFixed(3)})`);
          streakGrad.addColorStop(1, `rgba(240, 253, 250, ${alpha.toFixed(3)})`);
        } else {
          streakGrad.addColorStop(0, 'rgba(242, 160, 7, 0)');
          streakGrad.addColorStop(0.5, `rgba(242, 160, 7, ${(alpha * 0.66).toFixed(3)})`);
          streakGrad.addColorStop(1, `rgba(255, 253, 245, ${alpha.toFixed(3)})`);
        }

        ctx.strokeStyle = streakGrad;
        ctx.lineWidth = Math.max(1.25, radius * 0.95);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        // Bright glowing head
        ctx.fillStyle = isTeal
          ? `rgba(15, 118, 110, ${(alpha * 0.96).toFixed(3)})`
          : `rgba(217, 119, 6, ${(alpha * 0.96).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius * 0.9, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255, 253, 244, ${(alpha * 0.98).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.9, radius * 0.48), 0, Math.PI * 2);
        ctx.fill();

        // Occasional crackling micro-ember behind fading gold streaks
        if (p.hasEmberTail && progress > 0.35 && progress < 0.88 && twinkle > 0.55) {
          const emberX = p.x - p.vx * invSpeed * (tailLen * 0.72);
          const emberY = p.y - p.vy * invSpeed * (tailLen * 0.72) + 2;
          ctx.fillStyle = `rgba(242, 160, 7, ${(alpha * 0.85).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(emberX, emberY, Math.max(0.85, radius * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (p.kind === 'star') {
        // Star-shaped glint that flashes once brightly mid-flight (ঝিলিক!)
        const distFromPeak = Math.abs(progress - p.flashPeakProgress);
        const flashBurst = Math.max(0, 1 - distFromPeak / 0.17);
        const flashEnvelope = 0.52 + 1.3 * Math.pow(flashBurst, 1.35) + 0.32 * twinkle;
        const outerR = radius * 1.5 * flashEnvelope;
        const innerR = outerR * 0.22;

        // Secondary diagonal micro-spikes during peak flash for diamond sparkle
        if (flashBurst > 0.35) {
          ctx.fillStyle = isTeal
            ? `rgba(15, 118, 110, ${(alpha * flashBurst * 0.65).toFixed(3)})`
            : `rgba(242, 160, 7, ${(alpha * flashBurst * 0.78).toFixed(3)})`;
          drawStarGlint(ctx, p.x, p.y, outerR * 0.68, innerR * 0.7, p.starRotation + Math.PI / 4);
        }

        ctx.fillStyle = isTeal
          ? `rgba(15, 118, 110, ${(alpha * 0.96).toFixed(3)})`
          : `rgba(242, 160, 7, ${(alpha * 0.98).toFixed(3)})`;
        drawStarGlint(ctx, p.x, p.y, outerR, innerR, p.starRotation);

        ctx.fillStyle = `rgba(255, 253, 246, ${Math.min(1, alpha * 1.05).toFixed(3)})`;
        drawStarGlint(ctx, p.x, p.y, outerR * 0.62, innerR * 0.55, p.starRotation);
      } else {
        // Luminous glowing dot with saturated brand rim + bright incandescent center
        ctx.fillStyle = isGold
          ? `rgba(242, 160, 7, ${(alpha * 0.98).toFixed(3)})`
          : isTeal
            ? `rgba(15, 118, 110, ${(alpha * 0.94).toFixed(3)})`
            : `rgba(245, 158, 11, ${(alpha * 0.88).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = `rgba(255, 253, 246, ${(alpha * 0.98).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.85, radius * 0.52), 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const drawRing = (ring: PulseRing, elapsedMs: number) => {
      const age = elapsedMs - ring.spawnAtMs;
      if (age < 0 || age > ring.lifeMs) return;
      const t = age / ring.lifeMs;
      const eased = 1 - Math.pow(1 - t, 3);
      const r = ring.startRadius + (ring.endRadius - ring.startRadius) * eased;
      const alpha = (1 - t) * (1 - t) * 0.34;
      if (alpha <= 0.01) return;

      ctx.strokeStyle =
        ring.color === 'gold'
          ? `rgba(242, 160, 7, ${alpha.toFixed(3)})`
          : `rgba(15, 118, 110, ${(alpha * 0.85).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, 2.1 * (1 - t));
      ctx.beginPath();
      ctx.arc(originX, originY, r, 0, Math.PI * 2);
      ctx.stroke();
    };

    const startBurstCycle = () => {
      if (disposed || isPausedByVisibility) return;
      measureGeometry();
      const built = buildBurstEntities(
        originX,
        originY,
        width,
        height,
        currentCycle,
        prefersReducedMotion
      );
      particles = built.particles;
      rings = built.rings;
      cycleStartPerf = performance.now();
      lastFramePerf = cycleStartPerf;
      setCycleCount(currentCycle);
      setPhase('burst');

      const tick = (now: number) => {
        if (disposed || isPausedByVisibility) return;

        const elapsedMs = now - cycleStartPerf;
        const dtSec = Math.min(0.05, Math.max(0.001, (now - lastFramePerf) / 1000));
        lastFramePerf = now;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        for (let i = 0; i < rings.length; i++) {
          drawRing(rings[i], elapsedMs);
        }

        let anyAlive = false;

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const ageMs = elapsedMs - p.spawnAtMs;
          if (ageMs < 0) {
            anyAlive = true;
            continue;
          }
          if (ageMs >= p.lifeMs) continue;

          anyAlive = true;
          if (!p.spawned) {
            p.spawned = true;
            const initialStep = Math.min(dtSec, 0.016);
            p.x += p.vx * initialStep;
            p.y += p.vy * initialStep;
          } else {
            const decay = Math.exp(-p.drag * dtSec);
            p.vx *= decay;
            p.vy = p.vy * decay + p.gravity * dtSec;
            p.x += p.vx * dtSec;
            p.y += p.vy * dtSec;
          }

          drawParticle(p, ageMs);
        }

        if (elapsedMs < burstTotalMs && anyAlive) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          clearCanvas();
          rafId = null;

          if (prefersReducedMotion) {
            setPhase('done');
            return;
          }

          setPhase('pause');
          pauseTimerId = window.setTimeout(() => {
            pauseTimerId = null;
            if (disposed || isPausedByVisibility) return;
            currentCycle += 1;
            startBurstCycle();
          }, PAUSE_BETWEEN_CYCLES_MS);
        }
      };

      // Paint initial frame synchronously with zero delay
      tick(cycleStartPerf);
    };

    const handleVisibilityChange = () => {
      if (disposed) return;
      if (document.hidden) {
        isPausedByVisibility = true;
        stopAllTimers();
        clearCanvas();
      } else {
        isPausedByVisibility = false;
        if (!prefersReducedMotion) {
          currentCycle += 1;
          startBurstCycle();
        }
      }
    };

    const handleResize = () => {
      if (!disposed) measureGeometry();
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        if (!disposed) measureGeometry();
      });
      resizeObserver.observe(container);
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('resize', handleResize);

    if (!isPausedByVisibility) {
      startBurstCycle();
    }

    return () => {
      disposed = true;
      stopAllTimers();
      if (resizeObserver) resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', handleResize);
    };
  }, [originRef, containerRef, prefersReducedMotion, triggerKey]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="order-success-firework-burst"
      data-cycle={cycleCount}
      data-phase={phase}
      data-reduced-motion={prefersReducedMotion ? 'true' : 'false'}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 w-full h-full"
    />
  );
};
