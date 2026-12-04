/** YIN pitch detection (de Cheveigné & Kawahara, 2002) for the singer's voice. */

export interface PitchEstimate {
  hz: number;
  /** 1 = very clear tone, 0 = noise. */
  clarity: number;
}

export function yinPitch(buf: Float32Array, sampleRate: number, threshold = 0.15, minHz = 70, maxHz = 1000): PitchEstimate | null {
  const half = Math.floor(buf.length / 2);
  const tauMax = Math.min(half - 1, Math.floor(sampleRate / minHz));
  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  if (tauMax <= tauMin + 2) return null;
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau += 1) {
    let sum = 0;
    for (let j = 0; j < half; j += 1) {
      const diff = buf[j] - buf[j + tau];
      sum += diff * diff;
    }
    d[tau] = sum;
  }
  // cumulative mean normalised difference
  const cm = new Float32Array(tauMax + 1);
  cm[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau += 1) {
    running += d[tau];
    cm[tau] = running === 0 ? 1 : (d[tau] * tau) / running;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t += 1) {
    if (cm[t] < threshold) {
      while (t + 1 <= tauMax && cm[t + 1] < cm[t]) t += 1;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;
  // parabolic interpolation around the minimum
  const a = cm[tau - 1];
  const b = cm[tau];
  const c = tau + 1 <= tauMax ? cm[tau + 1] : cm[tau];
  const denom = a - 2 * b + c;
  const better = denom !== 0 ? tau + (a - c) / (2 * denom) : tau;
  return { hz: sampleRate / better, clarity: Math.max(0, Math.min(1, 1 - cm[tau])) };
}

/** Pitch class 0-11 (C = 0) of a frequency. */
export function pitchClass(hz: number): number {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return ((midi % 12) + 12) % 12;
}
