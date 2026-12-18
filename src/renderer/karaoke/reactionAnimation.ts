import type { KaraokeReactionId } from '../../shared/types';

export interface ReactionFrame {
  offsetX: number;
  offsetYFactor: number;
  scaleX: number;
  scaleY: number;
  rotationRad: number;
  alpha: number;
  sparkleAlpha: number;
  sparkleSpread: number;
  shadowBlur: number;
  glowColor: string;
}

const REACTION_GLOW: Record<KaraokeReactionId, string> = {
  clap: 'rgba(255, 214, 102, 0.55)',
  fire: 'rgba(255, 110, 40, 0.65)',
  heart: 'rgba(255, 79, 168, 0.65)',
  mic: 'rgba(34, 225, 240, 0.6)',
  hands: 'rgba(255, 220, 120, 0.55)',
  star: 'rgba(255, 225, 80, 0.7)',
  party: 'rgba(255, 100, 210, 0.65)',
  love: 'rgba(255, 79, 168, 0.65)'
};

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeInQuad(t: number): number {
  return t * t;
}

/**
 * Pure per-frame animation sampler for floating emojis on Screen 2.
 * Phases: elastic pop entry (0..0.15), emoji-specific mid-life motion (0.15..0.78),
 * and soft expand + fade exit (0.78..1.0).
 */
export function sampleReactionFrame(
  id: KaraokeReactionId,
  progress01: number,
  seed: number,
  reduced: boolean
): ReactionFrame {
  const t = clamp01(progress01);
  const glowColor = REACTION_GLOW[id];

  if (reduced) {
    const fade = t < 0.12 ? t / 0.12 : 1 - easeInQuad(Math.max(0, (t - 0.75) / 0.25));
    return {
      offsetX: 0,
      offsetYFactor: 0,
      scaleX: 1,
      scaleY: 1,
      rotationRad: 0,
      alpha: clamp01(fade),
      sparkleAlpha: 0,
      sparkleSpread: 0,
      shadowBlur: 10,
      glowColor
    };
  }

  // Entry: elastic pop (0 -> overshoot ~1.18 -> settle 1.0)
  let baseScale = 1;
  let alpha = 1;
  if (t < 0.15) {
    const e = t / 0.15;
    baseScale = Math.max(0.25, easeOutBack(e));
    alpha = clamp01(e * 1.4);
  } else if (t > 0.78) {
    // Exit: gentle expand + eased fade out
    const out = (t - 0.78) / 0.22;
    const eased = easeInQuad(out);
    baseScale = 1 + 0.38 * eased;
    alpha = clamp01(1 - eased);
  }

  // Smooth upward motion with gentle easing
  const phase = t * Math.PI * 2 + seed * 6.28318;
  let offsetX = Math.sin(t * 5.2 + seed * 10) * 22;
  let scaleX = baseScale;
  let scaleY = baseScale;
  let rotationRad = 0;
  let sparkleAlpha = 0;
  let sparkleSpread = 0;

  switch (id) {
    case 'heart':
    case 'love': {
      // Double heartbeat pulse
      const beatCycle = ((t * 3.2 + seed) % 1 + 1) % 1;
      const b1 = Math.exp(-Math.pow((beatCycle - 0.18) / 0.08, 2));
      const b2 = 0.65 * Math.exp(-Math.pow((beatCycle - 0.36) / 0.07, 2));
      const pulse = 1 + 0.18 * (b1 + b2);
      scaleX = baseScale * pulse;
      scaleY = baseScale * pulse;
      rotationRad = Math.sin(phase * 1.5) * 0.08;
      break;
    }
    case 'fire': {
      // Vertical flame flicker/stretch
      const flick = Math.sin(t * 16 + seed * 12);
      scaleX = baseScale * (1 - 0.06 * flick);
      scaleY = baseScale * (1 + 0.14 * Math.abs(flick));
      offsetX += Math.sin(t * 11 + seed * 8) * 6;
      rotationRad = Math.sin(t * 9 + seed * 7) * 0.1;
      break;
    }
    case 'clap':
    case 'hands': {
      // Energetic rhythmic shake + alternating tilt
      const beat = Math.sin(t * 14 + seed * 9);
      rotationRad = beat * 0.18;
      const bounce = 1 + 0.1 * Math.abs(beat);
      scaleX = baseScale * bounce;
      scaleY = baseScale * bounce;
      break;
    }
    case 'star':
    case 'party': {
      // Smooth playful spin + sparkles around the emoji
      rotationRad = Math.sin(t * 6 + seed * 5) * 0.32 + (id === 'star' ? t * 1.2 : 0);
      const pop = 1 + 0.08 * Math.sin(t * 10 + seed * 8);
      scaleX = baseScale * pop;
      scaleY = baseScale * pop;
      const sparkleEnv = t < 0.15 ? t / 0.15 : t > 0.78 ? (1 - t) / 0.22 : 1;
      sparkleAlpha = clamp01(sparkleEnv * (0.45 + 0.55 * Math.abs(Math.sin(t * 9 + seed * 6))));
      sparkleSpread = 34 + 18 * Math.sin(t * 5 + seed * 4);
      break;
    }
    case 'mic': {
      // Smooth stage pendulum sway
      rotationRad = Math.sin(t * 7.5 + seed * 6) * 0.22;
      offsetX *= 0.65;
      break;
    }
  }

  return {
    offsetX,
    offsetYFactor: t,
    scaleX,
    scaleY,
    rotationRad,
    alpha,
    sparkleAlpha,
    sparkleSpread,
    shadowBlur: 18,
    glowColor
  };
}
