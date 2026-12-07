import type { DeckId } from '../../../shared/types';
import type { AudioFxId, EqBand, FxBeatDivision } from '../../audio/AudioDspEngine';
import type { PulsoTransitionStrategy } from './transitionPlanner';

export interface PulsoTransitionCurveFrame {
  /** Normalized 0..1 blend from outgoing (0) to incoming (1). */
  crossfader: number;
  outLowDb: number;
  inLowDb: number;
  outFilter: number;
  outEchoWet: number;
}

export interface PulsoDspTarget {
  setEq(deck: DeckId, band: EqBand, db: number): void;
  setColorFilter(deck: DeckId, amount: number): void;
  setDeckFx(
    deck: DeckId,
    fx: AudioFxId,
    enabled: boolean,
    wet01: number,
    bpm?: number | null,
    beatDiv?: FxBeatDivision
  ): void;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const LOW_CUT_DB = -20;
const EQ_SWAP_START = 0.35;
const EQ_SWAP_END = 0.65;
const ECHO_CUT_POINT = 2 / 3.5; // 2.0 s out of 3.5 s (~0.571)

/** Pure frame-by-frame parameter evaluation for Pulso transitions (zero DOM / zero setState). */
export function evaluatePulsoTransitionCurve(
  strategy: PulsoTransitionStrategy,
  progress: number
): PulsoTransitionCurveFrame {
  const p = clamp01(progress);
  const smooth = p * p * (3 - 2 * p);

  if (strategy === 'eq-swap') {
    let outLowDb = 0;
    let inLowDb = LOW_CUT_DB;
    if (p >= EQ_SWAP_END) {
      outLowDb = LOW_CUT_DB;
      inLowDb = 0;
    } else if (p > EQ_SWAP_START) {
      const swap = (p - EQ_SWAP_START) / (EQ_SWAP_END - EQ_SWAP_START);
      outLowDb = LOW_CUT_DB * swap;
      inLowDb = LOW_CUT_DB * (1 - swap);
    }
    return {
      crossfader: smooth,
      outLowDb,
      inLowDb,
      outFilter: 0,
      outEchoWet: 0
    };
  }

  if (strategy === 'filter-sweep') {
    return {
      crossfader: smooth,
      outLowDb: 0,
      inLowDb: 0,
      outFilter: 0.55 * smooth,
      outEchoWet: 0
    };
  }

  if (strategy === 'echo-cut') {
    const cut = p >= ECHO_CUT_POINT;
    return {
      crossfader: cut ? 1 : 0,
      outLowDb: 0,
      inLowDb: 0,
      outFilter: 0,
      outEchoWet: cut ? 0 : 0.55
    };
  }

  return {
    crossfader: smooth,
    outLowDb: 0,
    inLowDb: 0,
    outFilter: 0,
    outEchoWet: 0
  };
}

/** Safety invariant: restores EQ Low, Color Filter (allpass) and Echo (off) on a deck. */
export function resetPulsoDeckDsp(dsp: PulsoDspTarget | null | undefined, deck: DeckId): void {
  if (!dsp) return;
  dsp.setEq(deck, 'low', 0);
  dsp.setColorFilter(deck, 0);
  dsp.setDeckFx(deck, 'echo', false, 0);
}
