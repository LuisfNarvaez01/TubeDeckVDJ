import { describe, expect, it, vi } from 'vitest';
import { ChatHistoryService } from '../../../src/main/services/ChatHistoryService';
import { CloudFlyersService } from '../../../src/main/services/CloudFlyersService';
import { CloudMusicConnector } from '../../../src/main/services/CloudMusicConnector';
import { createSongRequestsModule } from '../../../src/main/services/songRequestsModule';
import { CtlDedupeCache, parseCtlFrame } from '../../../src/shared/lantifyControl';
import { fakeCloud, FakeSocket, flush, makeHub, MemorySettings, track } from './songRequestsTestKit';
import os from 'os';
import path from 'path';

const VENUE = { venueId: 'ab12cd34', hostSecret: 'secret-secret-secret-123' };

function makeMemoryChatDb() {
  const settings = new Map<string, unknown>();
  const rows: Array<{
    id: string;
    day: string;
    sender: string;
    author: string;
    text: string;
    sent_at: string;
    sent_ms: number;
    provisional_id: string | null;
  }> = [];
  return {
    rows,
    db: {
      getSetting<T>(k: string, fb: T): T {
        return settings.has(k) ? (settings.get(k) as T) : fb;
      },
      setSetting<T>(k: string, v: T): void {
        settings.set(k, v);
      },
      queryAll<T extends Record<string, unknown>>(): T[] {
        return rows as unknown as T[];
      },
      queryOne<T extends Record<string, unknown>>(sql: string, params: unknown[] = []): T | null {
        if (sql.includes('provisional_id = ?')) {
          const hit = rows.find((r) => r.id === params[0] || r.provisional_id === params[1]);
          return (hit as unknown as T) ?? null;
        }
        if (sql.includes("id LIKE 'dj-%'")) {
          const hit = rows.find((r) => r.id.startsWith('dj-') && r.sender === 'dj' && r.text === params[0]);
          return (hit as unknown as T) ?? null;
        }
        if (sql.includes('WHERE id = ?')) {
          const hit = rows.find((r) => r.id === params[0]);
          return (hit as unknown as T) ?? null;
        }
        return null;
      },
      run(sql: string, params: unknown[] = []): void {
        if (sql.startsWith('DELETE FROM chat_message_archive WHERE id')) {
          const idx = rows.findIndex((r) => r.id === params[0]);
          if (idx >= 0) rows.splice(idx, 1);
          return;
        }
        if (sql.startsWith('DELETE FROM chat_message_archive')) {
          rows.length = 0;
          return;
        }
        if (sql.startsWith('INSERT INTO chat_message_archive')) {
          rows.push({
            id: String(params[0]),
            day: String(params[1]),
            sender: String(params[2]),
            author: String(params[3]),
            text: String(params[4]),
            sent_at: String(params[5]),
            sent_ms: Number(params[6]),
            provisional_id: params[7] ? String(params[7]) : null
          });
        }
      }
    }
  };
}

describe('Lantify control v1.1 + v1.2 (main)', () => {
  it('announces caps matching wired capabilities on auth', async () => {
    const settings = new MemorySettings();
    const { hub, gateway } = makeHub({ settings });
    const { http } = fakeCloud(() => ({ status: 201, body: VENUE }));
    const sockets: FakeSocket[] = [];
    const flyers = new CloudFlyersService({ settings, cacheDir: path.join(os.tmpdir(), 'flyer-caps-test') });

    const both = new CloudMusicConnector({
      hub,
      gateway,
      flyers,
      onCtl: async () => ({ status: 'ok', queueVersion: 1 }),
      settings,
      http,
      openSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      appVersion: '3.10.0'
    });
    hub.onModeChange((m) => both.setActive(m === 'cloud'));
    await both.register();
    hub.setMode('cloud');
    await flush();
    sockets[0].open();
    expect(sockets[0].sent[0]).toEqual({
      t: 'auth',
      secret: VENUE.hostSecret,
      v: 1,
      app: 'proyecta/3.10.0',
      caps: ['ctl', 'flyers']
    });
    sockets[0].push({ t: 'ready', chat: [], caps: ['ctl'] });
    expect(both.getAcceptedCaps()).toEqual(['ctl']);

    const onlyCtl = new CloudMusicConnector({
      hub,
      gateway,
      onCtl: async () => ({ status: 'ok', queueVersion: 1 }),
      settings,
      http,
      openSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      appVersion: '3.10.0'
    });
    await onlyCtl.register();
    onlyCtl.setActive(true);
    await flush();
    sockets[1].open();
    expect(sockets[1].sent[0]).toMatchObject({ caps: ['ctl'] });
  });

  it('dedupes up to 200 ids and expires entries after 10 minutes', () => {
    const cache = new CtlDedupeCache(200, 10 * 60 * 1000);
    const t0 = 1_000_000;
    for (let i = 1; i <= 200; i += 1) {
      cache.set(`cmd-${i}`, { id: `cmd-${i}`, status: 'ok', queueVersion: i }, t0);
    }
    expect(cache.get('cmd-1', t0 + 1000)?.queueVersion).toBe(1);
    // 201st entry evicts cmd-1
    cache.set('cmd-201', { id: 'cmd-201', status: 'ok', queueVersion: 201 }, t0 + 2000);
    expect(cache.get('cmd-1', t0 + 2000)).toBeNull();
    expect(cache.get('cmd-201', t0 + 2000)?.queueVersion).toBe(201);
    // After 10 min, expired
    expect(cache.get('cmd-201', t0 + 2000 + 10 * 60 * 1000)).toBeNull();
  });

  it('validates BAD_ARGS / UNSUPPORTED and honors DJ_LOCKED & id dedupe across ctl frames', async () => {
    const settings = new MemorySettings();
    const now = { ms: 5_000_000 };
    const { hub, gateway } = makeHub({ settings });
    const { http } = fakeCloud(() => ({ status: 201, body: VENUE }));
    const sockets: FakeSocket[] = [];
    const onCtl = vi.fn(async () => ({ status: 'ok' as const, queueVersion: 4 }));

    const cloud = new CloudMusicConnector({
      hub,
      gateway,
      onCtl,
      getQueueVersion: () => 4,
      now: () => now.ms,
      settings,
      http,
      openSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      }
    });
    await cloud.register();
    cloud.setActive(true);
    await flush();
    const s = sockets[0];
    s.open();
    s.push({ t: 'ready', chat: [], caps: ['ctl'] });

    // BAD_ARGS cases
    s.push({ t: 'ctl', id: 'bad-vol', action: 'volume', args: { level: 101 } });
    s.push({ t: 'ctl', id: 'bad-at', action: 'enqueue', args: { trackId: 'abc12345678', at: 'top' } });
    s.push({ t: 'ctl', id: 'bad-rem', action: 'remove', args: { queueId: 'q-1' } });
    s.push({ t: 'ctl', id: 'bad-act', action: 'rewind', args: {} });
    await flush();
    expect(s.sent.filter((f) => f.id === 'bad-vol')[0]).toMatchObject({ t: 'ctlres', status: 'rejected', error: 'BAD_ARGS' });
    expect(s.sent.filter((f) => f.id === 'bad-at')[0]).toMatchObject({ t: 'ctlres', status: 'rejected', error: 'BAD_ARGS' });
    expect(s.sent.filter((f) => f.id === 'bad-rem')[0]).toMatchObject({ t: 'ctlres', status: 'rejected', error: 'BAD_ARGS' });
    expect(s.sent.filter((f) => f.id === 'bad-act')[0]).toMatchObject({ t: 'ctlres', status: 'rejected', error: 'UNSUPPORTED' });
    expect(onCtl).not.toHaveBeenCalled();

    // DJ lock rejects and stores in dedupe
    hub.setRemoteLock(true);
    s.push({ t: 'ctl', id: 'lock-1', action: 'next', args: {} });
    s.push({ t: 'ctl', id: 'lock-2', action: 'remove', args: { now: true } });
    await flush();
    expect(s.sent.filter((f) => f.id === 'lock-1')[0]).toMatchObject({ t: 'ctlres', status: 'rejected', error: 'DJ_LOCKED' });
    expect(s.sent.filter((f) => f.id === 'lock-2')[0]).toMatchObject({ t: 'ctlres', status: 'rejected', error: 'DJ_LOCKED' });
    expect(onCtl).not.toHaveBeenCalled();

    // Unlock: retrying same id returns cached DJ_LOCKED; new id executes once even if repeated
    hub.setRemoteLock(false);
    s.push({ t: 'ctl', id: 'lock-1', action: 'next', args: {} });
    s.push({ t: 'ctl', id: 'ok-1', action: 'next', args: {} });
    s.push({ t: 'ctl', id: 'ok-1', action: 'next', args: {} });
    await flush();
    expect(onCtl).toHaveBeenCalledTimes(1);
    const okReplies = s.sent.filter((f) => f.t === 'ctlres' && f.id === 'ok-1');
    expect(okReplies).toHaveLength(2);
    expect(okReplies[0]).toEqual(okReplies[1]);
  });

  it('advances nowPlaying positionMs across 15s periodic ticks without going backwards and holds when paused', async () => {
    const settings = new MemorySettings();
    const now = { ms: 1000 };
    const { hub, gateway } = makeHub({ settings });
    const { http } = fakeCloud(() => ({ status: 201, body: VENUE }));
    const sockets: FakeSocket[] = [];
    const timers: Array<{ id: number; fn: () => void; ms: number; cleared?: boolean }> = [];
    let nextId = 1;

    const cloud = new CloudMusicConnector({
      hub,
      gateway,
      now: () => now.ms,
      settings,
      http,
      openSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      setTimer: (fn, ms) => {
        const entry = { id: nextId++, fn, ms };
        timers.push(entry);
        return entry.id;
      },
      clearTimer: (handle) => {
        const hit = timers.find((t) => t.id === handle);
        if (hit) hit.cleared = true;
      }
    });
    await cloud.register();
    cloud.setActive(true);
    await flush();
    sockets[0].open();
    sockets[0].push({ t: 'ready', chat: [], caps: ['ctl'] });

    cloud.reportQueueState({
      version: 3,
      at: 1000,
      paused: false,
      volume: 85,
      nowPlaying: { trackId: 'v1', title: 'Tusa', artist: 'Karol G', durationMs: 40_000, positionMs: 10_000, startedAt: 900 },
      upNext: []
    });
    // Flush 250ms debounce at t=1000
    timers.filter((t) => !t.cleared && t.ms === 250).forEach((t) => t.fn());
    expect(sockets[0].last('queue')).toMatchObject({
      t: 'queue',
      version: 3,
      volume: 85,
      at: 1000,
      nowPlaying: { positionMs: 10_000 }
    });

    // Periodic 15s tick at t=16_000 -> positionMs advances to 25_000
    now.ms = 16_000;
    const t1 = timers.filter((t) => !t.cleared && t.ms === 15_000).pop()!;
    t1.fn();
    expect(sockets[0].last('queue')).toMatchObject({
      t: 'queue',
      at: 16_000,
      nowPlaying: { positionMs: 25_000 }
    });

    // Another 15s tick at t=31_000 -> reaches 40_000 (clamped at durationMs)
    now.ms = 31_000;
    const t2 = timers.filter((t) => !t.cleared && t.ms === 15_000).pop()!;
    t2.fn();
    expect(sockets[0].last('queue')).toMatchObject({
      t: 'queue',
      at: 31_000,
      nowPlaying: { positionMs: 40_000 }
    });

    // Paused track does not advance positionMs across periodic ticks
    now.ms = 35_000;
    cloud.reportQueueState({
      version: 4,
      at: 35_000,
      paused: true,
      volume: 85,
      nowPlaying: { trackId: 'v2', title: 'Provenza', artist: 'Karol G', durationMs: 120_000, positionMs: 15_000, startedAt: 20_000 },
      upNext: []
    });
    timers.filter((t) => !t.cleared && t.ms === 250).forEach((t) => t.fn());
    now.ms = 50_000;
    const t3 = timers.filter((t) => !t.cleared && t.ms === 15_000).pop()!;
    t3.fn();
    expect(sockets[0].last('queue')).toMatchObject({
      t: 'queue',
      paused: true,
      at: 50_000,
      nowPlaying: { positionMs: 15_000 }
    });

    // Reconnect sends latest queue immediately on ready with recalculated progress
    sockets[0].onclose?.({ code: 1006 });
    timers.find((t) => !t.cleared && t.ms >= 1000 && t.ms !== 15_000 && t.ms !== 30_000)?.fn();
    await flush();
    sockets[1].open();
    sockets[1].push({ t: 'ready', chat: [], caps: ['ctl'] });
    expect(sockets[1].last('queue')).toMatchObject({ t: 'queue', version: 4, nowPlaying: { positionMs: 15_000 } });
  });

  it('handles v1.2 chatreset clearing only active session while preserving local archive history', async () => {
    const mem = makeMemoryChatDb();
    const chatHistory = new ChatHistoryService(mem.db);
    const tBase = Date.now();
    // Pre-seed archive message from yesterday
    chatHistory.archiveAndFilter(
      [{ id: 'old-day', from: 'pos', author: 'Caja', text: 'Ayer', at: new Date(tBase - 86_400_000).toISOString() }],
      tBase - 86_400_000
    );

    const settings = new MemorySettings();
    const { http } = fakeCloud(() => ({ status: 201, body: VENUE }));
    const sockets: FakeSocket[] = [];
    const mod = createSongRequestsModule({
      settings,
      db: mem.db,
      chatHistory,
      http,
      openSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      search: async () => [track('pos12345678', 'KAROL G - Provenza')],
      getTasteSnapshot: () => ({ dislikedVideoIds: new Set<string>(), blockedNames: new Set<string>() }),
      onSnapshot: () => undefined
    });
    await mod.cloud.link('AB12CD34');
    await mod.setMode('cloud');
    const s = sockets[0];
    s.open();
    const c1At = new Date(Date.now() - 5000).toISOString();
    s.push({
      t: 'ready',
      chat: [{ id: 'c1', from: 'pos', author: 'Caja', text: 'Hola', at: c1At }]
    });
    expect(mod.cloud.getChat()).toHaveLength(1);
    expect(mem.rows).toHaveLength(2);

    // Incoming chatreset empties active chat and preserves disk archive rows (both yesterday and today)
    const sentBefore = s.sent.length;
    s.push({ t: 'chatreset', ignoredExtra: true });
    await flush();
    expect(mod.cloud.getChat()).toEqual([]);
    expect(mem.rows).toHaveLength(2);
    expect(s.sent.slice(sentBefore)).toEqual([]);

    // Reconnecting ready with old c1 stays filtered out by cutoff
    s.push({
      t: 'ready',
      chat: [{ id: 'c1', from: 'pos', author: 'Caja', text: 'Hola', at: c1At }]
    });
    expect(mod.cloud.getChat()).toEqual([]);

    // Outgoing resetChat sends exactly one { t:'chatreset' } and keeps archive
    s.push({ t: 'chat', msg: { id: 'c2', from: 'pos', author: 'Caja', text: 'Otro', at: new Date(Date.now() + 5000).toISOString() } });
    await flush();
    expect(mod.cloud.getChat()).toHaveLength(1);
    expect(mem.rows).toHaveLength(3);
    mod.resetChat();
    expect(mod.cloud.getChat()).toEqual([]);
    expect(mem.rows).toHaveLength(3);
    expect(s.sent.filter((f) => f.t === 'chatreset')).toHaveLength(1);

    // Request from Caja (`pos-caja-<tenant>`) enters queue/pending list cleanly
    s.push({
      t: 'req',
      rid: 'caja-1',
      op: 'request',
      body: { client: 'pos-caja-negocio1234', table: 'Caja', guest: 'María', query: 'Provenza' },
      clientKey: 'pos-caja-negocio1234'
    });
    await flush();
    const reply = s.last('res') as { status: number; body: Record<string, unknown> };
    expect(reply.status).toBe(201);
    expect(mod.hub.getRequests()[0]).toMatchObject({ table: 'Caja', guest: 'María' });

    await mod.stop();
  });

  it('drops timed-out ctl calls cleanly (no fake UNSUPPORTED, no dedupe poisoning) and survives high-volume ctl/queue burst', async () => {
    const settings = new MemorySettings();
    const now = { ms: 1_000_000 };
    const { hub, gateway } = makeHub({ settings });
    const { http } = fakeCloud(() => ({ status: 201, body: VENUE }));
    const sockets: FakeSocket[] = [];
    const timers: Array<{ id: number; fn: () => void; ms: number; cleared?: boolean }> = [];
    let nextTimer = 1;
    let calls = 0;

    const cloud = new CloudMusicConnector({
      hub,
      gateway,
      now: () => now.ms,
      onCtl: async (cmd) => {
        if (cmd.id === 'timeout-1') return null; // simulates renderer 8.5s timeout
        calls += 1;
        return { status: 'ok', queueVersion: calls };
      },
      settings,
      http,
      openSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      setTimer: (fn, ms) => {
        const entry = { id: nextTimer++, fn, ms };
        timers.push(entry);
        return entry.id;
      },
      clearTimer: (handle) => {
        const hit = timers.find((t) => t.id === handle);
        if (hit) hit.cleared = true;
      }
    });
    await cloud.register();
    cloud.setActive(true);
    await flush();
    const s = sockets[0];
    s.open();
    s.push({ t: 'ready', chat: [], caps: ['ctl'] });

    // Timeout returns null -> Proyecta emits NO ctlres (does not falsely send UNSUPPORTED)
    s.push({ t: 'ctl', id: 'timeout-1', action: 'next', args: {} });
    await flush();
    expect(s.sent.filter((f) => f.t === 'ctlres' && f.id === 'timeout-1')).toEqual([]);

    // Stress burst: 250 concurrent/replayed ctl commands + remoteLock toggles + 20 queue periodic ticks
    cloud.reportQueueState({
      version: 1,
      at: now.ms,
      paused: false,
      volume: 80,
      nowPlaying: { trackId: 's1', title: 'Stress', artist: 'DJ', durationMs: 500_000, positionMs: 0, startedAt: now.ms },
      upNext: []
    });
    for (let i = 0; i < 250; i += 1) {
      if (i === 50) hub.setRemoteLock(true);
      if (i === 60) hub.setRemoteLock(false);
      const id = i < 210 ? `stress-${i}` : `stress-${170 + (i - 210)}`; // tail duplicates hit dedupe
      s.push({ t: 'ctl', id, action: 'volume', args: { level: i % 101 } });
    }
    await flush();
    await flush();

    const replies = s.sent.filter((f) => f.t === 'ctlres');
    expect(replies).toHaveLength(250);
    // Orders during remoteLock window [50..59] were rejected with DJ_LOCKED
    for (let i = 50; i < 60; i += 1) {
      expect(replies.find((r) => r.id === `stress-${i}`)).toMatchObject({ status: 'rejected', error: 'DJ_LOCKED' });
    }
    // Tail duplicates did not re-execute onCtl (only 210 - 10 locked = 200 executions)
    expect(calls).toBe(200);

    // 20 periodic queue ticks produce strictly monotonic positionMs up to durationMs
    let prevPos = -1;
    for (let k = 0; k < 20; k += 1) {
      now.ms += 15_000;
      const latest = timers.filter((t) => !t.cleared && t.ms === 15_000).pop()!;
      latest.fn();
      const q = s.last('queue') as { nowPlaying: { positionMs: number } };
      expect(q.nowPlaying.positionMs).toBeGreaterThanOrEqual(prevPos);
      expect(q.nowPlaying.positionMs).toBeLessThanOrEqual(500_000);
      prevPos = q.nowPlaying.positionMs;
    }
    expect(prevPos).toBe(300_000);
  });

  it('gives now:true priority over queueId on parseCtlFrame remove', () => {
    const parsed = parseCtlFrame({
      t: 'ctl',
      id: 'c1',
      action: 'remove',
      args: { now: true, queueId: 'q-99' }
    });
    expect(parsed).toEqual({ ok: true, command: { id: 'c1', action: 'remove', now: true } });
  });
});
