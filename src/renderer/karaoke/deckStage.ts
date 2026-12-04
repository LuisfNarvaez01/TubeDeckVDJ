/**
 * Karaoke stage of one deck, between trim and EQ: vocal reduction (centre band cancelled,
 * bass and highs kept) and pitch shift of −4…+4 semitones without changing the tempo.
 * With both off the signal goes straight through (no latency, no extra processing).
 */
import { MAX_SEMITONES } from './pitchShiftCore';

export interface KaraokeDeckStage {
  input: GainNode;
  output: GainNode;
  setPitch(semitones: number): Promise<void>;
  setVocalReduction(on: boolean): void;
  getPitch(): number;
  isVocalReduction(): boolean;
}

const workletLoads = new WeakMap<BaseAudioContext, Promise<void>>();

async function loadWorklet(ctx: AudioContext): Promise<void> {
  let p = workletLoads.get(ctx);
  if (!p) {
    p = import('./workletUrl').then((m) => ctx.audioWorklet.addModule(m.default));
    workletLoads.set(ctx, p);
    p.catch(() => workletLoads.delete(ctx));
  }
  return p;
}

const RAMP = 0.02;
function level(g: GainNode, v: number, ctx: AudioContext): void {
  g.gain.setTargetAtTime(v, ctx.currentTime, RAMP);
}

export function createKaraokeStage(ctx: AudioContext): KaraokeDeckStage {
  const input = ctx.createGain();
  const mid = ctx.createGain();
  const output = ctx.createGain();
  const vBypass = ctx.createGain();
  const pBypass = ctx.createGain();
  input.connect(vBypass);
  vBypass.connect(mid);
  mid.connect(pBypass);
  pBypass.connect(output);

  let vocalOut: GainNode | null = null;
  let pitchNode: AudioWorkletNode | null = null;
  let pitchOut: GainNode | null = null;
  let semitones = 0;
  let vocal = false;

  const buildVocal = (): GainNode | null => {
    if (vocalOut) return vocalOut;
    if (typeof ctx.createChannelSplitter !== 'function' || typeof ctx.createChannelMerger !== 'function') return null;
    const split = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    const center = ctx.createGain();
    center.gain.value = 0.5;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 200;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4000;
    const invert = ctx.createGain();
    invert.gain.value = -1;
    input.connect(split);
    split.connect(center, 0);
    split.connect(center, 1);
    center.connect(hp);
    hp.connect(lp);
    lp.connect(invert);
    split.connect(merge, 0, 0);
    split.connect(merge, 1, 1);
    invert.connect(merge, 0, 0);
    invert.connect(merge, 0, 1);
    vocalOut = ctx.createGain();
    vocalOut.gain.value = 0;
    merge.connect(vocalOut);
    vocalOut.connect(mid);
    return vocalOut;
  };

  return {
    input,
    output,
    getPitch: () => semitones,
    isVocalReduction: () => vocal,
    setVocalReduction(on) {
      vocal = on;
      const out = on ? buildVocal() : vocalOut;
      if (on && !out) {
        vocal = false;
        return;
      }
      level(vBypass, on ? 0 : 1, ctx);
      if (out) level(out, on ? 1 : 0, ctx);
    },
    async setPitch(value) {
      semitones = Math.max(-MAX_SEMITONES, Math.min(MAX_SEMITONES, Math.round(value)));
      if (semitones !== 0 && !pitchNode) {
        await loadWorklet(ctx);
        pitchNode = new AudioWorkletNode(ctx, 'proyecta-pitch-shift', { outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
        pitchOut = ctx.createGain();
        pitchOut.gain.value = 0;
        mid.connect(pitchNode);
        pitchNode.connect(pitchOut);
        pitchOut.connect(output);
      }
      if (pitchNode && pitchOut) {
        pitchNode.parameters.get('semitones')?.setTargetAtTime(semitones, ctx.currentTime, 0.01);
        level(pBypass, semitones === 0 ? 1 : 0, ctx);
        level(pitchOut, semitones === 0 ? 0 : 1, ctx);
      }
    }
  };
}
