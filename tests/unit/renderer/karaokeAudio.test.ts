import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { AudioDspEngine } from '../../../src/renderer/audio/AudioDspEngine';
import {
  attachKaraokeEngine,
  setDeckPitch,
  setDeckVocalReduction,
  useKaraokeAudioStore
} from '../../../src/renderer/karaoke/karaokeAudio';
import { useDeckStore } from '../../../src/renderer/store/useDeckStore';
import { PitchShiftCore } from '../../../src/renderer/karaoke/pitchShiftCore';
import { ScoreSession, chromaFromSpectrum, decideScoringMode, dominantClasses, micFailureState } from '../../../src/renderer/karaoke/scoring';
import { pitchClass, yinPitch } from '../../../src/renderer/karaoke/yin';

const SR = 48000;
function sine(hz: number, n = 2048, amp = 0.5, phase = 0): Float32Array {
  const b = new Float32Array(n);
  for (let i = 0; i < n; i += 1) b[i] = amp * Math.sin(2 * Math.PI * hz * (i / SR) + phase);
  return b;
}

describe('YIN on a synthetic sine', () => {
  it.each([110, 220, 261.63, 440, 880])('detects %s Hz within 1%', (hz) => {
    const est = yinPitch(sine(hz), SR);
    expect(est).not.toBeNull();
    expect(Math.abs(est!.hz - hz) / hz).toBeLessThan(0.01);
    expect(est!.clarity).toBeGreaterThan(0.9);
  });

  it('says nothing for silence and for noise', () => {
    expect(yinPitch(new Float32Array(2048), SR)).toBeNull();
    const noise = new Float32Array(2048).map(() => Math.random() * 2 - 1);
    const est = yinPitch(noise, SR);
    expect(est === null || est.clarity < 0.7).toBe(true);
  });

  it('maps frequencies to pitch classes (A = 9, C4 = 0)', () => {
    expect(pitchClass(440)).toBe(9);
    expect(pitchClass(261.63)).toBe(0);
    expect(pitchClass(466.16)).toBe(10);
  });
});

describe('score: voice, pitch against the track chroma, applause', () => {
  it('finds the dominant classes of a deck spectrum', () => {
    const fft = 16384;
    const db = new Float32Array(fft / 2).fill(-120);
    for (const hz of [220, 277.18, 329.63]) db[Math.round((hz * fft) / SR)] = -20; // A, C#, E
    const classes = dominantClasses(chromaFromSpectrum(db, SR, fft), 3).sort((a, b) => a - b);
    expect(classes).toEqual([1, 4, 9]);
  });

  it('a singer in key scores high and one out of key scores low', () => {
    const allowed = [9, 1, 4];
    const good = new ScoreSession();
    const bad = new ScoreSession();
    for (let i = 0; i < 200; i += 1) {
      good.push({ rms: 0.1, voicePitchClass: allowed[i % 3], inLine: true, allowed });
      bad.push({ rms: 0.1, voicePitchClass: 6, inLine: true, allowed });
    }
    good.setApplause(0.12);
    bad.setApplause(0);
    expect(good.result().score).toBeGreaterThan(90);
    expect(bad.result().score).toBeLessThan(40);
    expect(good.result().pitch).toBeGreaterThan(bad.result().pitch);
  });

  it('silence during the lyrics scores about zero; frames outside lines are ignored', () => {
    const s = new ScoreSession();
    for (let i = 0; i < 100; i += 1) s.push({ rms: 0.001, voicePitchClass: null, inLine: true, allowed: [0] });
    for (let i = 0; i < 100; i += 1) s.push({ rms: 0.3, voicePitchClass: 0, inLine: false, allowed: [0] });
    expect(s.result().score).toBe(0);
    expect(s.hasVoice()).toBe(false);
  });
});

describe('no microphone falls back to the audience', () => {
  it('chooses the scoring mode', () => {
    expect(decideScoringMode(false, 'ok')).toBe('off');
    expect(decideScoringMode(true, 'ok')).toBe('mic');
    expect(decideScoringMode(true, 'none')).toBe('audience');
    expect(decideScoringMode(true, 'denied')).toBe('audience');
    expect(decideScoringMode(true, 'error')).toBe('audience');
  });

  it('classifies getUserMedia failures', () => {
    expect(micFailureState({ name: 'NotAllowedError' })).toBe('denied');
    expect(micFailureState({ name: 'NotFoundError' })).toBe('none');
    expect(micFailureState(new Error('x'))).toBe('error');
  });
});

describe('pitch shift keeps the tempo', () => {
  function shifted(semitones: number, hz = 440): Float32Array {
    const core = new PitchShiftCore(1);
    core.setSemitones(semitones);
    const total = SR; // one second, in 128-sample blocks like an AudioWorklet
    const out = new Float32Array(total);
    const src = sine(hz, total, 0.5);
    for (let i = 0; i < total; i += 128) {
      const o = new Float32Array(128);
      core.process([src.subarray(i, i + 128)], [o]);
      out.set(o, i);
    }
    return out.subarray(total - 4096, total - 2048);
  }

  it.each([-4, -2, 2, 4])('%i semitones moves 440 Hz to the right pitch', (st) => {
    const est = yinPitch(shifted(st), SR);
    const expected = 440 * 2 ** (st / 12);
    expect(est).not.toBeNull();
    expect(Math.abs(est!.hz - expected) / expected).toBeLessThan(0.02);
  });

  it('is transparent at 0 and clamps beyond ±4', () => {
    const est = yinPitch(shifted(0), SR);
    expect(Math.abs(est!.hz - 440)).toBeLessThan(5);
    const core = new PitchShiftCore(1);
    core.setSemitones(12);
    expect(core.ratio).toBeCloseTo(2 ** (4 / 12), 6);
  });
});

describe('karaokeAudio engine sync', () => {
  beforeEach(() => {
    attachKaraokeEngine(null);
    useKaraokeAudioStore.setState({ pitch: { A: 0, B: 0 }, vocal: { A: false, B: false } });
    useDeckStore.getState().setDeckPatch('A', { keyShiftSemitones: 0 });
    useDeckStore.getState().setDeckPatch('B', { keyShiftSemitones: 0 });
  });

  it('re-applies stored pitch and vocal reduction when engine attaches and syncs keyShiftSemitones', async () => {
    await setDeckPitch('A', 2);
    setDeckVocalReduction('B', true);
    expect(useDeckStore.getState().decks.A.keyShiftSemitones).toBe(2);

    const setKaraokePitch = vi.fn(async () => {});
    const setVocalReduction = vi.fn();
    attachKaraokeEngine({
      setKaraokePitch,
      setVocalReduction
    } as unknown as AudioDspEngine);

    expect(setKaraokePitch).toHaveBeenCalledWith('A', 2);
    expect(setKaraokePitch).not.toHaveBeenCalledWith('B', expect.anything());
    expect(setVocalReduction).toHaveBeenCalledWith('A', false);
    expect(setVocalReduction).toHaveBeenCalledWith('B', true);
  });
});
