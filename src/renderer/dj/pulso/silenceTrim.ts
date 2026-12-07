export const SMART_CUE_IN_MAX_SEC = 18;
export const SMART_CUE_IN_BREATH_SEC = 0.25;
export const SMART_CUE_IN_VU_THRESHOLD = 0.035; // ~ -36 dBFS
export const SMART_CUE_IN_MIN_SILENCE_SEC = 0.5;

export const SMART_OUTRO_WINDOW_SEC = 35;
export const SMART_OUTRO_VU_THRESHOLD = 0.04; // ~ -34 dBFS
export const SMART_OUTRO_HOLD_MS = 2200;

export type SilenceTrimInhibitReason = 'karaoke' | 'manual' | null;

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
  outroPending: boolean;
  lastOutroTimeSec: number | null;
  lastOutroAdvanceMs: number | null;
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

/** Classifies why Smart Cue In / Smart Outro is inhibited on a deck. */
export function getSilenceTrimInhibitReason(input: SilenceTrimInhibitInput): SilenceTrimInhibitReason {
  if (input.isKaraoke || isKaraokeTrack(input.title, input.channel)) return 'karaoke';
  if (input.isManualDeck) return 'manual';
  if (input.hotCues?.some((c) => c.slot === 1)) return 'manual';
  if ((input.mainCueSec ?? 0) > 0) return 'manual';
  if (Math.abs(input.colorFilter ?? 0) > 0.01) return 'manual';
  if (
    Math.abs(input.eq?.low ?? 0) > 0.01 ||
    Math.abs(input.eq?.mid ?? 0) > 0.01 ||
    Math.abs(input.eq?.high ?? 0) > 0.01
  ) {
    return 'manual';
  }
  if (input.eqKill?.low || input.eqKill?.mid || input.eqKill?.high) return 'manual';
  return null;
}

/** Inhibition rules shared by Smart Cue In and Smart Outro. */
export function isSilenceTrimInhibited(input: SilenceTrimInhibitInput): boolean {
  return getSilenceTrimInhibitReason(input) !== null;
}

function resolveMaxCueInSec(maxCueInSec?: number): number {
  return typeof maxCueInSec === 'number' && Number.isFinite(maxCueInSec) && maxCueInSec > 0
    ? maxCueInSec
    : SMART_CUE_IN_MAX_SEC;
}

export function clampSavedCueInSec(
  savedCueInSec: number | null | undefined,
  maxCueInSec: number = SMART_CUE_IN_MAX_SEC
): number | null {
  if (typeof savedCueInSec !== 'number' || !Number.isFinite(savedCueInSec) || savedCueInSec <= 0) {
    return null;
  }
  return Math.min(resolveMaxCueInSec(maxCueInSec), savedCueInSec);
}

export function computeCueInJumpSec(
  attackTimeSec: number,
  maxCueInSec: number = SMART_CUE_IN_MAX_SEC,
  enabled = true
): number {
  if (!enabled) return 0;
  if (!Number.isFinite(attackTimeSec) || attackTimeSec <= SMART_CUE_IN_BREATH_SEC) return 0;
  return Math.min(
    resolveMaxCueInSec(maxCueInSec),
    Math.max(0, Number((attackTimeSec - SMART_CUE_IN_BREATH_SEC).toFixed(3)))
  );
}

export function createSilenceTrimState(
  savedCueInSec: number | null = null,
  maxCueInSec: number = SMART_CUE_IN_MAX_SEC
): SilenceTrimState {
  return {
    savedCueInSec: clampSavedCueInSec(savedCueInSec, maxCueInSec),
    appliedSavedCue: false,
    cueInDone: false,
    cueInSawInitialSilence: false,
    cueInFirstTimeSec: null,
    outroSilenceStartedAtMs: null,
    outroTriggered: false,
    outroPending: false,
    lastOutroTimeSec: null,
    lastOutroAdvanceMs: null
  };
}

/** Clears pending outro state after a seek, track load, or Smart Outro disable. */
export function resetSmartOutro(state: SilenceTrimState): void {
  state.outroSilenceStartedAtMs = null;
  state.outroTriggered = false;
  state.outroPending = false;
  state.lastOutroTimeSec = null;
  state.lastOutroAdvanceMs = null;
}

/** Clears pending outro flag once the engine confirms the transition has started. */
export function clearOutroPending(state: SilenceTrimState): void {
  state.outroPending = false;
  state.outroSilenceStartedAtMs = null;
}

/**
 * Pure live Smart Cue In state machine observing post-EQ/pre-fader VU.
 * - If `savedCueInSec` already exists, requests one seek jump to it (capped at `maxCueInSec`).
 * - Otherwise watches 0..maxCueInSec for initial silence (< 0.035) and records `attack - 0.25 s`.
 */
export function stepSmartCueIn(
  state: SilenceTrimState,
  input: {
    timeSec: number;
    vu: number;
    inhibited: boolean;
    enabled?: boolean;
    maxCueInSec?: number;
  }
): { seekToSec: number | null; persistCueInSec: number | null } {
  if (input.enabled === false || input.inhibited) {
    return { seekToSec: null, persistCueInSec: null };
  }

  const maxSec = resolveMaxCueInSec(input.maxCueInSec);

  if (state.savedCueInSec !== null && state.savedCueInSec > 0) {
    if (!state.appliedSavedCue) {
      state.appliedSavedCue = true;
      state.cueInDone = true;
      const target = Math.min(maxSec, Math.max(0, state.savedCueInSec));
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
    if (input.timeSec >= maxSec) {
      state.cueInDone = true;
      if (state.cueInSawInitialSilence) {
        state.savedCueInSec = maxSec;
        return { seekToSec: null, persistCueInSec: maxSec };
      }
    }
    return { seekToSec: null, persistCueInSec: null };
  }

  // First audio attack detected
  state.cueInDone = true;
  if (state.cueInSawInitialSilence) {
    const cueIn = computeCueInJumpSec(Math.min(input.timeSec, maxSec), maxSec);
    if (cueIn > 0) {
      state.savedCueInSec = cueIn;
      return { seekToSec: null, persistCueInSec: cueIn };
    }
  }
  return { seekToSec: null, persistCueInSec: null };
}

/**
 * Pure Smart Outro detector: in the last 35 s of an active track, triggers early transition
 * when VU remains < 0.04 (-34 dBFS) for 2.2 s consecutively while playback advances.
 * Keeps `outroPending = true` until the engine confirms the transition (`clearOutroPending`).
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
    enabled?: boolean;
    timeSec?: number;
  }
): { shouldExitEarly: boolean } {
  if (input.enabled === false) {
    resetSmartOutro(state);
    return { shouldExitEarly: false };
  }

  if (input.inhibited) {
    state.outroSilenceStartedAtMs = null;
    state.outroPending = false;
    return { shouldExitEarly: false };
  }

  const inOutroWindow =
    input.remainingSec > 0 &&
    input.remainingSec <= SMART_OUTRO_WINDOW_SEC &&
    input.elapsedSec >= 3 &&
    input.durationSec > 10;

  if (!inOutroWindow) {
    state.outroSilenceStartedAtMs = null;
    state.outroPending = false;
    state.lastOutroTimeSec = null;
    state.lastOutroAdvanceMs = null;
    return { shouldExitEarly: false };
  }

  const playbackSec = input.timeSec ?? input.elapsedSec;
  if (state.lastOutroTimeSec !== null) {
    const wallAdvanceSec = Math.max(0, (input.nowMs - (state.lastOutroAdvanceMs ?? input.nowMs)) / 1000);
    if (playbackSec < state.lastOutroTimeSec - 0.5 || playbackSec - state.lastOutroTimeSec > wallAdvanceSec + 2) {
      // User sought backwards inside the outro window: restart detection cleanly.
      resetSmartOutro(state);
      state.lastOutroTimeSec = playbackSec;
      state.lastOutroAdvanceMs = input.nowMs;
      return { shouldExitEarly: false };
    }
    if (playbackSec > state.lastOutroTimeSec + 0.01) {
      state.lastOutroTimeSec = playbackSec;
      state.lastOutroAdvanceMs = input.nowMs;
    } else {
      // Playback stalled / buffering: preserve an already confirmed outroPending, otherwise ignore low VU.
      if (state.outroPending) {
        return { shouldExitEarly: true };
      }
      state.outroSilenceStartedAtMs = null;
      return { shouldExitEarly: false };
    }
  } else {
    state.lastOutroTimeSec = playbackSec;
    state.lastOutroAdvanceMs = input.nowMs;
  }

  if (state.outroPending) {
    return { shouldExitEarly: true };
  }

  if (state.outroTriggered) {
    return { shouldExitEarly: false };
  }

  if (input.vu < SMART_OUTRO_VU_THRESHOLD) {
    if (state.outroSilenceStartedAtMs === null) {
      state.outroSilenceStartedAtMs = input.nowMs;
    }
    if (input.nowMs - state.outroSilenceStartedAtMs >= SMART_OUTRO_HOLD_MS) {
      state.outroTriggered = true;
      state.outroPending = true;
      return { shouldExitEarly: true };
    }
    return { shouldExitEarly: false };
  }

  state.outroSilenceStartedAtMs = null;
  return { shouldExitEarly: false };
}
