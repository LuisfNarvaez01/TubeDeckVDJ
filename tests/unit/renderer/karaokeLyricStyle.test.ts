import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../../../src/main/services/DatabaseService';
import { LyricsService } from '../../../src/main/services/karaoke/LyricsService';
import { KaraokeController, type KaraokeApi, type OnAir } from '../../../src/renderer/karaoke/KaraokeController';
import { KaraokeLayer } from '../../../src/renderer/karaoke/KaraokeLayer';
import { INITIAL_KARAOKE, useKaraokeStore } from '../../../src/renderer/karaoke/useKaraokeStore';
import { computeLyricSafeBox, DEFAULT_LYRIC_STYLE, LYRIC_MODE_OPTIONS, sanitizeLyricStyle, wrapLyricLines } from '../../../src/renderer/karaoke/lyricStyle';
import { titleHasBakedLyrics } from '../../../src/renderer/karaoke/lrc';
import type { KaraokeLyricsResult, Result } from '../../../src/shared/types';

const SONG: OnAir = { videoId: 'vid00000001', title: 'Canción', artist: 'Artista', deck: 'A', timeSec: 5, durationSec: 180 };
const LYRIC: Result<KaraokeLyricsResult> = { success: true, data: { found: true, synced: '[00:00.00]\n[00:12.00]Primera línea\n[00:20.00]Segunda', offsetMs: 0 } };
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
function controller(lyrics: KaraokeApi['lyrics'] = async () => LYRIC) {
  const ctl = new KaraokeController({ lyrics, onAir: vi.fn(), action: vi.fn(), setMic: vi.fn() });
  ctl.setSnapshot({ ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } });
  return ctl;
}
beforeEach(() => useKaraokeStore.setState({ lyricsStatus: 'off', lyricStyle: DEFAULT_LYRIC_STYLE }));

describe('karaoke style and track lifecycle', () => {
  it('sanitizes persisted styles and wraps even unbroken very long lines', () => {
    expect(sanitizeLyricStyle({ mode: 'bad', size: 'bad' })).toEqual(DEFAULT_LYRIC_STYLE);
    const wrapped = wrapLyricLines('Palabra '.repeat(1000), 120, t => t.length * 10);
    expect(wrapped).toHaveLength(2);
    expect(wrapped.every(t => t.length * 10 <= 120)).toBe(true);
    expect(wrapLyricLines('x'.repeat(1000), 120, t => t.length * 10).every(t => t.length * 10 <= 120)).toBe(true);
  });

  it.each(LYRIC_MODE_OPTIONS.map(o => o.id))('centers %s at cx === w/2 without promo and shifts only when promoVisible is true', mode => {
    for (const [w, h] of [[1920, 1080], [1366, 768], [1280, 720]]) {
      const centered = computeLyricSafeBox(w, h);
      expect((centered.safeLeft + centered.safeRight) / 2).toBe(w / 2);
      expect(centered.safeBottom).toBeGreaterThan(computeLyricSafeBox(w, h, { qrVisible: false }).safeBottom);

      const withPromo = computeLyricSafeBox(w, h, { promoVisible: true, qrVisible: true });
      expect(withPromo.safeLeft).toBeGreaterThan(480);
      expect(withPromo.safeLeft).toBeGreaterThan(40 + w * 0.3);
      expect(withPromo.safeRight).toBeLessThan(w - h * 0.2 - 30);

      for (const promoVisible of [false, true] as const) {
        const safe = promoVisible ? withPromo : centered;
        for (const position of ['bottom', 'center', 'top'] as const) {
          const textCalls: Array<number[]> = [];
          const boxes: Array<number[]> = [];
          const ctx = new Proxy({}, { get: (_, p) => {
            if (p === 'measureText') return (t: string) => ({ width: t.length * 25 });
            if (p === 'createLinearGradient') return () => ({ addColorStop: vi.fn() });
            if (p === 'fillText' || p === 'strokeText') return (_t: string, ...args: number[]) => textCalls.push(args);
            if (p === 'roundRect') return (...args: number[]) => boxes.push(args);
            return vi.fn();
          }, set: () => true }) as CanvasRenderingContext2D;
          const layer = new KaraokeLayer();
          layer.setSnapshot({ ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } });
          layer.setLyricStyle({ ...DEFAULT_LYRIC_STYLE, mode, position, size: 'lg' });
          layer.setLyrics([{ timeMs: 0, text: 'Una línea muy larga '.repeat(100) }, { timeMs: 10_000, text: 'Siguiente' }]);
          layer.setLyricTime(5000);
          layer.setReducedMotion(true);
          expect(layer.draw(ctx, 1000, w, h, { promoVisible, qrVisible: true })).toBe(true);
          for (const [x, y, bw, bh] of boxes) {
            expect(x).toBeGreaterThanOrEqual(safe.safeLeft);
            expect(x + bw).toBeLessThanOrEqual(safe.safeRight);
            expect(y).toBeGreaterThanOrEqual(safe.safeTop);
            expect(y + bh).toBeLessThanOrEqual(h - safe.safeBottom);
            if (!promoVisible) {
              expect(x + bw / 2).toBe(w / 2);
            }
          }
          for (const [x, y, maxW] of textCalls) {
            expect(x - maxW / 2).toBeGreaterThanOrEqual(safe.safeLeft);
            expect(x + maxW / 2).toBeLessThanOrEqual(safe.safeRight);
            expect(y).toBeGreaterThanOrEqual(safe.safeTop);
            expect(y).toBeLessThanOrEqual(h - safe.safeBottom);
            if (!promoVisible) {
              expect(x).toBe(w / 2);
            }
          }
        }
      }
    }
  });

  it('draws intro countdown dots only when the first non-empty line is > 4 s ahead', () => {
    const drawAt = (firstMs: number, lyricMs: number): number => {
      const arcs: Array<number[]> = [];
      const ctx = new Proxy({}, { get: (_, p) => {
        if (p === 'measureText') return (t: string) => ({ width: t.length * 10 });
        if (p === 'createLinearGradient') return () => ({ addColorStop: vi.fn() });
        if (p === 'arc') return (...args: number[]) => arcs.push(args);
        return vi.fn();
      }, set: () => true }) as CanvasRenderingContext2D;
      const layer = new KaraokeLayer();
      layer.setSnapshot({ ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } });
      layer.setLyrics([{ timeMs: 0, text: '' }, { timeMs: firstMs, text: 'Primera entrada' }]);
      layer.setLyricTime(lyricMs);
      expect(layer.draw(ctx, 1000, 1280, 720)).toBe(true);
      return arcs.length;
    };

    expect(drawAt(10_000, 2000)).toBe(4);
    expect(drawAt(3500, 1000)).toBe(0);
  });

  it('aligns the first sung line, rounds nudges and persists full ±30 seconds', async () => {
    const ctl = controller();
    ctl.tick(0, SONG); await flush();
    const remote = vi.fn(async (_id: string, ms: number) => ({ success: true as const, data: ms }));
    expect(ctl.alignFirstLyricNow(5, remote)).toBe(7000);
    expect(remote).toHaveBeenLastCalledWith(SONG.videoId, 7000);
    ctl.nudgeOffset(100_000, remote); expect(ctl.getOffsetMs()).toBe(30_000);
    ctl.nudgeOffset(-100_000, remote); expect(ctl.getOffsetMs()).toBe(-30_000);
    expect(ctl.alignFirstLyricNow(100, remote)).toBe(-30_000);
  });

  it('requires baked-lyrics override for each song and ignores A→B→A stale requests', async () => {
    for (const title of ['karaoke', 'lyrics', 'letra', 'con letra', 'video lyric', 'canta conmigo']) expect(titleHasBakedLyrics(title)).toBe(true);
    const resolvers: Array<(v: Result<KaraokeLyricsResult>) => void> = [];
    const lyrics = vi.fn(() => new Promise<Result<KaraokeLyricsResult>>(r => resolvers.push(r)));
    const ctl = controller(lyrics);
    const baked = { ...SONG, title: 'Canción karaoke' };
    ctl.tick(0, baked);
    expect(useKaraokeStore.getState().lyricsStatus).toBe('hidden-baked');
    expect(lyrics).not.toHaveBeenCalled();
    ctl.setForceShowBaked(true);
    ctl.tick(1, { ...SONG, videoId: 'vid00000002' });
    ctl.tick(2, baked);
    expect(useKaraokeStore.getState().forceShowBaked).toBe(false);
    resolvers[0](LYRIC); await flush();
    expect(useKaraokeStore.getState().lyricsStatus).toBe('hidden-baked');
    ctl.setForceShowBaked(true);
    ctl.refreshLyrics();
    resolvers[3]({ success: true, data: { found: false, synced: null, offsetMs: 0, status: 'plain-only', plainText: 'Texto' } });
    await flush();
    resolvers[2](LYRIC); await flush();
    expect(useKaraokeStore.getState().lyricsStatus).toBe('plain-only');
    expect(lyrics).toHaveBeenLastCalledWith(expect.objectContaining({ forceRefresh: true }));
  });
  it('round trips the controller offset through SQLite and a new controller', async () => {
    const db = new DatabaseService(':memory:');
    await db.init();
    const svc = new LyricsService(db, async () => ({ status: 200, json: async () => ({ syncedLyrics: '[00:12.00]Primera línea' }) }));
    const api = { onAir: vi.fn(), action: vi.fn(), setMic: vi.fn(), lyrics: async (q: { videoId: string; title: string; artist: string; durationSec: number }) => ({ success: true as const, data: await svc.get(q) }) };
    const song = { ...SONG, deck: 'A' as const, timeSec: 5 };
    const snapshot = { ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } };
    const ctl = new KaraokeController(api);
    ctl.setSnapshot(snapshot); ctl.tick(0, song);
    await vi.waitFor(() => expect(ctl.hasLyrics()).toBe(true));
    const save = async (id: string, ms: number) => ({ success: true as const, data: svc.setOffset(id, ms) });
    for (const offset of [30_000, -30_000]) {
      ctl.setOffsetMs(offset, save);
      const fresh = new KaraokeController(api);
      fresh.setSnapshot(snapshot); fresh.tick(0, song);
      await vi.waitFor(() => expect(fresh.hasLyrics()).toBe(true));
      expect(fresh.getOffsetMs()).toBe(offset);
    }
    db.close();
  });

});


it.each(['nudge', 'set', 'align'] as const)('preserves manual %s while refreshed lyrics are pending', async (edit) => {
  let resolve!: (v: Result<KaraokeLyricsResult>) => void;
  let count = 0;
  const ctl = controller(() => ++count === 1 ? Promise.resolve(LYRIC) : new Promise(r => { resolve = r; }));
  ctl.tick(0, SONG);
  await vi.waitFor(() => expect(ctl.hasLyrics()).toBe(true));
  ctl.refreshLyrics();
  const remote = vi.fn(async (_id: string, ms: number) => ({ success: true as const, data: ms }));
  if (edit === 'nudge') ctl.nudgeOffset(1000, remote);
  if (edit === 'set') ctl.setOffsetMs(5000, remote);
  if (edit === 'align') ctl.alignFirstLyricNow(5, remote);
  const expected = edit === 'nudge' ? 1000 : edit === 'set' ? 5000 : 7000;
  expect(ctl.getOffsetMs()).toBe(expected);
  resolve(LYRIC);
  await vi.waitFor(() => expect(useKaraokeStore.getState().lyricsStatus).toBe('synced'));
  expect(ctl.getOffsetMs()).toBe(expected);
  expect(useKaraokeStore.getState().lyrics.offsetMs).toBe(expected);
  expect(remote).toHaveBeenLastCalledWith(SONG.videoId, expected);
});
