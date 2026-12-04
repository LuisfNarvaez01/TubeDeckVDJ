/// <reference lib="webworker" />
import { PitchShiftCore } from './pitchShiftCore';

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class ProyectaPitchShift extends AudioWorkletProcessor {
  private readonly core = new PitchShiftCore(2);

  static get parameterDescriptors(): Array<{ name: string; defaultValue: number; minValue: number; maxValue: number; automationRate: string }> {
    return [{ name: 'semitones', defaultValue: 0, minValue: -4, maxValue: 4, automationRate: 'k-rate' }];
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    this.core.setSemitones(params.semitones[0] ?? 0);
    const input = inputs[0] ?? [];
    const ins = out.map((_, ch) => input[ch] ?? input[0] ?? new Float32Array(out[0].length));
    this.core.process(ins, out);
    return true;
  }
}

registerProcessor('proyecta-pitch-shift', ProyectaPitchShift as unknown as new () => AudioWorkletProcessor);
