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

export interface PulsoDeckSnapshot {
  eq: Record<EqBand, number>;
  colorFilter: number;
  echoEnabled: boolean;
  echoWet: number;
  echoBeatDiv?: FxBeatDivision;
  bpm?: number | null;
}

export type PulsoManualControl = 'eq' | 'filter' | 'echo';

export interface PulsoDspOwnership {
  pulsoStrategy?: PulsoTransitionStrategy | null;
  pulsoDspReleased?: boolean;
  pulsoEchoActive?: boolean;
}

/** Release effects once; a manual edit must preserve the running crossfader curve. */
export function releasePulsoDspOwnership(state: PulsoDspOwnership, manual: boolean): boolean {
  const restore = !state.pulsoDspReleased;
  state.pulsoDspReleased = true;
  state.pulsoEchoActive = false;
  if (!manual) state.pulsoStrategy = null;
  return restore;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

const LOW_CUT_DB = -20;
const REG_LOW_CUT_DB = -24;
const REG_SWAP_START = 0.45;
const REG_SWAP_END = 0.55;
const REG_OUT_FILTER_MAX = 0.35;
const EQ_SWAP_START = 0.35;
const EQ_SWAP_END = 0.65;
const ECHO_FADE_START = 0.45;
const ECHO_FADE_MID = 0.65;
const ECHO_TAIL_END = 0.95;
const ECHO_PEAK_WET = 0.55;

/** Pure frame-by-frame parameter evaluation for Pulso transitions (zero DOM / zero setState). */
export function evaluatePulsoTransitionCurve(
  strategy: PulsoTransitionStrategy,
  progress: number
): PulsoTransitionCurveFrame {
  const p = clamp01(progress);
  const smooth = p * p * (3 - 2 * p);

  if (strategy === 'reg-bass-swap') {
    let outLowDb = 0;
    let inLowDb = REG_LOW_CUT_DB;
    if (p >= REG_SWAP_END) {
      outLowDb = REG_LOW_CUT_DB;
      inLowDb = 0;
    } else if (p > REG_SWAP_START) {
      const swap = (p - REG_SWAP_START) / (REG_SWAP_END - REG_SWAP_START);
      outLowDb = REG_LOW_CUT_DB * swap;
      inLowDb = REG_LOW_CUT_DB * (1 - swap);
    }
    return {
      crossfader: smooth,
      outLowDb,
      inLowDb,
      outFilter: Number((REG_OUT_FILTER_MAX * smooth).toFixed(4)),
      outEchoWet: 0
    };
  }

  if (strategy === 'clean-outro') {
    return {
      crossfader: smooth,
      outLowDb: 0,
      inLowDb: 0,
      outFilter: 0,
      outEchoWet: 0
    };
  }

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
    if (p < ECHO_FADE_START) {
      return {
        crossfader: 0,
        outLowDb: 0,
        inLowDb: 0,
        outFilter: 0,
        outEchoWet: ECHO_PEAK_WET
      };
    }
    if (p >= ECHO_TAIL_END) {
      return {
        crossfader: 1,
        outLowDb: 0,
        inLowDb: 0,
        outFilter: 0,
        outEchoWet: 0
      };
    }
    // Short fade brings the incoming track forward while the outgoing echo tail remains audible and decays smoothly.
    let crossfader: number;
    if (p <= ECHO_FADE_MID) {
      const t = (p - ECHO_FADE_START) / (ECHO_FADE_MID - ECHO_FADE_START);
      crossfader = 0.72 * (t * t * (3 - 2 * t));
    } else {
      const t = (p - ECHO_FADE_MID) / (ECHO_TAIL_END - ECHO_FADE_MID);
      crossfader = 0.72 + 0.28 * (t * t * (3 - 2 * t));
    }
    const tailP = (p - ECHO_FADE_START) / (ECHO_TAIL_END - ECHO_FADE_START);
    const outEchoWet = Number((ECHO_PEAK_WET * (1 - tailP * tailP * (3 - 2 * tailP))).toFixed(4));
    return {
      crossfader,
      outLowDb: 0,
      inLowDb: 0,
      outFilter: 0,
      outEchoWet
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

/** Captures operator EQ, Color Filter and Echo state before Pulso modifies a deck. */
export function capturePulsoDeckSnapshot(input: {
  eq: Record<EqBand, number>;
  colorFilter: number;
  echo: { enabled: boolean; wet: number; beatDiv?: FxBeatDivision };
  bpm?: number | null;
}): PulsoDeckSnapshot {
  return {
    eq: { low: input.eq.low, mid: input.eq.mid, high: input.eq.high },
    colorFilter: input.colorFilter,
    echoEnabled: input.echo.enabled,
    echoWet: input.echo.wet,
    echoBeatDiv: input.echo.beatDiv,
    bpm: input.bpm ?? null
  };
}

/** Safety invariant: restores EQ Low, Color Filter (allpass) and Echo (off) on a deck. */
export function resetPulsoDeckDsp(dsp: PulsoDspTarget | null | undefined, deck: DeckId): void {
  if (!dsp) return;
  dsp.setEq(deck, 'low', 0);
  dsp.setColorFilter(deck, 0);
  dsp.setDeckFx(deck, 'echo', false, 0);
}

/** Restores the operator's pre-transition EQ, Color Filter and Echo snapshot (falls back to neutral reset). */
export function restorePulsoDeckSnapshot(
  dsp: PulsoDspTarget | null | undefined,
  deck: DeckId,
  snapshot: PulsoDeckSnapshot | null | undefined
): void {
  if (!dsp) return;
  if (!snapshot) {
    resetPulsoDeckDsp(dsp, deck);
    return;
  }
  dsp.setEq(deck, 'low', snapshot.eq.low);
  dsp.setColorFilter(deck, snapshot.colorFilter);
  dsp.setDeckFx(deck, 'echo', snapshot.echoEnabled, snapshot.echoWet, snapshot.bpm, snapshot.echoBeatDiv);
}

/**
 * Releases Pulso DSP ownership when the DJ adjusts EQ, Filter or Echo manually mid-transition:
 * restores the untouched deck completely and leaves the touched control under DJ ownership.
 */
export function releasePulsoControlForManualEdit(
  dsp: PulsoDspTarget | null | undefined,
  params: {
    fromDeck: DeckId;
    toDeck: DeckId;
    touchedDeck: DeckId;
    touchedControl: PulsoManualControl;
    strategy: PulsoTransitionStrategy;
    snapshots?: Partial<Record<DeckId, PulsoDeckSnapshot>>;
  }
): void {
  if (!dsp) return;
  const { fromDeck, toDeck, touchedDeck, touchedControl, strategy, snapshots } = params;
  const otherDeck: DeckId = touchedDeck === fromDeck ? toDeck : fromDeck;
  restorePulsoDeckSnapshot(dsp, otherDeck, snapshots?.[otherDeck]);

  const touchedSnap = snapshots?.[touchedDeck];
  if (touchedControl !== 'eq' && (strategy === 'eq-swap' || strategy === 'reg-bass-swap')) {
    dsp.setEq(touchedDeck, 'low', touchedSnap ? touchedSnap.eq.low : 0);
  }
  if (touchedControl !== 'filter' && (strategy === 'filter-sweep' || strategy === 'reg-bass-swap')) {
    dsp.setColorFilter(touchedDeck, touchedSnap ? touchedSnap.colorFilter : 0);
  }
  if (touchedControl !== 'echo' && strategy === 'echo-cut') {
    if (touchedSnap) {
      dsp.setDeckFx(
        touchedDeck,
        'echo',
        touchedSnap.echoEnabled,
        touchedSnap.echoWet,
        touchedSnap.bpm,
        touchedSnap.echoBeatDiv
      );
    } else {
      dsp.setDeckFx(touchedDeck, 'echo', false, 0);
    }
  }
}

/** Pulso changes DSP directly; a mixer store edit therefore belongs to the operator. */
export function hasPulsoManualMixerEdit(
  previous: { eq: Record<EqBand, number>; eqKill: Record<EqBand, boolean>; colorFilter: number },
  current: { eq: Record<EqBand, number>; eqKill: Record<EqBand, boolean>; colorFilter: number }
): boolean {
  return previous.colorFilter !== current.colorFilter || (['low', 'mid', 'high'] as const).some(
    (band) => previous.eq[band] !== current.eq[band] || previous.eqKill[band] !== current.eqKill[band]);
}
