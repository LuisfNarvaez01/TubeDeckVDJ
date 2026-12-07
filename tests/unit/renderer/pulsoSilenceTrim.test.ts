import { describe, expect, it } from 'vitest';
import {
  SMART_CUE_IN_MAX_SEC,
  computeCueInJumpSec,
  createSilenceTrimState,
  isSilenceTrimInhibited,
  shouldRunPulsoSilenceTrim,
  stepSmartCueIn,
  stepSmartOutro
} from '../../../src/renderer/dj/pulso/silenceTrim';

describe('Pulso silenceTrim (Smart Cue In & Smart Outro)', () => {
  it('computes live cue-in jump leaving 0.25 s before attack and caps at 18 s', () => {
    expect(computeCueInJumpSec(6.5)).toBe(6.25);
    expect(computeCueInJumpSec(25)).toBe(SMART_CUE_IN_MAX_SEC);
    expect(computeCueInJumpSec(0.1)).toBe(0);

    const state = createSilenceTrimState(null);
    expect(stepSmartCueIn(state, { timeSec: 0.2, vu: 0.01, inhibited: false })).toEqual({
      seekToSec: null,
      persistCueInSec: null
    });
    expect(stepSmartCueIn(state, { timeSec: 1.5, vu: 0.015, inhibited: false })).toEqual({
      seekToSec: null,
      persistCueInSec: null
    });
    expect(stepSmartCueIn(state, { timeSec: 5.25, vu: 0.22, inhibited: false })).toEqual({
      seekToSec: null,
      persistCueInSec: 5
    });
  });

  it('caps persistence at 18 s when initial silence lasts >= 18 s', () => {
    const state = createSilenceTrimState(null);
    stepSmartCueIn(state, { timeSec: 0.5, vu: 0.01, inhibited: false });
    stepSmartCueIn(state, { timeSec: 10, vu: 0.01, inhibited: false });
    const atCap = stepSmartCueIn(state, { timeSec: 18.2, vu: 0.01, inhibited: false });
    expect(atCap.persistCueInSec).toBe(18);
  });

  it('requests immediate seek when savedCueInSec already exists (capped at 18 s)', () => {
    const state = createSilenceTrimState(24);
    expect(stepSmartCueIn(state, { timeSec: 0.1, vu: 0, inhibited: false })).toEqual({
      seekToSec: 18,
      persistCueInSec: null
    });
    expect(stepSmartCueIn(state, { timeSec: 18, vu: 0.2, inhibited: false })).toEqual({
      seekToSec: null,
      persistCueInSec: null
    });
  });

  it('inhibits on karaoke, manual deck, Hot Cue 1, mainCueSec > 0, EQ or non-neutral filter', () => {
    expect(isSilenceTrimInhibited({ title: 'Marc Anthony (Karaoke)' })).toBe(true);
    expect(isSilenceTrimInhibited({ isKaraoke: true })).toBe(true);
    expect(isSilenceTrimInhibited({ isManualDeck: true })).toBe(true);
    expect(isSilenceTrimInhibited({ hotCues: [{ slot: 1 }] })).toBe(true);
    expect(isSilenceTrimInhibited({ mainCueSec: 4.2 })).toBe(true);
    expect(isSilenceTrimInhibited({ eq: { low: -6, mid: 0, high: 0 } })).toBe(true);
    expect(isSilenceTrimInhibited({ eqKill: { low: true } })).toBe(true);
    expect(isSilenceTrimInhibited({ colorFilter: 0.25 })).toBe(true);
    expect(
      isSilenceTrimInhibited({
        title: 'Cali Pachanguero',
        isManualDeck: false,
        hotCues: [{ slot: 2 }],
        mainCueSec: 0,
        eq: { low: 0, mid: 0, high: 0 },
        colorFilter: 0
      })
    ).toBe(false);

    const state = createSilenceTrimState(7);
    expect(stepSmartCueIn(state, { timeSec: 0.2, vu: 0.01, inhibited: true })).toEqual({
      seekToSec: null,
      persistCueInSec: null
    });
  });

  it('triggers Smart Outro after 2.2 s consecutive < -34 dBFS (VU < 0.04) in last 35 s', () => {
    const state = createSilenceTrimState(null);

    // Outside last 35 s window: never triggers
    expect(
      stepSmartOutro(state, {
        remainingSec: 50,
        elapsedSec: 150,
        durationSec: 200,
        vu: 0.01,
        nowMs: 1000,
        inhibited: false
      }).shouldExitEarly
    ).toBe(false);

    // Inside last 35 s: starts silence timer at 2000 ms
    expect(
      stepSmartOutro(state, {
        remainingSec: 30,
        elapsedSec: 170,
        durationSec: 200,
        vu: 0.02,
        nowMs: 2000,
        inhibited: false
      }).shouldExitEarly
    ).toBe(false);

    // Transient spike resets timer at 3500 ms
    expect(
      stepSmartOutro(state, {
        remainingSec: 28.5,
        elapsedSec: 171.5,
        durationSec: 200,
        vu: 0.12,
        nowMs: 3500,
        inhibited: false
      }).shouldExitEarly
    ).toBe(false);

    // Restarts silence at 4000 ms, still false at 6100 ms (< 2200 ms), triggers at 6200 ms
    expect(
      stepSmartOutro(state, {
        remainingSec: 28,
        elapsedSec: 172,
        durationSec: 200,
        vu: 0.03,
        nowMs: 4000,
        inhibited: false
      }).shouldExitEarly
    ).toBe(false);
    expect(
      stepSmartOutro(state, {
        remainingSec: 25.9,
        elapsedSec: 174.1,
        durationSec: 200,
        vu: 0.03,
        nowMs: 6100,
        inhibited: false
      }).shouldExitEarly
    ).toBe(false);
    expect(
      stepSmartOutro(state, {
        remainingSec: 25.8,
        elapsedSec: 174.2,
        durationSec: 200,
        vu: 0.03,
        nowMs: 6200,
        inhibited: false
      }).shouldExitEarly
    ).toBe(true);
  });

  it('runs Pulso silence trim whenever pulsoEnabled is true even without Automix, unless requestsOnly', () => {
    expect(
      shouldRunPulsoSilenceTrim({
        pulsoEnabled: true,
        requestsOnly: false,
        hasTrack: true,
        isPlaying: true,
        isTransitioning: false,
        hasDsp: true
      })
    ).toBe(true);

    expect(
      shouldRunPulsoSilenceTrim({
        pulsoEnabled: true,
        requestsOnly: true,
        hasTrack: true,
        isPlaying: true,
        isTransitioning: false,
        hasDsp: true
      })
    ).toBe(false);

    expect(
      shouldRunPulsoSilenceTrim({
        pulsoEnabled: false,
        requestsOnly: false,
        hasTrack: true,
        isPlaying: true,
        isTransitioning: false,
        hasDsp: true
      })
    ).toBe(false);
  });
});
