import { describe, it, expect } from 'vitest';
import { BpmAndWaveformEngine } from '../../../src/renderer/dj/BpmAndWaveformEngine';
import {
  computeOriginalBpmFromTap,
  computeSmartSync,
  computeTransitionGainMatch,
  evaluateBpmSampleGate,
  formatTempoDeviation,
  shouldAutoBeatMatchTransition,
  stepGainReturn,
  stepTempoReturnPitch
} from '../../../src/renderer/dj/tempoAndLoudness';

describe('tempoAndLoudness', () => {
  it('formats zero, positive, negative and unknown original BPM deviations', () => {
    const neutral = formatTempoDeviation(120, 0);
    expect(neutral.shifted).toBe(false);
    expect(neutral.deltaPercentText).toBe('0.0%');
    expect(neutral.deltaBpmText).toBe('0.0 BPM');
    expect(neutral.originalBpmText).toBe('120.0 BPM');

    const faster = formatTempoDeviation(100, 4.2);
    expect(faster.shifted).toBe(true);
    expect(faster.deltaPercentText).toBe('+4.2%');
    expect(faster.deltaBpm).toBe(4.2);
    expect(faster.deltaBpmText).toBe('+4.2 BPM');

    const slower = formatTempoDeviation(95, -3);
    expect(slower.shifted).toBe(true);
    expect(slower.deltaPercentText).toBe('-3.0%');
    expect(slower.deltaBpm).toBe(-2.9);
    expect(slower.deltaBpmText).toBe('-2.9 BPM');

    const unknown = formatTempoDeviation(null, 2.5);
    expect(unknown.shifted).toBe(true);
    expect(unknown.deltaPercentText).toBe('+2.5%');
    expect(unknown.deltaBpm).toBeNull();
    expect(unknown.deltaBpmText).toBeNull();
  });

  it('only applies temporary beat-matching for confident BPMs within +-6%', () => {
    // Low confidence rejected
    expect(
      shouldAutoBeatMatchTransition(
        { bpm: 100, bpmConfidence: 0.3, pitchPercent: 0 },
        { bpm: 102, bpmConfidence: 0.9 }
      )
    ).toEqual({ shouldMatch: false, targetPitchPercent: 0 });

    // > 6% BPM delta rejected
    expect(
      shouldAutoBeatMatchTransition(
        { bpm: 100, bpmConfidence: 0.85, pitchPercent: 0 },
        { bpm: 112, bpmConfidence: 0.85 }
      )
    ).toEqual({ shouldMatch: false, targetPitchPercent: 0 });

    // Out-of-bounds buffering-inflated BPM rejected
    expect(
      shouldAutoBeatMatchTransition(
        { bpm: 220, bpmConfidence: 0.9, pitchPercent: 0 },
        { bpm: 218, bpmConfidence: 0.9 }
      )
    ).toEqual({ shouldMatch: false, targetPitchPercent: 0 });

    // Confident pair within +-6% returns temporary targetPitchPercent
    expect(
      shouldAutoBeatMatchTransition(
        { bpm: 100, bpmConfidence: 0.8, pitchPercent: 0 },
        { bpm: 96, bpmConfidence: 0.8 }
      )
    ).toEqual({ shouldMatch: true, targetPitchPercent: 4.2 });
  });

  it('glides temporary pitch bend smoothly back to 0%', () => {
    const start = stepTempoReturnPitch(4.0, 0, 4000);
    expect(start.done).toBe(false);
    expect(start.pitchPercent).toBe(4.0);

    const mid = stepTempoReturnPitch(4.0, 2000, 4000);
    expect(mid.done).toBe(false);
    expect(mid.pitchPercent).toBe(2.0);

    const end = stepTempoReturnPitch(4.0, 4000, 4000);
    expect(end).toEqual({ pitchPercent: 0, done: true });
  });

  it('clamps transition gain matching cleanly and ignores null or near-silent tracks', () => {
    expect(computeTransitionGainMatch(null, 0.2)).toBe(1);
    expect(computeTransitionGainMatch(0.01, 0.2)).toBe(1);
    expect(computeTransitionGainMatch(0.24, 0.16)).toBe(1.28); // capped at 1.28
    expect(computeTransitionGainMatch(0.12, 0.24)).toBe(0.78); // floored at 0.78
    expect(computeTransitionGainMatch(0.2, 0.2)).toBe(1);
  });

  it('gates BPM sampling against internet buffering stalls and resets on seek or gap', () => {
    // Initial sample accepted
    expect(evaluateBpmSampleGate({ lastTrackTimeSec: -1, lastWallMs: 0 }, 10.0, 1000)).toEqual({
      accept: true,
      reset: false
    });

    // Stalled track time (buffering) rejected
    expect(evaluateBpmSampleGate({ lastTrackTimeSec: 10.0, lastWallMs: 1000 }, 10.002, 1045)).toEqual({
      accept: false,
      reset: false
    });

    // Seek backwards resets window
    expect(evaluateBpmSampleGate({ lastTrackTimeSec: 10.0, lastWallMs: 1000 }, 4.0, 1045)).toEqual({
      accept: true,
      reset: true
    });

    // Wall-clock freeze > 400ms resets window
    expect(evaluateBpmSampleGate({ lastTrackTimeSec: 10.0, lastWallMs: 1000 }, 10.04, 1500)).toEqual({
      accept: true,
      reset: true
    });

    // Normal 40ms advance accepted without reset
    expect(evaluateBpmSampleGate({ lastTrackTimeSec: 10.0, lastWallMs: 1000 }, 10.04, 1040)).toEqual({
      accept: true,
      reset: false
    });
  });

  it('rejects buffering dropout bursts and disambiguates double-tempo in BPM detection', () => {
    const engine = new BpmAndWaveformEngine();
    // Majority near-zero samples (>45%) simulates stalled buffering -> null or low confidence
    const dropoutEnergy: number[] = [];
    for (let i = 0; i < 160; i += 1) {
      dropoutEnergy.push(i % 5 === 0 ? 0.5 : 0.0005);
    }
    const stalled = engine.estimateBpmFromEnergyHistory(dropoutEnergy, 0.04);
    expect(stalled === null || stalled.confidence < 0.25).toBe(true);

    // 90 BPM track (beat every ~0.667s) with half-beat hi-hat pulse (~0.333s) should stay near 90, not jump to 180
    const reggaetonEnergy: number[] = [];
    for (let i = 0; i < 240; i += 1) {
      const t = i * 0.04;
      const beatPhase = (t / (60 / 90)) % 1;
      const halfPhase = (t / (60 / 180)) % 1;
      const kick = beatPhase < 0.09 ? 0.9 : 0.1;
      const hat = halfPhase < 0.08 ? 0.45 : 0.05;
      reggaetonEnergy.push(Math.max(kick, hat));
    }
    const res = engine.estimateBpmFromEnergyHistory(reggaetonEnergy, 0.04);
    expect(res).not.toBeNull();
    expect(res!.bpm).toBeGreaterThanOrEqual(84);
    expect(res!.bpm).toBeLessThanOrEqual(96);
  });

  it('glides transition loudness gain back to 1.0 and shows zero drift across 50 consecutive transition stress cycles', () => {
    expect(stepGainReturn(1.28, 0, 3000)).toEqual({ gain: 1.28, done: false });
    expect(stepGainReturn(1.28, 1500, 3000)).toEqual({ gain: 1.14, done: false });
    expect(stepGainReturn(1.28, 3000, 3000)).toEqual({ gain: 1, done: true });

    expect(stepGainReturn(0.78, 1500, 3000)).toEqual({ gain: 0.89, done: false });
    expect(stepGainReturn(0.78, 3000, 3000)).toEqual({ gain: 1, done: true });

    expect(stepGainReturn(1, 0, 3000)).toEqual({ gain: 1, done: true });
    expect(stepGainReturn(Number.NaN, 100, 3000)).toEqual({ gain: 1, done: true });

    // Stress: 50 consecutive transition gain + pitch glide cycles return cleanly to 1.0 and 0%
    for (let cycle = 0; cycle < 50; cycle += 1) {
      const targetGain = computeTransitionGainMatch(0.15 + (cycle % 4) * 0.05, 0.1 + (cycle % 3) * 0.06);
      const match = shouldAutoBeatMatchTransition(
        { bpm: 100 + (cycle % 5), bpmConfidence: 0.85, pitchPercent: 0 },
        { bpm: 97 + (cycle % 4), bpmConfidence: 0.85 }
      );
      let g = targetGain;
      let p = match.targetPitchPercent;
      for (let t = 0; t <= 4000; t += 100) {
        const gRes = stepGainReturn(targetGain, t, 3000);
        const pRes = stepTempoReturnPitch(match.targetPitchPercent, t, 4000);
        g = gRes.gain;
        p = pRes.pitchPercent;
      }
      expect(g).toBe(1);
      expect(p).toBe(0);
    }
  });

  it('matches half/double BPM octaves on sync, converts tapped BPM when pitched, and folds <76 BPM half-tempo up cleanly', () => {
    // 68.5 BPM track synced against 135 BPM master doubles to 137.0 -> -1.5% instead of pegging +50%
    const upOctave = computeSmartSync(68.5, 135);
    expect(upOctave).toEqual({
      effectiveBaseBpm: 137,
      rate: 0.9854,
      pitchPercent: -1.5,
      octaveAdjusted: true
    });

    // 140 BPM track synced against 72 BPM halves to 70.0 -> +2.9%
    const downOctave = computeSmartSync(140, 72);
    expect(downOctave).toEqual({
      effectiveBaseBpm: 70,
      rate: 1.0286,
      pitchPercent: 2.9,
      octaveAdjusted: true
    });

    // Normal close BPM stays unadjusted
    const direct = computeSmartSync(124, 128);
    expect(direct.octaveAdjusted).toBe(false);
    expect(direct.pitchPercent).toBe(3.2);

    // Tapping at +10% pitch while hearing 110 BPM saves 100.0 original BPM
    expect(computeOriginalBpmFromTap(110, 10)).toBe(100);

    // Sub-76 BPM energy with strong half-lag groove (e.g. 68.5 / 137 rock) folds up cleanly
    const engine = new BpmAndWaveformEngine();
    const rock136: number[] = [];
    for (let i = 0; i < 240; i += 1) {
      const t = i * 0.04;
      const period = 60 / 136;
      const idx = Math.round(t / period);
      const posInBeat = (t % period) / period;
      const isQuarter = idx % 2 === 0;
      const attack = posInBeat < 0.1 ? (isQuarter ? 0.95 : 0.72) : 0.08;
      rock136.push(attack);
    }
    const est = engine.estimateBpmFromEnergyHistory(rock136, 0.04);
    expect(est).not.toBeNull();
    expect(est!.bpm).toBeGreaterThanOrEqual(130);
    expect(est!.bpm).toBeLessThanOrEqual(142);
  });
});
