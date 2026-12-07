import { describe, expect, it, vi } from 'vitest';
import {
  evaluatePulsoTransitionCurve,
  resetPulsoDeckDsp,
  type PulsoDspTarget
} from '../../../src/renderer/dj/pulso/transitionCurves';
import { planPulsoTransition } from '../../../src/renderer/dj/pulso/transitionPlanner';

describe('Pulso transitionPlanner & transitionCurves', () => {
  it('selects eq-swap for <= 8% BPM delta and neighbour/same genre', () => {
    const plan = planPulsoTransition(
      { title: 'Cali Pachanguero', channel: 'Grupo Niche', bpm: 100, musicalKey: '8A' },
      { title: 'Suavemente', channel: 'Elvis Crespo', bpm: 106, musicalKey: '9A' },
      false
    );
    expect(plan.strategy).toBe('eq-swap');
    expect(plan.durationSec).toBe(10);
  });

  it('selects filter-sweep for 8% < |ΔBPM| <= 12% (10%) on neighbour genres', () => {
    const plan = planPulsoTransition(
      { title: 'Tusa', channel: 'Karol G', bpm: 100 },
      { title: 'Despacito', channel: 'Luis Fonsi', bpm: 110 },
      false
    );
    expect(plan.strategy).toBe('filter-sweep');
    expect(plan.durationSec).toBe(6);
  });

  it('selects echo-cut for > 12% BPM delta or distant genres', () => {
    const bigBpm = planPulsoTransition(
      { title: 'Tusa', channel: 'Karol G', bpm: 95 },
      { title: 'Provenza', channel: 'Karol G', bpm: 120 },
      false
    );
    expect(bigBpm.strategy).toBe('echo-cut');
    expect(bigBpm.durationSec).toBe(3.5);

    const distantGenre = planPulsoTransition(
      { title: 'Bichota', channel: 'Karol G', bpm: 100 },
      { title: 'Cali Pachanguero', channel: 'Grupo Niche', bpm: 102 },
      false
    );
    expect(distantGenre.strategy).toBe('echo-cut');
    expect(distantGenre.durationSec).toBe(3.5);
  });

  it('selects smooth-fade for karaoke, balada, or missing BPM', () => {
    expect(
      planPulsoTransition(
        { title: 'Tema 1', channel: 'Artista', bpm: 120 },
        { title: 'Tema 2 (Karaoke)', channel: 'Karaoke', bpm: 120 },
        true
      ).strategy
    ).toBe('smooth-fade');

    expect(
      planPulsoTransition(
        { title: 'Tema 1', channel: 'Karol G', bpm: null },
        { title: 'Tema 2', channel: 'Feid', bpm: 100 },
        false
      ).strategy
    ).toBe('smooth-fade');
  });

  it('evaluates eq-swap LOW swap across 35-65%, filter-sweep HPF, and echo-cut timing', () => {
    const eqStart = evaluatePulsoTransitionCurve('eq-swap', 0.1);
    expect(eqStart.outLowDb).toBe(0);
    expect(eqStart.inLowDb).toBe(-20);

    const eqMid = evaluatePulsoTransitionCurve('eq-swap', 0.5);
    expect(eqMid.outLowDb).toBeCloseTo(-10, 4);
    expect(eqMid.inLowDb).toBeCloseTo(-10, 4);

    const eqEnd = evaluatePulsoTransitionCurve('eq-swap', 0.8);
    expect(eqEnd.outLowDb).toBe(-20);
    expect(eqEnd.inLowDb).toBe(0);

    const flt = evaluatePulsoTransitionCurve('filter-sweep', 1);
    expect(flt.outFilter).toBeCloseTo(0.55, 4);

    const echoBeforeCut = evaluatePulsoTransitionCurve('echo-cut', 0.4);
    expect(echoBeforeCut.outEchoWet).toBe(0.55);
    expect(echoBeforeCut.crossfader).toBe(0);

    const echoAfterCut = evaluatePulsoTransitionCurve('echo-cut', 0.65);
    expect(echoAfterCut.outEchoWet).toBe(0);
    expect(echoAfterCut.crossfader).toBe(1);
  });

  it('resetPulsoDeckDsp restores EQ Low, Color Filter and Echo without DOM', () => {
    const dsp: PulsoDspTarget = {
      setEq: vi.fn(),
      setColorFilter: vi.fn(),
      setDeckFx: vi.fn()
    };
    resetPulsoDeckDsp(dsp, 'A');
    expect(dsp.setEq).toHaveBeenCalledWith('A', 'low', 0);
    expect(dsp.setColorFilter).toHaveBeenCalledWith('A', 0);
    expect(dsp.setDeckFx).toHaveBeenCalledWith('A', 'echo', false, 0);
  });
});
