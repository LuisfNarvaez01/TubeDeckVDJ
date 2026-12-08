import { describe, expect, it, vi } from 'vitest';
import { releasePulsoDspOwnership, type PulsoDspOwnership } from '../../../src/renderer/dj/pulso/transitionCurves';
import {
  evaluatePulsoTransitionCurve,
  resetPulsoDeckDsp,
  hasPulsoManualMixerEdit,
  capturePulsoDeckSnapshot,
  restorePulsoDeckSnapshot,
  releasePulsoControlForManualEdit,
  type PulsoDspTarget
} from '../../../src/renderer/dj/pulso/transitionCurves';
import { planPulsoTransition } from '../../../src/renderer/dj/pulso/transitionPlanner';

describe('Pulso transitionPlanner & transitionCurves', () => {
  it('selects reg-bass-swap for reggaeton/champeta with <= 6% BPM delta and reliable beat anchor', () => {
    const plan = planPulsoTransition(
      { title: 'Tusa', channel: 'Karol G', bpm: 100, bpmConfidence: 0.9, beatAnchorSec: 0.22 },
      { title: 'Provenza', channel: 'Karol G', bpm: 104, bpmConfidence: 0.85, beatAnchorSec: 0.18 },
      false
    );
    expect(plan.strategy).toBe('reg-bass-swap');
    expect(plan.durationSec).toBeGreaterThanOrEqual(5);
    expect(plan.durationSec).toBeLessThanOrEqual(7);

    const champeta = planPulsoTransition(
      { title: 'El Serrucho', channel: 'Mr Black', bpm: 105, bpmConfidence: 0.9, beatAnchorSec: 0.1 },
      { title: 'La Invitación', channel: 'Kevin Flores', bpm: 102, bpmConfidence: 0.9, beatAnchorSec: 0.3 },
      false
    );
    expect(champeta.strategy).toBe('reg-bass-swap');
  });

  it('falls back to clean-outro when beat anchor/confidence is missing in reggaeton', () => {
    const noAnchor = planPulsoTransition(
      { title: 'Tusa', channel: 'Karol G', bpm: 100, bpmConfidence: 0.9, beatAnchorSec: null },
      { title: 'Provenza', channel: 'Karol G', bpm: 102, bpmConfidence: 0.9, beatAnchorSec: 0.2 },
      false
    );
    expect(noAnchor.strategy).toBe('clean-outro');

    const lowConf = planPulsoTransition(
      { title: 'Tusa', channel: 'Karol G', bpm: 100, bpmConfidence: 0.2 },
      { title: 'Provenza', channel: 'Karol G', bpm: 102, bpmConfidence: 0.9 },
      false
    );
    expect(lowConf.strategy).toBe('clean-outro');
  });

  it('selects clean-outro (2.8-4s) for salsa, vallenato, rap-hiphop, cumbia, bachata', () => {
    const salsa = planPulsoTransition(
      { title: 'Cali Pachanguero', channel: 'Grupo Niche', bpm: 100, bpmConfidence: 1 },
      { title: 'Suavemente', channel: 'Elvis Crespo', bpm: 132, bpmConfidence: 1 },
      false
    );
    expect(salsa.strategy).toBe('clean-outro');
    expect(salsa.durationSec).toBeGreaterThanOrEqual(2.8);
    expect(salsa.durationSec).toBeLessThanOrEqual(4);

    const vallenato = planPulsoTransition(
      { title: 'Obsesión', channel: 'Las Musas del Vallenato', bpm: 92, bpmConfidence: 0.9 },
      { title: 'La Creciente', channel: 'Binomio de Oro', bpm: 94, bpmConfidence: 0.9 },
      false
    );
    expect(vallenato.strategy).toBe('clean-outro');

    const rap = planPulsoTransition(
      { title: 'Inseguridad', channel: 'Nanpa Básico', bpm: 88, bpmConfidence: 0.9 },
      { title: 'Es Épico', channel: 'Canserbero', bpm: 90, bpmConfidence: 0.9 },
      false
    );
    expect(rap.strategy).toBe('clean-outro');
  });

  it('selects eq-swap (8-11s) for electronica with <= 8% BPM delta', () => {
    const plan = planPulsoTransition(
      { title: 'Titanium', channel: 'David Guetta', bpm: 126, bpmConfidence: 1, musicalKey: '8A' },
      { title: 'Summer', channel: 'Calvin Harris', bpm: 128, bpmConfidence: 1, musicalKey: '9A' },
      false
    );
    expect(plan.strategy).toBe('eq-swap');
    expect(plan.durationSec).toBeGreaterThanOrEqual(8);
    expect(plan.durationSec).toBeLessThanOrEqual(11);
  });

  it('selects echo-cut (~2.2s) for > 8% BPM delta or distant genres', () => {
    const bigBpm = planPulsoTransition(
      { title: 'Titanium', channel: 'David Guetta', bpm: 128, bpmConfidence: 1 },
      { title: 'Levels', channel: 'Avicii', bpm: 105, bpmConfidence: 1 },
      false
    );
    expect(bigBpm.strategy).toBe('echo-cut');
    expect(bigBpm.durationSec).toBeCloseTo(2.2, 1);

    const distantGenre = planPulsoTransition(
      { title: 'Bichota', channel: 'Karol G', bpm: 100, bpmConfidence: 1 },
      { title: 'Cali Pachanguero', channel: 'Grupo Niche', bpm: 102, bpmConfidence: 1 },
      false
    );
    expect(distantGenre.strategy).toBe('echo-cut');
    expect(distantGenre.durationSec).toBeCloseTo(2.2, 1);
  });

  it('selects smooth-fade for karaoke, balada, or missing BPM', () => {
    expect(
      planPulsoTransition(
        { title: 'Tema 1', channel: 'Artista', bpm: 120, bpmConfidence: 1 },
        { title: 'Tema 2 (Karaoke)', channel: 'Karaoke', bpm: 120, bpmConfidence: 1 },
        true
      ).strategy
    ).toBe('smooth-fade');

    expect(
      planPulsoTransition(
        { title: 'Tema 1', channel: 'Karol G', bpm: null },
        { title: 'Tema 2', channel: 'Feid', bpm: 100, bpmConfidence: 1 },
        false
      ).strategy
    ).toBe('smooth-fade');
  });

  it('evaluates reg-bass-swap, clean-outro, eq-swap, filter-sweep and echo-cut curves', () => {
    const regStart = evaluatePulsoTransitionCurve('reg-bass-swap', 0.1);
    expect(regStart.outLowDb).toBe(0);
    expect(regStart.inLowDb).toBe(-24);
    expect(regStart.outFilter).toBeGreaterThanOrEqual(0);

    const regMid = evaluatePulsoTransitionCurve('reg-bass-swap', 0.5);
    expect(regMid.outLowDb).toBeCloseTo(-12, 4);
    expect(regMid.inLowDb).toBeCloseTo(-12, 4);

    const regEnd = evaluatePulsoTransitionCurve('reg-bass-swap', 1);
    expect(regEnd.outLowDb).toBe(-24);
    expect(regEnd.inLowDb).toBe(0);
    expect(regEnd.outFilter).toBeCloseTo(0.35, 4);

    const clean = evaluatePulsoTransitionCurve('clean-outro', 0.5);
    expect(clean.crossfader).toBeCloseTo(0.5, 4);
    expect(clean.outLowDb).toBe(0);
    expect(clean.outFilter).toBe(0);
    expect(clean.outEchoWet).toBe(0);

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
    expect(echoAfterCut.outEchoWet).toBeGreaterThan(0);
    expect(echoAfterCut.crossfader).toBeLessThan(1);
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


describe('Pulso transition safeguards', () => {
  it('releases manual effects without jumping the crossfader or restoring stale settings at completion', () => {
    const anim: PulsoDspOwnership = { pulsoStrategy: 'echo-cut' };
    const before = evaluatePulsoTransitionCurve(anim.pulsoStrategy!, 0.4).crossfader;
    expect(releasePulsoDspOwnership(anim, true)).toBe(true);
    expect(anim.pulsoDspReleased).toBe(true);
    expect(evaluatePulsoTransitionCurve(anim.pulsoStrategy!, 0.4).crossfader).toBe(before);
    expect(releasePulsoDspOwnership(anim, true)).toBe(false);
    expect(releasePulsoDspOwnership(anim, false)).toBe(false);
    expect(anim.pulsoStrategy).toBeNull();
  });
  const outgoing = { title: 'Tusa', channel: 'Karol G', bpm: 70, bpmConfidence: 1, beatAnchorSec: 0.2 };
  const incoming = { title: 'Provenza', channel: 'Karol G', bpm: 140, bpmConfidence: 1, beatAnchorSec: 0.25 };
  const electroOut = { title: 'Titanium', channel: 'David Guetta', bpm: 128, bpmConfidence: 1 };
  const electroIn = { title: 'Summer', channel: 'Calvin Harris', bpm: 128, bpmConfidence: 1 };
  it('matches half/double BPM and obeys smooth preference and low confidence', () => {
    expect(planPulsoTransition(outgoing, incoming).strategy).toBe('reg-bass-swap');
    expect(planPulsoTransition(outgoing, incoming, { transitionMode: 'smooth' }).strategy).toBe('smooth-fade');
    expect(planPulsoTransition({ ...electroOut, bpmConfidence: 0.1 }, electroIn).operatorNote).toBe('Fundido sin BPM');
    expect(planPulsoTransition({ ...outgoing, bpm: null }, incoming).strategy).toBe('smooth-fade');
    expect(planPulsoTransition({ ...outgoing, bpmConfidence: null }, incoming).strategy).toBe('clean-outro');
    expect(planPulsoTransition({ ...electroOut, bpmConfidence: undefined }, electroIn).strategy).toBe('smooth-fade');
    expect(planPulsoTransition({ ...electroOut, bpmConfidence: NaN }, electroIn).strategy).toBe('smooth-fade');
  });
  it('restores non-neutral operator settings and releases manual ownership', () => {
    const dsp = { setEq: vi.fn(), setColorFilter: vi.fn(), setDeckFx: vi.fn() };
    const snapshot = capturePulsoDeckSnapshot({ eq: { low: 3, mid: -2, high: 1 }, colorFilter: -0.3, echo: { enabled: true, wet: 0.2, beatDiv: '1/2' }, bpm: 95 });
    restorePulsoDeckSnapshot(dsp, 'A', snapshot);
    expect(dsp.setEq).toHaveBeenCalledWith('A', 'low', 3);
    expect(dsp.setColorFilter).toHaveBeenCalledWith('A', -0.3);
    expect(dsp.setDeckFx).toHaveBeenCalledWith('A', 'echo', true, 0.2, 95, '1/2');
    dsp.setEq.mockClear();
    releasePulsoControlForManualEdit(dsp, { fromDeck: 'A', toDeck: 'B', touchedDeck: 'A', touchedControl: 'eq', strategy: 'eq-swap', snapshots: { A: snapshot, B: snapshot } });
    expect(dsp.setEq).not.toHaveBeenCalledWith('A', 'low', expect.anything());
    expect(dsp.setEq).toHaveBeenCalledWith('B', 'low', 3);
  });
  it('leaves an audible outgoing echo tail before the final cut', () => {
    const early = evaluatePulsoTransitionCurve('echo-cut', 0.65);
    const late = evaluatePulsoTransitionCurve('echo-cut', 0.85);
    expect(early.crossfader).toBeLessThan(1);
    expect(late.crossfader).toBeLessThan(1);
    expect(late.outEchoWet).toBeGreaterThan(0);
    expect(late.outEchoWet).toBeLessThan(early.outEchoWet);
    expect(evaluatePulsoTransitionCurve('echo-cut', 1).outEchoWet).toBe(0);
  });
});


it('detects manual store edits from any input without treating unrelated state as ownership changes', () => {
  const before = { eq: { low: 0, mid: 0, high: 0 }, eqKill: { low: false, mid: false, high: false }, colorFilter: 0 };
  expect(hasPulsoManualMixerEdit(before, { ...before, eq: { ...before.eq } })).toBe(false);
  for (const band of ['low', 'mid', 'high'] as const) {
    expect(hasPulsoManualMixerEdit(before, { ...before, eq: { ...before.eq, [band]: 3 } })).toBe(true);
    expect(hasPulsoManualMixerEdit(before, { ...before, eqKill: { ...before.eqKill, [band]: true } })).toBe(true);
  }
  expect(hasPulsoManualMixerEdit(before, { ...before, colorFilter: 0.4 })).toBe(true);
});
