export interface FaderStartInput {
  faderStartEnabled: boolean;
  manual: boolean;
  prevFader: number;
  nextFader: number;
  hasTrack: boolean;
  isPlaying: boolean;
}

export type FaderStartAction = 'play' | 'cue-pause' | null;

/**
 * Evaluates whether a channel fader move should trigger Fader Start / Cue-Pause.
 * Triggers only when `faderStartEnabled` and `manual` are both true (never on
 * programmatic crossfades or MIDI automation).
 */
export function evaluateFaderStart(input: FaderStartInput): FaderStartAction {
  if (!input.faderStartEnabled || !input.manual || !input.hasTrack) {
    return null;
  }
  const wasClosed = input.prevFader <= 0.02;
  const isClosed = input.nextFader <= 0.02;
  if (wasClosed && !isClosed && !input.isPlaying) {
    return 'play';
  }
  if (!wasClosed && isClosed && input.isPlaying) {
    return 'cue-pause';
  }
  return null;
}
