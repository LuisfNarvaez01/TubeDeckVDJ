export interface TempoDeviation {
  shifted: boolean;
  deltaPercent: number;
  deltaPercentText: string;
  deltaBpm: number | null;
  deltaBpmText: string | null;
  originalBpmText: string | null;
}

/**
 * Formats how far a deck's current tempo sits from the song's original BPM.
 */
export function formatTempoDeviation(
  originalBpm: number | null,
  pitchPercent: number
): TempoDeviation {
  const cleanPitch = Number.isFinite(pitchPercent) ? pitchPercent : 0;
  const shifted = Math.abs(cleanPitch) >= 0.05;
  const roundedPct = Number(cleanPitch.toFixed(1));
  const deltaPercentText = `${roundedPct > 0 ? '+' : ''}${roundedPct.toFixed(1)}%`;

  if (typeof originalBpm === 'number' && Number.isFinite(originalBpm) && originalBpm > 0) {
    const deltaBpm = Number((originalBpm * (cleanPitch / 100)).toFixed(1));
    const deltaBpmText = `${deltaBpm > 0 ? '+' : ''}${deltaBpm.toFixed(1)} BPM`;
    return {
      shifted,
      deltaPercent: roundedPct,
      deltaPercentText,
      deltaBpm,
      deltaBpmText,
      originalBpmText: `${originalBpm.toFixed(1)} BPM`
    };
  }

  return {
    shifted,
    deltaPercent: roundedPct,
    deltaPercentText,
    deltaBpm: null,
    deltaBpmText: null,
    originalBpmText: null
  };
}

export interface AutoBeatMatchCheck {
  shouldMatch: boolean;
  targetPitchPercent: number;
}

/**
 * Only applies temporary transition beat-matching when both tracks have confident,
 * realistic BPMs within +-6% so noisy detections or buffering never force SYNC.
 */
export function shouldAutoBeatMatchTransition(
  outgoing: { bpm: number | null; bpmConfidence?: number | null; pitchPercent: number },
  incoming: { bpm: number | null; bpmConfidence?: number | null }
): AutoBeatMatchCheck {
  const outBpm = outgoing.bpm;
  const inBpm = incoming.bpm;
  const outConf = outgoing.bpmConfidence ?? 0;
  const inConf = incoming.bpmConfidence ?? 0;
  if (
    typeof outBpm !== 'number' ||
    typeof inBpm !== 'number' ||
    !Number.isFinite(outBpm) ||
    !Number.isFinite(inBpm) ||
    outBpm < 60 ||
    outBpm > 200 ||
    inBpm < 60 ||
    inBpm > 200 ||
    outConf < 0.45 ||
    inConf < 0.45
  ) {
    return { shouldMatch: false, targetPitchPercent: 0 };
  }
  const targetEffectiveBpm = outBpm * (1 + (Number.isFinite(outgoing.pitchPercent) ? outgoing.pitchPercent : 0) / 100);
  const ratio = targetEffectiveBpm / inBpm;
  if (!Number.isFinite(ratio) || Math.abs(ratio - 1) > 0.06) {
    return { shouldMatch: false, targetPitchPercent: 0 };
  }
  const targetPitchPercent = Number(((ratio - 1) * 100).toFixed(1));
  return { shouldMatch: Math.abs(targetPitchPercent) >= 0.1, targetPitchPercent };
}

/**
 * Smoothly glides temporary transition pitch bend back to 0.0% after the mix completes.
 */
export function stepTempoReturnPitch(
  startPitchPercent: number,
  elapsedMs: number,
  durationMs = 4000
): { pitchPercent: number; done: boolean } {
  if (!Number.isFinite(startPitchPercent) || Math.abs(startPitchPercent) < 0.05) {
    return { pitchPercent: 0, done: true };
  }
  const p = Math.min(1, Math.max(0, elapsedMs / Math.max(1, durationMs)));
  if (p >= 1) {
    return { pitchPercent: 0, done: true };
  }
  const smooth = p * p * (3 - 2 * p);
  const pitchPercent = Number((startPitchPercent * (1 - smooth)).toFixed(1));
  return { pitchPercent: Math.abs(pitchPercent) < 0.05 ? 0 : pitchPercent, done: false };
}

/**
 * Smoothly glides temporary transition loudness gain back to 1.0 after the mix finishes.
 */
export function stepGainReturn(
  startGain: number,
  elapsedMs: number,
  durationMs = 3000
): { gain: number; done: boolean } {
  if (!Number.isFinite(startGain) || Math.abs(startGain - 1) < 0.005) {
    return { gain: 1, done: true };
  }
  const p = Math.min(1, Math.max(0, elapsedMs / Math.max(1, durationMs)));
  if (p >= 1) {
    return { gain: 1, done: true };
  }
  const smooth = p * p * (3 - 2 * p);
  const gain = Number((startGain + (1 - startGain) * smooth).toFixed(4));
  return { gain: Math.abs(gain - 1) < 0.005 ? 1 : gain, done: false };
}

/**
 * Computes a gentle per-deck gain multiplier during a transition so the incoming track
 * matches the outgoing track's loudness without sudden volume drops or spikes.
 */
export function computeTransitionGainMatch(
  outgoingLoudness: number | null,
  incomingLoudness: number | null
): number {
  if (
    typeof outgoingLoudness !== 'number' ||
    typeof incomingLoudness !== 'number' ||
    !Number.isFinite(outgoingLoudness) ||
    !Number.isFinite(incomingLoudness) ||
    outgoingLoudness <= 0.03 ||
    incomingLoudness <= 0.03
  ) {
    return 1;
  }
  const raw = outgoingLoudness / incomingLoudness;
  return Number(Math.min(1.28, Math.max(0.78, raw)).toFixed(4));
}

export interface BpmSampleGateState {
  lastTrackTimeSec: number;
  lastWallMs: number;
}

/**
 * Prevents internet buffering stalls from polluting BPM autocorrelation:
 * skips frames where track audio clock is stalled and resets the window after seeks or stalls.
 */
export function evaluateBpmSampleGate(
  state: BpmSampleGateState,
  trackTimeSec: number,
  nowMs: number
): { accept: boolean; reset: boolean } {
  if (!Number.isFinite(trackTimeSec) || trackTimeSec < 0) {
    return { accept: false, reset: false };
  }
  if (state.lastTrackTimeSec < 0) {
    return { accept: true, reset: false };
  }
  if (trackTimeSec < state.lastTrackTimeSec - 0.02 || trackTimeSec - state.lastTrackTimeSec > 0.5) {
    return { accept: true, reset: true };
  }
  if (trackTimeSec <= state.lastTrackTimeSec + 0.005) {
    return { accept: false, reset: false };
  }
  if (nowMs - state.lastWallMs > 400) {
    return { accept: true, reset: true };
  }
  return { accept: true, reset: false };
}
