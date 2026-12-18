import { afterEach, describe, expect, it, vi } from 'vitest';
import { CloudMusicConnector } from '../../../src/main/services/CloudMusicConnector';
import { GuestGateway } from '../../../src/main/services/GuestGateway';
import { KaraokeService } from '../../../src/main/services/karaoke/KaraokeService';
import { LyricsService, guessArtistTrack, type LyricsDb } from '../../../src/main/services/karaoke/LyricsService';
import { LocalRequestServer } from '../../../src/main/services/LocalRequestServer';
import { GUEST_HTML, GUEST_JS } from '../../../src/main/services/localRequestPage';
import { emptyTaste, fakeCloud, FakeSocket, flush, MemorySettings, track } from './songRequestsTestKit';
import { SongRequestsService } from '../../../src/main/services/SongRequestsService';

const servers: LocalRequestServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.stop()));
});
const CLIENT = 'phone-aaaaaaaaaaaa';
const RESULTS = [track('good1', 'KAROL G - BICHOTA (Karaoke)')];

function build() {
  const settings = new MemorySettings();
  const search = async () => RESULTS;
  const hub = new SongRequestsService({ settings, search, getTasteSnapshot: () => emptyTaste, setTimer: () => 0, clearTimer: () => undefined });
  const karaoke = new KaraokeService({ settings });
  const gateway = new GuestGateway({ hub, search, getTasteSnapshot: () => emptyTaste, karaoke });
  return { settings, hub, karaoke, gateway };
}

describe('guest page keeps its fixed markers and gains the karaoke UI', () => {
  it('has the literals the cloud copy relies on and valid script', () => {
    expect(GUEST_HTML).toContain('<span class="pnav-by">by Lantify</span>');
    expect(GUEST_HTML).toContain('<!--nav-extra-->');
    expect(GUEST_HTML).toContain('<script src="/app.js"></script>');
    expect(GUEST_HTML).toContain('id="k-sing"');
    expect(() => new Function(GUEST_JS)).not.toThrow();
    expect(GUEST_JS).toContain("'react'");
    expect(GUEST_JS).toContain("'vote'");
    expect(GUEST_JS).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
  });
});

describe('GuestGateway with karaoke', () => {
  it('info.karaoke is null until a feature is on, then has the contract shape', () => {
    const { gateway, karaoke } = build();
    expect(gateway.info().karaoke).toBeNull();
    karaoke.setFlags({ singers: true, reactions: true });
    expect(gateway.info().karaoke).toEqual({ signup: true, reactions: true, singer: null, nextSinger: null, voting: null });
  });

  it('a singer request filters the name, adds karaoke to free text and returns position/ahead', async () => {
    const { gateway, hub, karaoke } = build();
    hub.setMode('cloud');
    const closed = await gateway.request('cloud', { client: CLIENT, table: '4', guest: 'Ana', query: 'bichota', singer: { name: 'Ana' } }, 'k1');
    expect(closed.status).toBe(409);
    karaoke.setFlags({ singers: true });
    const bad = await gateway.request('cloud', { client: CLIENT, table: '4', guest: 'Ana', query: 'bichota', singer: { name: 'Hijueputa' } }, 'k1');
    expect(bad.status).toBe(400);
    const ok = await gateway.request('cloud', { client: CLIENT, table: '4', guest: 'Ana', query: 'bichota', singer: { name: 'Ana', table: '4' } }, 'k1');
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ singer: true, position: 1, ahead: 0 });
    expect(hub.getRequests()[0].query).toBe('bichota karaoke');
    const st = gateway.status('cloud', (ok.body as { id: string }).id);
    expect(st.body).toMatchObject({ singer: true, position: 1, ahead: 0 });
  });

  it('names in the table field of normal requests are masked before reaching the screen', async () => {
    const { gateway, hub } = build();
    hub.setMode('cloud');
    const r = await gateway.request('cloud', { client: CLIENT, table: '4', query: 'bichota', guest: 'Puta Luis' }, 'k2');
    expect(r.status).toBe(201);
    expect(hub.getRequests()[0].guest).toBe('**** Luis');
  });
});

describe('LAN endpoints /api/react and /api/vote', () => {
  async function lan() {
    const { hub, gateway, settings, karaoke } = build();
    hub.setMode('local');
    const server = new LocalRequestServer({ hub, gateway, settings, host: '127.0.0.1', port: 0, getAddresses: () => ['127.0.0.1'] });
    servers.push(server);
    const status = await server.start();
    const key = new URL(status.url!).searchParams.get('k')!;
    const post = (path: string, body: unknown) =>
      fetch(`http://127.0.0.1:${status.port}${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Proyecta-Key': key } });
    return { post, karaoke };
  }

  it('react: 409 off, 400 bad id, 200, then 429 inside 2 s', async () => {
    const { post, karaoke } = await lan();
    expect((await post('/api/react', { client: CLIENT, id: 'fire' })).status).toBe(409);
    karaoke.setFlags({ reactions: true });
    expect((await post('/api/react', { client: CLIENT, id: 'texto libre' })).status).toBe(400);
    expect((await post('/api/react', { client: CLIENT, id: 'fire' })).status).toBe(200);
    expect((await post('/api/react', { client: CLIENT, id: 'heart' })).status).toBe(429);
  });

  it('react and vote are keyed by IP: a new client id does not skip the pause or vote again', async () => {
    const { post, karaoke } = await lan();
    karaoke.setFlags({ reactions: true, singers: true, scoring: true });
    expect((await post('/api/react', { client: CLIENT, id: 'fire' })).status).toBe(200);
    expect((await post('/api/react', { client: 'other-client-bbbbbbbb', id: 'fire' })).status).toBe(429);
    karaoke.setNoMic(true);
    karaoke.registerSinger({ origin: 'local', externalId: 'x2', name: 'Ana', query: 'q' });
    const id = karaoke.snapshot().singers[0].id;
    karaoke.act({ type: 'start', id });
    karaoke.act({ type: 'finish', id, score: null });
    expect((await post('/api/vote', { client: CLIENT, kind: 'stars', value: 4 })).status).toBe(200);
    expect((await post('/api/vote', { client: 'other-client-cccccccc', kind: 'stars', value: 5 })).status).toBe(409);
    karaoke.dispose();
  });

  it('vote: 409 without a vote, 400 bad value, one vote per phone', async () => {
    const { post, karaoke } = await lan();
    expect((await post('/api/vote', { client: CLIENT, kind: 'stars', value: 5 })).status).toBe(409);
    karaoke.setFlags({ singers: true, scoring: true });
    karaoke.setNoMic(true);
    karaoke.registerSinger({ origin: 'local', externalId: 'x1', name: 'Ana', query: 'q' });
    const id = karaoke.snapshot().singers[0].id;
    karaoke.act({ type: 'start', id });
    karaoke.act({ type: 'finish', id, score: null });
    expect((await post('/api/vote', { client: CLIENT, kind: 'stars', value: 9 })).status).toBe(400);
    expect((await post('/api/vote', { client: CLIENT, kind: 'stars', value: 4 })).status).toBe(200);
    expect((await post('/api/vote', { client: CLIENT, kind: 'stars', value: 5 })).status).toBe(409);
    karaoke.dispose();
  });
});

describe('CloudMusicConnector karaoke frames', () => {
  it('accepts react and vote frames, drops invalid ids and sends karaoke in info', async () => {
    const { hub, gateway, karaoke, settings } = build();
    const sockets: FakeSocket[] = [];
    const { http } = fakeCloud(() => ({ status: 201, body: { venueId: 'ab12cd34', hostSecret: 'secret-secret-secret-123' } }));
    const cloud = new CloudMusicConnector({
      hub,
      gateway,
      karaoke,
      settings,
      http,
      openSocket: (u) => {
        const s = new FakeSocket(u);
        sockets.push(s);
        return s;
      },
      setTimer: () => 0,
      clearTimer: () => undefined
    });
    await cloud.register();
    hub.setMode('cloud');
    cloud.setActive(true);
    await flush();
    const s = sockets.at(-1)!;
    s.open();
    s.push({ t: 'ready', v: 1, chat: [] });
    karaoke.setFlags({ reactions: true, singers: true });
    expect(s.last('info')?.info).toMatchObject({ karaoke: { signup: true, reactions: true } });
    s.push({ t: 'react', id: 'fire' });
    s.push({ t: 'react', id: '<img>' });
    s.push({ t: 'vote', kind: 'stars', value: 5 }); // nothing open: ignored
    await flush();
    expect(karaoke.snapshot().voting).toBeNull();
  });

  it('uses the hashed client key of a react frame (a second frame of the same phone is rate-limited)', async () => {
    const { hub, gateway, karaoke, settings } = build();
    const sockets: FakeSocket[] = [];
    const { http } = fakeCloud(() => ({ status: 201, body: { venueId: 'ab12cd34', hostSecret: 'secret-secret-secret-123' } }));
    const cloud = new CloudMusicConnector({
      hub, gateway, karaoke, settings, http,
      openSocket: (u) => {
        const s = new FakeSocket(u);
        sockets.push(s);
        return s;
      },
      setTimer: () => 0,
      clearTimer: () => undefined
    });
    await cloud.register();
    hub.setMode('cloud');
    cloud.setActive(true);
    await flush();
    const s = sockets.at(-1)!;
    s.open();
    s.push({ t: 'ready', v: 1, chat: [] });
    karaoke.setFlags({ reactions: true });
    const spy = vi.spyOn(gateway, 'react');
    s.push({ t: 'react', id: 'fire', client: 'abcdef0123456789' });
    s.push({ t: 'react', id: 'fire' });
    await flush();
    expect(spy.mock.calls.map((c) => c[0])).toEqual(['abcdef0123456789', null]);
  });
});

describe('LRCLIB lyrics with SQLite cache and offset', () => {
  class FakeDb implements LyricsDb {
    rows = new Map<string, { synced: string | null; found: number; offset_ms: number; fetched_at: number }>();
    queryOne<T extends Record<string, unknown>>(_sql: string, params: unknown[] = []): T | null {
      return (this.rows.get(String(params[0])) as unknown as T) ?? null;
    }
    run(sql: string, params: unknown[] = []): void {
      if (/^\s*CREATE/i.test(sql)) return;
      if (/offset_ms = excluded/.test(sql) && /VALUES \(\?, NULL/.test(sql)) {
        const r = this.rows.get(String(params[0])) ?? { synced: null, found: 0, offset_ms: 0, fetched_at: 0 };
        this.rows.set(String(params[0]), { ...r, offset_ms: Number(params[1]) });
        return;
      }
      this.rows.set(String(params[0]), { synced: (params[1] as string) ?? null, found: Number(params[2]), offset_ms: Number(params[3]), fetched_at: Number(params[4]) });
    }
  }
  const Q = { videoId: 'vid00000001', title: 'Karol G - Bichota (Official Video)', artist: 'Karol G', durationSec: 180 };

  it('cleans YouTube titles', () => {
    expect(guessArtistTrack('Karol G - Bichota (Official Video)', 'KarolGVEVO')).toEqual({ artist: 'Karol G', track: 'Bichota' });
    expect(guessArtistTrack('Bichota [Lyrics]', 'Karol G - Topic')).toEqual({ artist: 'Karol G', track: 'Bichota' });
  });

  it('fetches once, caches hits and keeps the offset', async () => {
    const urls: string[] = [];
    const svc = new LyricsService(new FakeDb(), async (url) => {
      urls.push(url);
      return { status: 200, json: async () => ({ syncedLyrics: '[00:01.00]hola' }) };
    });
    const a = await svc.get(Q);
    expect(a).toMatchObject({ found: true, synced: '[00:01.00]hola', offsetMs: 0 });
    expect(urls[0]).toContain('https://lrclib.net/api/get?');
    expect(urls[0]).toContain('artist_name=Karol+G');
    expect(svc.setOffset(Q.videoId, 230)).toBe(200);
    const b = await svc.get(Q);
    expect(b).toMatchObject({ found: true, offsetMs: 200 });
    expect(urls).toHaveLength(1);
  });

  it('falls back to search by duration, caches misses and survives network errors', async () => {
    const calls: string[] = [];
    const svc = new LyricsService(new FakeDb(), async (url) => {
      calls.push(url);
      if (url.includes('/get?')) return { status: 404, json: async () => ({}) };
      return { status: 200, json: async () => [{ syncedLyrics: null, duration: 180 }, { syncedLyrics: '[00:02.00]x', duration: 100 }] };
    });
    expect((await svc.get(Q)).found).toBe(false);
    await svc.get(Q);
    expect(calls).toHaveLength(2); // get + search, then the miss is cached
    const offline = new LyricsService(new FakeDb(), async () => {
      throw new Error('offline');
    });
    expect(await offline.get(Q)).toMatchObject({ found: false, synced: null });
  });
});
