import { describe, it, expect, beforeEach } from 'vitest';
import { resolveMotionLevel, useMotionStore, getMotionLevel } from '../../../src/renderer/motion/motionLevel';
import {
  cardEnvelope,
  glowAlpha,
  smoothBass,
  sweepProgress,
  sweepX,
  breathe,
  stepPresence
} from '../../../src/renderer/video/motionMath';
import { OverlayCompositor } from '../../../src/renderer/video/OverlayCompositor';

describe('resolveMotionLevel', () => {
  it('defaults to completo', () => {
    expect(resolveMotionLevel(undefined, false)).toBe('completo');
    expect(resolveMotionLevel('basura', false)).toBe('completo');
  });
  it('keeps a saved choice', () => {
    expect(resolveMotionLevel('apagado', false)).toBe('apagado');
    expect(resolveMotionLevel('suave', false)).toBe('suave');
  });
  it('prefers-reduced-motion lowers completo to suave but never raises', () => {
    expect(resolveMotionLevel(null, true)).toBe('suave');
    expect(resolveMotionLevel('completo', true)).toBe('suave');
    expect(resolveMotionLevel('apagado', true)).toBe('apagado');
  });
});

describe('useMotionStore', () => {
  beforeEach(() => {
    useMotionStore.setState({ saved: null, prefersReduced: false, level: 'completo' });
  });
  it('exposes the resolved level', () => {
    useMotionStore.getState().setPrefersReduced(true);
    expect(getMotionLevel()).toBe('suave');
    useMotionStore.getState().setSaved('apagado');
    expect(getMotionLevel()).toBe('apagado');
  });
});

describe('motion math', () => {
  it('cardEnvelope eases in and out', () => {
    expect(cardEnvelope(0, 6000, 'completo').alpha).toBe(0);
    expect(cardEnvelope(3000, 6000, 'completo')).toEqual({ alpha: 1, rise: 0 });
    expect(cardEnvelope(6000, 6000, 'completo').alpha).toBe(0);
    expect(cardEnvelope(100, 6000, 'completo').rise).toBeGreaterThan(0.3);
    expect(cardEnvelope(100, 6000, 'suave').rise).toBe(0);
    expect(cardEnvelope(0, 6000, 'apagado').alpha).toBe(1);
    expect(cardEnvelope(7000, 6000, 'apagado').alpha).toBe(0);
  });
  it('sweep runs once inside its window', () => {
    expect(sweepProgress(100)).toBe(-1);
    expect(sweepProgress(380 + 450)).toBeCloseTo(0.5, 2);
    expect(sweepProgress(5000)).toBe(-1);
    expect(sweepX(0, 600, 100)).toBe(-100);
    expect(sweepX(1, 600, 100)).toBe(700);
  });
  it('glow is gated, monotonic and capped low', () => {
    expect(glowAlpha(0.2)).toBe(0);
    expect(glowAlpha(0.6)).toBeGreaterThan(glowAlpha(0.4));
    expect(glowAlpha(1)).toBeCloseTo(0.22, 5);
    expect(glowAlpha(5)).toBeCloseTo(0.22, 5);
  });
  it('smoothBass attacks fast and releases slowly', () => {
    const up = smoothBass(0, 1, 50);
    const down = 1 - smoothBass(1, 0, 50);
    expect(up).toBeGreaterThan(down);
    expect(smoothBass(0.5, 0.5, 16)).toBeCloseTo(0.5, 5);
  });
  it('breathe stays in 0..1 and stepPresence moves by duration', () => {
    for (let t = 0; t < 10000; t += 700) {
      const b = breathe(t);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThanOrEqual(1);
    }
    expect(stepPresence(0, true, 210, 420)).toBeCloseTo(0.5, 5);
    expect(stepPresence(0.2, false, 1000, 420)).toBe(0);
  });
});

describe('OverlayCompositor motion level', () => {
  it('stores the level', () => {
    const c = new OverlayCompositor(1280, 720);
    expect(c.getMotionLevel()).toBe('completo');
    c.setMotionLevel('apagado');
    expect(c.getMotionLevel()).toBe('apagado');
  });
});
