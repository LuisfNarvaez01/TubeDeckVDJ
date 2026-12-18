import { describe, expect, it } from 'vitest';
import { sampleReactionFrame } from '../../../src/renderer/karaoke/reactionAnimation';
import { KARAOKE_REACTION_IDS } from '../../../src/shared/types';

describe('sampleReactionFrame', () => {
  it('applies elastic pop overshoot on entry and expand+fade on exit', () => {
    const start = sampleReactionFrame('clap', 0, 0.2, false);
    const pop = sampleReactionFrame('clap', 0.1, 0.2, false);
    const mid = sampleReactionFrame('clap', 0.5, 0.2, false);
    const exit = sampleReactionFrame('clap', 0.95, 0.2, false);
    const end = sampleReactionFrame('clap', 1, 0.2, false);

    expect(start.scaleX).toBeLessThan(pop.scaleX);
    expect(pop.scaleX).toBeGreaterThan(1);
    expect(mid.alpha).toBe(1);
    expect(exit.scaleX).toBeGreaterThan(1.1);
    expect(exit.alpha).toBeLessThan(0.5);
    expect(end.alpha).toBeCloseTo(0, 10);
  });

  it('produces emoji-specific motion characteristics', () => {
    const star = sampleReactionFrame('star', 0.5, 0.3, false);
    const party = sampleReactionFrame('party', 0.5, 0.3, false);
    const heart = sampleReactionFrame('heart', 0.18, 0, false);
    const fire = sampleReactionFrame('fire', 0.45, 0.1, false);
    const mic = sampleReactionFrame('mic', 0.45, 0.1, false);

    expect(star.sparkleAlpha).toBeGreaterThan(0);
    expect(party.sparkleAlpha).toBeGreaterThan(0);
    expect(heart.sparkleAlpha).toBe(0);
    expect(heart.scaleX).toBeCloseTo(heart.scaleY, 5);
    expect(fire.scaleY).toBeGreaterThanOrEqual(fire.scaleX);
    expect(Math.abs(mic.rotationRad)).toBeLessThanOrEqual(0.25);
  });

  it('respects reduced motion for every reaction id', () => {
    for (const id of KARAOKE_REACTION_IDS) {
      const f = sampleReactionFrame(id, 0.45, 0.5, true);
      expect(f.offsetX).toBe(0);
      expect(f.offsetYFactor).toBe(0);
      expect(f.scaleX).toBe(1);
      expect(f.scaleY).toBe(1);
      expect(f.rotationRad).toBe(0);
      expect(f.sparkleAlpha).toBe(0);
    }
  });
});
