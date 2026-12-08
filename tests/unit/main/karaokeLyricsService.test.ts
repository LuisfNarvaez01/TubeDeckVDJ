import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../../../src/main/services/DatabaseService';
import { LyricsService, guessArtistTrack } from '../../../src/main/services/karaoke/LyricsService';

const Q = { videoId: 'vid00000001', title: 'Artista - Canción (En Vivo)', artist: 'ArtistaVEVO', durationSec: 180 };
const LRC = '[00:00.00]\n[00:12.00]Primera línea';
let db: DatabaseService;
beforeEach(async () => { db = new DatabaseService(':memory:'); await db.init(); });
afterEach(() => db.close());
const response = (body: unknown, status = 200) => ({ status, json: async () => body });

describe('lyrics identity, persistence and refresh', () => {
  it('preserves live/acoustic/remix versions while stripping upload and featured artist noise', () => {
    expect(guessArtistTrack('Artista - Canción (En Vivo) [Official Video]', 'otro')).toEqual({ artist: 'Artista', track: 'Canción (En Vivo)' });
    expect(guessArtistTrack('Canción (Acoustic) [Lyrics]', 'ArtistaVEVO')).toEqual({ artist: 'Artista', track: 'Canción (Acoustic)' });
    expect(guessArtistTrack('Artista feat. Invitado - Canción (Remix)', 'otro')).toEqual({ artist: 'Artista', track: 'Canción (Remix)' });
  });

  it('selects the exact song and version within 25 seconds, never another artist or studio version', async () => {
    const svc = new LyricsService(db, async url => url.includes('/get?') ? response(null, 404) : response([
      { artistName: 'Otro', trackName: 'Canción (En Vivo)', duration: 180, syncedLyrics: 'wrong artist' },
      { artistName: 'Artista', trackName: 'Canción', duration: 180, syncedLyrics: 'studio' },
      { artistName: 'Artista', trackName: 'Canción (En Vivo)', duration: 206, syncedLyrics: 'too far' },
      { artistName: 'Artista', trackName: 'Canción (En Vivo)', duration: 205, syncedLyrics: LRC }
    ]));
    expect(await svc.get(Q)).toMatchObject({ synced: LRC, status: 'synced' });
  });

  it('migrates an old cache and persists plain-only lyrics; refresh bypasses a cached miss', async () => {
    db.run('CREATE TABLE karaoke_lyrics(video_id TEXT PRIMARY KEY, synced TEXT, found INTEGER DEFAULT 0, offset_ms INTEGER DEFAULT 0, fetched_at INTEGER DEFAULT 0)');
    let plain = false;
    const fetcher = vi.fn(async url => response(url.includes('/get?') ? (plain ? { plainLyrics: 'Solo texto' } : null) : []));
    const svc = new LyricsService(db, fetcher);
    expect((await svc.get(Q)).status).toBe('not-found');
    plain = true;
    expect((await svc.get(Q)).status).toBe('not-found');
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await svc.get({ ...Q, forceRefresh: true })).toMatchObject({ status: 'plain-only', plainText: 'Solo texto', found: false });
    const cached = new LyricsService(db, async () => { throw Error('must use SQLite'); });
    expect(await cached.get(Q)).toMatchObject({ status: 'plain-only', plainText: 'Solo texto' });
  });

  it('persists ±30s through a new service and keeps a nudge made while fetching', async () => {
    let resolve!: (v: ReturnType<typeof response>) => void;
    const svc = new LyricsService(db, () => new Promise(r => { resolve = r; }));
    const pending = svc.get(Q);
    expect(svc.setOffset(Q.videoId, 99_000)).toBe(30_000);
    resolve(response({ syncedLyrics: LRC }));
    expect((await pending).offsetMs).toBe(30_000);
    const reloaded = new LyricsService(db, async () => { throw Error('cached'); });
    expect((await reloaded.get(Q)).offsetMs).toBe(30_000);
    expect(reloaded.setOffset(Q.videoId, -99_000)).toBe(-30_000);
    expect((await svc.get(Q)).offsetMs).toBe(-30_000);
  });

});


it('keeps refreshed lyrics in SQLite when an older lookup completes afterward', async () => {
  const resolve: Array<(v: ReturnType<typeof response>) => void> = [];
  const svc = new LyricsService(db, () => new Promise(r => resolve.push(r)));
  const old = svc.get(Q);
  const fresh = svc.get({ ...Q, forceRefresh: true });
  resolve[1](response({ syncedLyrics: '[00:12.00]Nueva' }));
  expect((await fresh).synced).toContain('Nueva');
  resolve[0](response({ syncedLyrics: '[00:12.00]Vieja' }));
  await old;
  expect((await svc.get(Q)).synced).toContain('Nueva');
  const reloaded = new LyricsService(db, async () => { throw Error('must use refreshed cache'); });
  expect((await reloaded.get(Q)).synced).toContain('Nueva');
});

it('computes and caches durationDiffSec when both query and LRCLIB durations are positive', async () => {
  const svc = new LyricsService(db, async () => response({ syncedLyrics: LRC, duration: 192 }));
  const res = await svc.get({ ...Q, durationSec: 180 });
  expect(res.durationDiffSec).toBe(12);

  const cached = new LyricsService(db, async () => { throw Error('must use SQLite'); });
  expect((await cached.get({ ...Q, durationSec: 180 })).durationDiffSec).toBe(12);
});
