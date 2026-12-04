/**
 * Real-time pitch shift that keeps the tempo: two read taps move through a delay line and
 * cross-fade with sin² windows (the classic "rotating tap" shifter). Pure maths, shared by
 * the AudioWorklet and the tests.
 */
export const MAX_SEMITONES = 4;

export function semitonesToRatio(semitones: number): number {
  const clamped = Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, semitones));
  return 2 ** (clamped / 12);
}

export class PitchShiftCore {
  private readonly size = 8192;
  private readonly windowSize: number;
  private readonly rings: Float32Array[];
  private write = 0;
  private phase = 0;
  ratio = 1;

  constructor(channels: number, windowSize = 2048) {
    this.windowSize = windowSize;
    this.rings = Array.from({ length: channels }, () => new Float32Array(this.size));
  }

  setSemitones(semitones: number): void {
    this.ratio = semitonesToRatio(semitones);
  }

  /** `inputs` and `outputs` have the same channel count and length. */
  process(inputs: Float32Array[], outputs: Float32Array[]): void {
    const frames = outputs[0]?.length ?? 0;
    const step = (1 - this.ratio) / this.windowSize;
    for (let n = 0; n < frames; n += 1) {
      for (let ch = 0; ch < this.rings.length; ch += 1) this.rings[ch][this.write] = inputs[ch]?.[n] ?? 0;
      this.phase += step;
      this.phase -= Math.floor(this.phase);
      for (let ch = 0; ch < this.rings.length; ch += 1) {
        let acc = 0;
        for (let tap = 0; tap < 2; tap += 1) {
          const p = (this.phase + tap * 0.5) % 1;
          const delay = p * this.windowSize;
          const w = Math.sin(Math.PI * p);
          let pos = this.write - delay;
          if (pos < 0) pos += this.size;
          const i0 = Math.floor(pos);
          const frac = pos - i0;
          const ring = this.rings[ch];
          const a = ring[i0 % this.size];
          const b = ring[(i0 + 1) % this.size];
          acc += (a + (b - a) * frac) * w * w;
        }
        outputs[ch][n] = acc;
      }
      this.write = (this.write + 1) % this.size;
    }
  }
}
