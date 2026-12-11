export class BpmAndWaveformEngine {
  private tapTimestampsMs: number[] = [];

  computeWaveformPeaks(channelData: Float32Array, buckets = 200): number[] {
    if (buckets <= 0) return [];
    if (channelData.length === 0) return new Array<number>(buckets).fill(0);

    const step = channelData.length / buckets;
    const rawPeaks = new Array<number>(buckets).fill(0);
    let maxPeak = 0;

    for (let i = 0; i < buckets; i += 1) {
      const start = Math.floor(i * step);
      const end = Math.max(start + 1, Math.floor((i + 1) * step));
      let peak = 0;
      for (let j = start; j < end && j < channelData.length; j += 1) {
        const abs = Math.abs(channelData[j]);
        if (abs > peak) peak = abs;
      }
      rawPeaks[i] = peak;
      if (peak > maxPeak) maxPeak = peak;
    }

    if (maxPeak === 0) return rawPeaks;
    return rawPeaks.map((v) => Number((v / maxPeak).toFixed(4)));
  }

  detectBpmFromEnergyHistory(
    energySamples: number[],
    sampleIntervalSec: number
  ): number | null {
    return this.estimateBpmFromEnergyHistory(energySamples, sampleIntervalSec)?.bpm ?? null;
  }

  estimateBpmFromEnergyHistory(
    energySamples: number[],
    sampleIntervalSec: number
  ): { bpm: number; confidence: number } | null {
    if (energySamples.length < 30 || sampleIntervalSec <= 0) {
      return null;
    }

    const minLag = Math.max(1, Math.floor(60 / (180 * sampleIntervalSec)));
    const maxLag = Math.min(
      Math.floor(energySamples.length / 2),
      Math.ceil(60 / (70 * sampleIntervalSec))
    );
    if (maxLag <= minLag) return null;

    let maxVal = -Infinity;
    let minVal = Infinity;
    for (const v of energySamples) {
      if (v > maxVal) maxVal = v;
      if (v < minVal) minVal = v;
    }
    if (maxVal <= 0 || maxVal - minVal <= 1e-7) return null;

    // Buffering silence dropouts create near-zero plateaus amid music; skip noisy partial buffers.
    const dropoutThreshold = maxVal * 0.005;
    let silentCount = 0;
    for (const v of energySamples) {
      if (v <= dropoutThreshold) silentCount += 1;
    }
    if (silentCount / energySamples.length > 0.45) return null;

    // Positive onset flux highlights beat attacks rather than sustained bass notes or buffering plateaus.
    const flux = new Array<number>(energySamples.length);
    flux[0] = Math.max(0, energySamples[0] - minVal);
    for (let i = 1; i < energySamples.length; i += 1) {
      flux[i] = Math.max(0, energySamples[i] - energySamples[i - 1]);
    }

    let mean = 0;
    for (const s of flux) mean += s;
    mean /= flux.length;
    const variance = flux.reduce((sum, value) => sum + (value - mean) ** 2, 0);
    if (variance <= Number.EPSILON * flux.length) return null;

    const normCorrAtLag = (lag: number): number => {
      const n = flux.length - lag;
      if (n <= 0) return -Infinity;
      let cov = 0;
      let leftEnergy = 0;
      let rightEnergy = 0;
      for (let i = 0; i < n; i += 1) {
        const a = flux[i] - mean;
        const b = flux[i + lag] - mean;
        cov += a * b;
        leftEnergy += a * a;
        rightEnergy += b * b;
      }
      const denom = Math.sqrt(leftEnergy * rightEnergy);
      return denom > 0 ? cov / denom : -Infinity;
    };

    let bestLag = -1;
    let bestNorm = -Infinity;
    const normByLag = new Map<number, number>();

    for (let lag = minLag; lag <= maxLag; lag += 1) {
      const norm = normCorrAtLag(lag);
      normByLag.set(lag, norm);
      if (norm > bestNorm) {
        bestNorm = norm;
        bestLag = lag;
      }
    }

    if (bestLag <= 0 || bestNorm <= 0) return null;

    // Fold half-tempo readings (< 76 BPM from half-note kick-only grooves) up to the double groove (<= 155 BPM)
    // and fold double-tempo readings (> 148 BPM) down when the sub-harmonic pulse is strong.
    let chosenLag = bestLag;
    let chosenNorm = bestNorm;
    const rawBpm = 60 / (bestLag * sampleIntervalSec);
    if (rawBpm < 76) {
      const halfLag = Math.round(bestLag / 2);
      if (halfLag >= minLag && halfLag <= maxLag && 60 / (halfLag * sampleIntervalSec) <= 155) {
        const halfNorm = normByLag.get(halfLag) ?? normCorrAtLag(halfLag);
        if (halfNorm >= bestNorm * 0.62) {
          chosenLag = halfLag;
          chosenNorm = halfNorm;
        }
      }
    } else if (rawBpm > 148 && 2 * bestLag <= maxLag) {
      const doubleLag = 2 * bestLag;
      const doubleNorm = normByLag.get(doubleLag) ?? normCorrAtLag(doubleLag);
      if (doubleNorm >= bestNorm * 0.78) {
        chosenLag = doubleLag;
        chosenNorm = doubleNorm;
      }
    }

    const bpm = 60 / (chosenLag * sampleIntervalSec);
    const confidence = Math.max(0, Math.min(1, chosenNorm));
    return { bpm: Number(bpm.toFixed(1)), confidence };
  }

  recordTap(timestampMs: number): number | null {
    if (
      this.tapTimestampsMs.length > 0 &&
      timestampMs - this.tapTimestampsMs[this.tapTimestampsMs.length - 1] > 2500
    ) {
      this.tapTimestampsMs = [];
    }

    this.tapTimestampsMs.push(timestampMs);
    if (this.tapTimestampsMs.length > 8) {
      this.tapTimestampsMs.shift();
    }

    if (this.tapTimestampsMs.length < 2) {
      return null;
    }

    let intervalSum = 0;
    for (let i = 1; i < this.tapTimestampsMs.length; i += 1) {
      intervalSum += this.tapTimestampsMs[i] - this.tapTimestampsMs[i - 1];
    }
    const avgMs = intervalSum / (this.tapTimestampsMs.length - 1);
    if (avgMs <= 0) return null;

    const bpm = 60_000 / avgMs;
    return Number(Math.min(220, Math.max(40, bpm)).toFixed(1));
  }

  resetTap(): void {
    this.tapTimestampsMs = [];
  }

  getTapCount(nowMs = performance.now()): number {
    if (
      this.tapTimestampsMs.length > 0 &&
      nowMs - this.tapTimestampsMs[this.tapTimestampsMs.length - 1] > 2500
    ) {
      return 0;
    }
    return this.tapTimestampsMs.length;
  }

  adjustHalfDouble(bpm: number, factor: 0.5 | 2): number {
    const next = bpm * factor;
    return Number(Math.min(240, Math.max(40, next)).toFixed(1));
  }

  computeSyncPlaybackRate(slaveBpm: number, targetMasterBpm: number): number {
    if (slaveBpm <= 0 || targetMasterBpm <= 0) return 1;
    const rate = targetMasterBpm / slaveBpm;
    return Math.min(1.5, Math.max(0.5, Number(rate.toFixed(4))));
  }
}

