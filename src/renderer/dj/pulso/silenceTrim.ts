export const SMART_CUE_IN_MAX_SEC = 18;
export const SMART_CUE_IN_BREATH_SEC = 0.25;
export const SMART_CUE_IN_VU_THRESHOLD = 0.035; // ~ -36 dBFS
export const SMART_CUE_IN_MIN_SILENCE_SEC = 0.5;

export const SMART_OUTRO_WINDOW_SEC = 35;
export const SMART_OUTRO_VU_THRESHOLD = 0.04; // ~ -34 dBFS
export const SMART_OUTRO_HOLD_MS = 2200;

export interface SilenceTrimInhibitInput {
  title?: string;
  channel?: string;
  isKaraoke?: boolean;
  isManualDeck?: boolean;
  hotCues?: Array<{ slot: number }>;
  mainCueSec?: number;
  eq?: { low: number; mid: number; high: number };
  eqKill?: { low?: boolean; mid?: boolean; high?: boolean };
  colorFilter?: number;
}

export interface SilenceTrimState {
  savedCueInSec: number | null;
  appliedSavedCue: boolean;
  cueInDone: boolean;
  cueInSawInitialSilence: boolean;
  cueInFirstTimeSec: number | null;
  outroSilenceStartedAtMs: number | null;
  outroTriggered: boolean;
}

const KARAOKE_RE = /\b(karaoke|pista\s+karaoke)\b/i;

export function isKaraokeTrack(title?: string, channel?: string): boolean {
  return KARAOKE_RE.test(title ?? '') || KARAOKE_RE.test(channel ?? '');
}

/** Whether Pulso Smart Cue In / Smart Outro should run on the active deck this tick. */
export function shouldRunPulsoSilenceTrim(input: {
  pulsoEnabled: boolean;
  requestsOnly: boolean;
  hasTrack: boolean;
  isPlaying: boolean;
  isTransitioning: boolean;
  hasDsp: boolean;
}): boolean {
  return (
    input.pulsoEnabled &&
    !input.requestsOnly &&
    input.hasTrack &&
    input.isPlaying &&
    !input.isTransitioning &&
    input.hasDsp
  );
}

/** Inhibition rules shared by Smart Cue In and Smart Outro. */
export function isSilenceTrimInhibited(input: SilenceTrimInhibitInput): boolean {
  if (input.isKaraoke || isKaraokeTrack(input.title, input.channel)) return true;
  if (input.isManualDeck) return true;
  if (input.hotCues?.some((c) => c.slot === 1)) return true;
  if ((input.mainCueSec ?? 0) > 0) return true;
  if (Math.abs(input.colorFilter ?? 0) > 0.01) return true;
  if (
    Math.abs(input.eq?.low ?? 0) > 0.01 ||
    Math.abs(input.eq?.mid ?? 0) > 0.01 ||
    Math.abs(input.eq?.high ?? 0) > 0.01
  ) {
    return true;
  }
  if (input.eqKill?.low || input.eqKill?.mid || input.eqKill?.high) return true;
  return false;
}

export function computeCueInJumpSec(attackTimeSec: number): number {
  if (!Number.isFinite(attackTimeSec) || attackTimeSec <= SMART_CUE_IN_BREATH_SEC) return 0;
  return Math.min(
    SMART_CUE_IN_MAX_SEC,
    Math.max(0, Number((attackTimeSec - SMART_CUE_IN_BREATH_SEC).toFixed(3)))
  );
}

export function createSilenceTrimState(savedCueInSec: number | null = null): SilenceTrimState {
  const validSaved =
    typeof savedCueInSec === 'number' && Number.isFinite(savedCueInSec) && savedCueInSec > 0
      ? Math.min(SMART_CUE_IN_MAX_SEC, savedCueInSec)
      : null;
  return {
    savedCueInSec: validSaved,
    appliedSavedCue: false,
    cueInDone: false,
    cueInSawInitialSilence: false,
    cueInFirstTimeSec: null,
    outroSilenceStartedAtMs: null,
    outroTriggered: false
  };
}

/**
 * Pure live Smart Cue In state machine observing post-EQ/pre-fader VU.
 * - If `savedCueInSec` already exists, requests one seek jump to it (max 18 s).
 * - Otherwise watches 0..18 s for initial silence (< 0.035) and records `attack - 0.25 s` (max 18 s).
 */
export function stepSmartCueIn(
  state: SilenceTrimState,
  input: { timeSec: number; vu: number; inhibited: boolean }
): { seekToSec: number | null; persistCueInSec: number | null } {
  if (input.inhibited) {
    return { seekToSec: null, persistCueInSec: null };
  }

  if (state.savedCueInSec !== null && state.savedCueInSec > 0) {
    if (!state.appliedSavedCue) {
      state.appliedSavedCue = true;
      state.cueInDone = true;
      const target = Math.min(SMART_CUE_IN_MAX_SEC, Math.max(0, state.savedCueInSec));
      if (input.timeSec < target - 0.15) {
        return { seekToSec: target, persistCueInSec: null };
      }
    }
    return { seekToSec: null, persistCueInSec: null };
  }

  if (state.cueInDone) {
    return { seekToSec: null, persistCueInSec: null };
  }

  if (state.cueInFirstTimeSec === null) {
    state.cueInFirstTimeSec = input.timeSec;
  }

  if (input.vu < SMART_CUE_IN_VU_THRESHOLD) {
    if (
      input.timeSec - state.cueInFirstTimeSec >= SMART_CUE_IN_MIN_SILENCE_SEC ||
      input.timeSec >= SMART_CUE_IN_MIN_SILENCE_SEC
    ) {
      state.cueInSawInitialSilence = true;
    }
    if (input.timeSec >= SMART_CUE_IN_MAX_SEC) {
      state.cueInDone = true;
      if (state.cueInSawInitialSilence) {
        state.savedCueInSec = SMART_CUE_IN_MAX_SEC;
        return { seekToSec: null, persistCueInSec: SMART_CUE_IN_MAX_SEC };
      }
    }
    return { seekToSec: null, persistCueInSec: null };
  }

  // First audio attack detected
  state.cueInDone = true;
  if (state.cueInSawInitialSilence) {
    const cueIn = computeCueInJumpSec(Math.min(input.timeSec, SMART_CUE_IN_MAX_SEC));
    if (cueIn > 0) {
      state.savedCueInSec = cueIn;
      return { seekToSec: null, persistCueInSec: cueIn };
    }
  }
  return { seekToSec: null, persistCueInSec: null };
}

/**
 * Pure Smart Outro detector: in the last 35 s of an active track, triggers early transition
 * when VU remains < 0.04 (-34 dBFS) for 2.2 s consecutively.
 */
export function stepSmartOutro(
  state: SilenceTrimState,
  input: {
    remainingSec: number;
    elapsedSec: number;
    durationSec: number;
    vu: number;
    nowMs: number;
    inhibited: boolean;
  }
): { shouldExitEarly: boolean } {
  if (input.inhibited || state.outroTriggered) {
    if (input.inhibited) state.outroSilenceStartedAtMs = null;
    return { shouldExitEarly: false };
  }

  const inOutroWindow =
    input.remainingSec > 0 &&
    input.remainingSec <= SMART_OUTRO_WINDOW_SEC &&
    input.elapsedSec >= 3 &&
    input.durationSec > 10;

  if (!inOutroWindow) {
    state.outroSilenceStartedAtMs = null;
    return { shouldExitEarly: false };
  }

  if (input.vu < SMART_OUTRO_VU_THRESHOLD) {
    if (state.outroSilenceStartedAtMs === null) {
      state.outroSilenceStartedAtMs = input.nowMs;
    }
    if (input.nowMs - state.outroSilenceStartedAtMs >= SMART_OUTRO_HOLD_MS) {
      state.outroTriggered = true;
      return { shouldExitEarly: true };
    }
    return { shouldExitEarly: false };
  }

  state.outroSilenceStartedAtMs = null;
  return { shouldExitEarly: false };
}
