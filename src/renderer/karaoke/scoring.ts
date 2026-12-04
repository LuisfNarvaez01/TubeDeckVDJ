import { pitchClass } from './yin';

/**
 * Show score (a game, not a professional rating): voice present while the lyric lines run,
 * the voice's pitch class against the song's dominant chroma, and the applause at the end.
 */

/** Chroma (12 pitch classes) from a deck spectrum in dB (AnalyserNode.getFloatFrequencyData). */
export function chromaFromSpectrum(freqDb: Float32Array, sampleRate: number, fftSize: number): number[] {
  const chroma = new Array<number>(12).fill(0);
  const binHz = sampleRate / fftSize;
  const first = Math.max(1, Math.floor(65 / binHz));
  const last = Math.min(freqDb.length - 1, Math.ceil(2100 / binHz));
  for (let i = first; i <= last; i += 1) {
    const db = freqDb[i];
    if (!Number.isFinite(db) || db < -100) continue;
    chroma[pitchClass(i * binHz)] += Math.pow(10, db / 20);
  }
  const max = Math.max(...chroma);
  return max > 0 ? chroma.map((v) => v / max) : chroma;
}

/** The `n` strongest pitch classes (empty when the chroma is silent). */
export function dominantClasses(chroma: number[], n = 3): number[] {
  if (Math.max(...chroma) <= 0) return [];
  return chroma
    .map((v, pc) => ({ v, pc }))
    .sort((a, b) => b.v - a.v)
    .slice(0, n)
    .map((x) => x.pc);
}

export interface ScoreFrame {
  /** Mic level 0-1 (RMS). */
  rms: number;
  /** Voice pitch class, or null when the frame is not pitched. */
  voicePitchClass: number | null;
  /** A lyric line is running (always true when the song has no lyrics). */
  inLine: boolean;
  /** Dominant pitch classes of the track at this moment, or empty when unknown. */
  allowed: number[];
}

export interface ScoreResult {
  score: number;
  presence: number;
  pitch: number;
  applause: number;
}

export const VOICE_RMS = 0.02;
export const APPLAUSE_RMS = 0.1;

export class ScoreSession {
  private lineFrames = 0;
  private voicedFrames = 0;
  private pitched = 0;
  private inKey = 0;
  private applauseLevel = 0;

  push(f: ScoreFrame): void {
    if (!f.inLine) return;
    this.lineFrames += 1;
    if (f.rms < VOICE_RMS) return;
    this.voicedFrames += 1;
    if (f.voicePitchClass !== null && f.allowed.length > 0) {
      this.pitched += 1;
      if (f.allowed.includes(f.voicePitchClass)) this.inKey += 1;
    }
  }

  /** Mic level measured 8 s after the song ends. */
  setApplause(level: number): void {
    this.applauseLevel = Math.max(0, level);
  }

  hasVoice(): boolean {
    return this.voicedFrames > 0;
  }

  result(): ScoreResult {
    const presence = this.lineFrames > 0 ? Math.min(1, this.voicedFrames / this.lineFrames) : 0;
    const raw = this.pitched > 0 ? this.inKey / this.pitched : 0;
    // three allowed classes out of 12: singing at random lands ~25%
    const pitch = Math.max(0, Math.min(1, (raw - 0.2) / 0.6));
    const applause = Math.min(1, this.applauseLevel / APPLAUSE_RMS);
    const score = Math.round(100 * (0.35 * presence + 0.5 * pitch + 0.15 * applause));
    return { score: Math.max(0, Math.min(100, score)), presence, pitch, applause };
  }
}

export type ScoringMode = 'mic' | 'audience' | 'off';
export type MicState = 'unknown' | 'ok' | 'none' | 'denied' | 'error';

/** Mic when there is one; otherwise the audience's 1-5 stars; nothing when scoring is off. */
export function decideScoringMode(scoringOn: boolean, mic: MicState): ScoringMode {
  if (!scoringOn) return 'off';
  return mic === 'ok' ? 'mic' : 'audience';
}

export function micFailureState(err: unknown): MicState {
  const name = (err as { name?: string } | null)?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'none';
  return 'error';
}

export const MIC_STATE_TEXT: Record<MicState, string> = {
  unknown: 'Sin comprobar',
  ok: 'Micrófono listo',
  none: 'Sin micrófono: el puntaje lo da el público',
  denied: 'Sin micrófono: el puntaje lo da el público (permiso negado)',
  error: 'Sin micrófono: el puntaje lo da el público'
};
