import { describe, expect, it, vi } from 'vitest';
import { KaraokeController, applauseLevel, type KaraokeApi, type OnAir } from '../../../src/renderer/karaoke/KaraokeController';
import { KaraokeLayer, MAX_FLOATING_REACTIONS } from '../../../src/renderer/karaoke/KaraokeLayer';
import { MicMonitor, probeMic } from '../../../src/renderer/karaoke/MicMonitor';
import { INITIAL_KARAOKE } from '../../../src/renderer/karaoke/useKaraokeStore';
import type { KaraokeSnapshot } from '../../../src/shared/types';

const VID = 'vid00000001';
const onAir = (timeSec: number, id = VID): OnAir => ({ videoId: id, title: 'Bichota', artist: 'Karol G', deck: 'A', timeSec, durationSec: 100 });

function api() {
  const actions: Array<Record<string, unknown>> = [];
  const mic: Array<Record<string, unknown>> = [];
  const a: KaraokeApi = {
    onAir: () => undefined,
    lyrics: async () => ({ success: true, data: { found: false, synced: null, offsetMs: 0 } }),
    action: async (x) => void actions.push(x),
    setMic: async (v) => void mic.push(v)
  };
  return { a, actions, mic };
}

function snap(over: Partial<KaraokeSnapshot> = {}): KaraokeSnapshot {
  return {
    ...INITIAL_KARAOKE,
    flags: { ...INITIAL_KARAOKE.flags, singers: true, scoring: true },
    singers: [{ id: 's1', origin: 'cloud', externalId: 'r1', name: 'Ana', table: '4', query: 'q', videoId: VID, state: 'singing', score: null, createdAt: 0 }],
    current: { singerId: 's1', countdownEndsAt: Date.now() - 1 },
    ...over
  };
}

describe('mic detection', () => {
  it('no input device → none; denied permission → denied', async () => {
    expect(await probeMic({ enumerateDevices: async () => [{ kind: 'audiooutput' } as MediaDeviceInfo], getUserMedia: async () => ({}) as MediaStream })).toBe('none');
    expect(await probeMic(undefined)).toBe('none');
    const m = new MicMonitor();
    const denied = await m.start('', {
      enumerateDevices: async () => [{ kind: 'audioinput' } as MediaDeviceInfo],
      getUserMedia: async () => {
        throw Object.assign(new Error('x'), { name: 'NotAllowedError' });
      }
    });
    expect(denied).toBe('denied');
  });
});

describe('KaraokeController scoring flow', () => {
  it('without a mic it reports noMic and finishes the turn with a null score (the audience votes)', async () => {
    const { a, actions, mic } = api();
    const ctl = new KaraokeController(a, {
      start: async () => 'none',
      read: () => null,
      stop: () => undefined
    } as unknown as MicMonitor);
    ctl.setSnapshot(snap({ noMic: true }));
    ctl.tick(1000, onAir(5));
    ctl.tick(1100, onAir(6));
    ctl.tick(1200, null); // the song left the air
    expect(actions).toEqual([{ type: 'finish', id: 's1', score: null }]);
    void mic;
  });

  it('a failing getUserMedia reports noMic to Settings and falls back to the audience', async () => {
    const { a, actions, mic } = api();
    const ctl = new KaraokeController(a, { start: async () => 'denied', read: () => null, stop: () => undefined } as unknown as MicMonitor);
    ctl.setSnapshot(snap());
    await Promise.resolve();
    await Promise.resolve();
    expect(mic).toContainEqual({ noMic: true });
    expect(ctl.getMicState()).toBe('denied');
    ctl.tick(1000, onAir(5));
    ctl.tick(1100, null);
    expect(actions).toEqual([{ type: 'finish', id: 's1', score: null }]);
  });

  it('with a mic it sings, waits for the applause window and sends a 0-100 score', () => {
    const { a, actions } = api();
    let level = 0.2;
    const ctl = new KaraokeController(a, { start: async () => 'ok', read: () => ({ rms: level, voicePitchClass: 9 }), stop: () => undefined } as unknown as MicMonitor);
    ctl.attachAudio(() => {
      const db = new Float32Array(8192).fill(-120);
      db[Math.round((220 * 16384) / 48000)] = -10;
      return { db, sampleRate: 48000, fftSize: 16384 };
    });
    ctl.setSnapshot(snap());
    let t = 1000;
    for (let i = 0; i < 40; i += 1) ctl.tick((t += 60), onAir(5 + i / 10));
    ctl.tick((t += 60), null); // song over: applause window opens
    expect(actions).toEqual([]);
    level = 0.15;
    for (let i = 0; i < 20; i += 1) ctl.tick((t += 60), null);
    ctl.tick((t += 8000), null);
    expect(actions).toHaveLength(1);
    const done = actions[0] as { score: number };
    expect(done.score).toBeGreaterThan(50);
    expect(done.score).toBeLessThanOrEqual(100);
  });

  it('applause level is the mean of the louder half', () => {
    expect(applauseLevel([])).toBe(0);
    expect(applauseLevel([0, 0, 0.2, 0.2])).toBeCloseTo(0.2);
  });
});

describe('Screen 2 layer', () => {
  it('caps floating reactions at 12 and ignores ids outside the list', () => {
    const layer = new KaraokeLayer();
    for (let i = 0; i < 40; i += 1) layer.addReaction('fire');
    expect(layer.floatingCount()).toBe(MAX_FLOATING_REACTIONS);
    layer.addReaction('not-a-reaction');
    layer.addReaction('<b>');
    expect(layer.floatingCount()).toBe(12);
  });

  it('only shows reactions when the switch is on', () => {
    const { a } = api();
    const ctl = new KaraokeController(a);
    ctl.addReaction('fire');
    expect(ctl.layer.floatingCount()).toBe(0);
    ctl.setSnapshot({ ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, reactions: true } });
    ctl.addReaction('fire');
    expect(ctl.layer.floatingCount()).toBe(1);
  });

  it('draws without throwing on a fake 2D context, with reduced motion too', () => {
    const calls: string[] = [];
    const ctx = new Proxy({}, {
      get: (_t, p: string) => {
        if (p === 'measureText') return () => ({ width: 100 });
        if (p === 'createLinearGradient') return () => ({ addColorStop: () => undefined });
        return (..._a: unknown[]) => void calls.push(p);
      },
      set: () => true
    }) as unknown as CanvasRenderingContext2D;
    const layer = new KaraokeLayer();
    layer.setLyrics([{ timeMs: 0, text: 'hola' }, { timeMs: 3000, text: 'mundo' }]);
    layer.setLyricTime(1000);
    layer.setSnapshot(snap({ voting: { kind: 'duel', endsAt: Date.now() + 5000, a: 'Ana', b: 'Beto' }, result: { id: 'r', kind: 'score', at: 0, singer: 'Ana', score: 80, source: 'mic' }, recap: { at: 1, top: [{ name: 'Ana', score: 80 }], songs: [{ title: 'x', count: 2 }] }, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } }));
    layer.addReaction('love');
    expect(layer.draw(ctx, 1000, 1280, 720)).toBe(true);
    layer.setReducedMotion(true);
    expect(layer.draw(ctx, 1500, 1280, 720)).toBe(true);
    vi.useRealTimers();
  });
});
