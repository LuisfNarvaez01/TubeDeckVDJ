import type { MotionLevel } from '../motion/motionLevel';

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

export function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Entry/exit of a timed card. `alpha` eases in and out, `rise` is how much of the entry
 * slide is left (1 = fully offset, 0 = settled). With motion off the card just appears and
 * disappears; with "suave" it only fades (no slide).
 */
export function cardEnvelope(
  elapsedMs: number,
  totalMs: number,
  level: MotionLevel,
  inMs = 420,
  outMs = 380
): { alpha: number; rise: number } {
  if (elapsedMs < 0 || elapsedMs > totalMs) return { alpha: 0, rise: 0 };
  if (level === 'apagado') return { alpha: 1, rise: 0 };
  const inT = clamp01(elapsedMs / inMs);
  const outT = clamp01((totalMs - elapsedMs) / outMs);
  const alpha = Math.min(easeOutCubic(inT), easeInOutCubic(outT));
  return { alpha, rise: level === 'completo' ? 1 - easeOutCubic(inT) : 0 };
}

/** Progress (0..1) of the light sweep over a card, or -1 when it is not running. */
export function sweepProgress(elapsedMs: number, delayMs = 380, durationMs = 900): number {
  const t = elapsedMs - delayMs;
  if (t < 0 || t > durationMs) return -1;
  return easeInOutCubic(t / durationMs);
}

/** X position of the sweep band's centre for a card of width `w` (band starts and ends outside). */
export function sweepX(progress: number, w: number, bandW: number): number {
  return -bandW + progress * (w + bandW * 2);
}

/** Smooths the bass with a fast attack and a slow release, so the glow breathes instead of flickering. */
export function smoothBass(prev: number, target: number, dtMs: number): number {
  const dt = Math.max(0, Math.min(250, dtMs));
  const tau = target > prev ? 60 : 320;
  const k = 1 - Math.exp(-dt / tau);
  return prev + (target - prev) * k;
}

/** Opacity of the edge glow for a smoothed bass value: silent below the gate, capped low. */
export function glowAlpha(bass: number, maxAlpha = 0.22, gate = 0.3): number {
  const v = clamp01((bass - gate) / (1 - gate));
  return maxAlpha * v * v * (3 - 2 * v);
}

/** 0..1 slow breathing wave (period in ms), eased so it lingers at the extremes. */
export function breathe(nowMs: number, periodMs = 4600): number {
  return 0.5 - 0.5 * Math.cos((nowMs / periodMs) * Math.PI * 2);
}

/** Moves a presence value toward 1 (shown) or 0 (hidden) over `durationMs`. */
export function stepPresence(prev: number, show: boolean, dtMs: number, durationMs = 420): number {
  const step = Math.max(0, dtMs) / durationMs;
  return clamp01(show ? prev + step : prev - step);
}
