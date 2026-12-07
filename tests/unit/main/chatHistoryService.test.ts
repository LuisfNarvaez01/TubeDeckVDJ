import { afterEach, describe, expect, it, vi } from 'vitest';
import { DatabaseService } from '../../../src/main/services/DatabaseService';
import {
  ChatHistoryService,
  formatLocalDay,
  startOfLocalDayMs
} from '../../../src/main/services/ChatHistoryService';
import { CloudMusicConnector } from '../../../src/main/services/CloudMusicConnector';
import { createSongRequestsModule } from '../../../src/main/services/songRequestsModule';
import type { ChatMessage } from '../../../src/shared/types';
import { fakeCloud, FakeSocket, flush, makeHub, track } from './songRequestsTestKit';

function localIso(year: number, month: number, day: number, hour: number, min = 0, sec = 0): string {
  return new Date(year, month - 1, day, hour, min, sec, 0).toISOString();
}

describe('ChatHistoryService (SQLite v7)', () => {
  const openDbs: DatabaseService[] = [];

  afterEach(() => {
    while (openDbs.length > 0) {
      openDbs.pop()?.close();
    }
  });

  async function makeDb(): Promise<DatabaseService> {
    const db = new DatabaseService(':memory:');
    await db.init();
    openDbs.push(db);
    return db;
  }

  it('creates migration v7 table chat_message_archive and index', async () => {
    const db = await makeDb();
    const table = db.queryOne<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='chat_message_archive'"
    );
    const index = db.queryOne<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type='index' AND name='idx_chat_archive_day'"
    );
    const version = db.queryOne<{ version: number }>(
      'SELECT version FROM schema_version WHERE version = 7'
    );

    expect(table?.name).toBe('chat_message_archive');
    expect(index?.name).toBe('idx_chat_archive_day');
    expect(version?.version).toBe(7);
  });

  it('maps from->sender and at->sent_at, and safely falls back on invalid dates', async () => {
    const db = await makeDb();
    const fixedNow = new Date(2026, 11, 7, 22, 15, 0, 0).getTime();
    const service = new ChatHistoryService(db, { now: () => fixedNow });

    const validAt = localIso(2026, 12, 7, 22, 10, 0);
    const active = service.archiveAndFilter([
      { id: 'pos-1', from: 'pos', author: 'Caja', text: 'Mesa 4 pide salsa', at: validAt },
      { id: 'dj-bad-date', from: 'dj', author: 'DJ', text: 'Ya va', at: 'fecha-rota' }
    ]);

    expect(active).toHaveLength(2);
    expect(active[1].at).toBe(new Date(fixedNow).toISOString());

    const rows = db.queryAll<{ id: string; sender: string; sent_at: string; sent_ms: number; day: string }>(
      'SELECT id, sender, sent_at, sent_ms, day FROM chat_message_archive ORDER BY id ASC'
    );
    expect(rows).toEqual([
      {
        id: 'dj-bad-date',
        sender: 'dj',
        sent_at: new Date(fixedNow).toISOString(),
        sent_ms: fixedNow,
        day: formatLocalDay(fixedNow)
      },
      {
        id: 'pos-1',
        sender: 'pos',
        sent_at: validAt,
        sent_ms: Date.parse(validAt),
        day: formatLocalDay(Date.parse(validAt))
      }
    ]);
  });

  it('reconciles provisional dj-* IDs on reconnect within 15s without duplicating', async () => {
    const db = await makeDb();
    const baseMs = new Date(2026, 11, 7, 21, 0, 0, 0).getTime();
    const service = new ChatHistoryService(db, { now: () => baseMs });

    const provisional: ChatMessage = {
      id: `dj-${baseMs}-0`,
      from: 'dj',
      author: 'Cabina',
      text: 'Listo, va en la siguiente',
      at: new Date(baseMs).toISOString()
    };
    const farProvisional: ChatMessage = {
      id: `dj-${baseMs + 30_000}-1`,
      from: 'dj',
      author: 'Cabina',
      text: 'Listo, va en la siguiente',
      at: new Date(baseMs + 30_000).toISOString()
    };

    service.archiveAndFilter([provisional, farProvisional], baseMs + 30_000);

    // Reconnect sends the real server message 4s after provisional 0
    const serverCopy: ChatMessage = {
      id: 'srv-msg-100',
      from: 'dj',
      author: 'DJ',
      text: 'Listo, va en la siguiente',
      at: new Date(baseMs + 4_000).toISOString()
    };

    const active = service.archiveAndFilter([serverCopy, farProvisional], baseMs + 31_000);
    expect(active.map((m) => m.id)).toEqual(['srv-msg-100', farProvisional.id]);

    const archivedIds = db
      .queryAll<{ id: string }>('SELECT id FROM chat_message_archive ORDER BY sent_ms ASC')
      .map((r) => r.id);
    expect(archivedIds).toEqual(['srv-msg-100', farProvisional.id]);

    // Also reconciles when provisional and confirmed arrive in the same batch
    const batchActive = service.archiveAndFilter(
      [
        {
          id: `dj-${baseMs + 40_000}-2`,
          from: 'dj',
          author: 'Cabina',
          text: 'Mismo texto',
          at: new Date(baseMs + 40_000).toISOString()
        },
        {
          id: 'srv-msg-101',
          from: 'dj',
          author: 'DJ',
          text: 'Mismo texto',
          at: new Date(baseMs + 42_000).toISOString()
        }
      ],
      baseMs + 42_000
    );
    expect(batchActive.map((m) => m.id)).toEqual(['srv-msg-101']);
  });

  it('handles startup, shutdown and manual clearActiveSession cutoffs', async () => {
    const db = await makeDb();
    let nowMs = new Date(2026, 11, 7, 19, 0, 0, 0).getTime();
    const service = new ChatHistoryService(db, { now: () => nowMs });

    const m1: ChatMessage = {
      id: 'm1',
      from: 'pos',
      author: 'Caja',
      text: 'Antes de abrir',
      at: new Date(nowMs - 60_000).toISOString()
    };
    service.clearActiveSession('startup', nowMs);

    const m2: ChatMessage = {
      id: 'm2',
      from: 'pos',
      author: 'Caja',
      text: 'Durante el turno',
      at: new Date(nowMs + 30_000).toISOString()
    };
    const afterStartup = service.archiveAndFilter([m1, m2], nowMs + 30_000);
    expect(afterStartup.map((m) => m.id)).toEqual(['m2']);

    nowMs += 60_000;
    service.clearActiveSession('shutdown', nowMs);
    expect(service.archiveAndFilter([m1, m2], nowMs + 1_000)).toEqual([]);

    // Both messages remain archived in SQLite history
    const today = formatLocalDay(nowMs);
    expect(service.getDayMessages(today).map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('advances cutoff automatically to local 00:00 on midnight rollover', async () => {
    const db = await makeDb();
    const day1Late = new Date(2026, 11, 7, 23, 55, 0, 0).getTime();
    const day2Early = new Date(2026, 11, 8, 0, 2, 0, 0).getTime();
    let nowMs = day1Late;
    const service = new ChatHistoryService(db, { now: () => nowMs });

    service.clearActiveSession('startup', new Date(2026, 11, 7, 20, 0, 0, 0).getTime());
    const msgDay1: ChatMessage = {
      id: 'd1',
      from: 'pos',
      author: 'Caja',
      text: 'Último de ayer',
      at: new Date(day1Late).toISOString()
    };
    expect(service.archiveAndFilter([msgDay1], day1Late)).toHaveLength(1);

    nowMs = day2Early;
    const cutoff = service.getCutoffMs(day2Early);
    expect(cutoff).toBe(startOfLocalDayMs(day2Early));
    expect(db.getSetting<string>('chat.activeDay', '')).toBe('2026-12-08');

    const msgDay2: ChatMessage = {
      id: 'd2',
      from: 'pos',
      author: 'Caja',
      text: 'Primero de hoy',
      at: new Date(day2Early).toISOString()
    };
    const active = service.archiveAndFilter([msgDay1, msgDay2], day2Early);
    expect(active.map((m) => m.id)).toEqual(['d2']);
  });

  it('lists days descending with counts and returns day messages ascending', async () => {
    const db = await makeDb();
    const day2Now = new Date(2026, 11, 8, 12, 0, 0, 0).getTime();
    const service = new ChatHistoryService(db, { now: () => day2Now });

    service.archiveAndFilter(
      [
        { id: 'a2', from: 'pos', author: 'Caja', text: 'Segundo ayer', at: localIso(2026, 12, 6, 22, 5) },
        { id: 'a1', from: 'dj', author: 'DJ', text: 'Primero ayer', at: localIso(2026, 12, 6, 21, 0) },
        { id: 'b1', from: 'pos', author: 'Caja', text: 'Hoy', at: localIso(2026, 12, 8, 10, 0) }
      ],
      day2Now
    );

    expect(service.listDays()).toEqual([
      { day: '2026-12-08', count: 1 },
      { day: '2026-12-06', count: 2 }
    ]);
    expect(service.getDayMessages('2026-12-06').map((m) => m.id)).toEqual(['a1', 'a2']);
    expect(service.getDayMessages('not-a-day')).toEqual([]);
  });

  it('integrates with CloudMusicConnector and songRequestsModule for clearChat and checkDayRollover', async () => {
    const db = await makeDb();
    let nowMs = new Date(2026, 11, 7, 23, 59, 0, 0).getTime();
    const chatHistory = new ChatHistoryService(db, { now: () => nowMs });
    const { http } = fakeCloud(() => ({
      status: 200,
      body: { venueId: 'ab12cd34', hostSecret: 'secret-secret-secret-123', business: { name: 'Nativos', slug: 'nativos' } }
    }));
    const sockets: FakeSocket[] = [];
    let snapshots = 0;

    const mod = createSongRequestsModule({
      settings: db,
      db,
      chatHistory,
      http,
      openSocket: (url) => {
        const s = new FakeSocket(url);
        sockets.push(s);
        return s;
      },
      search: async () => [track('abc', 'Song')],
      getTasteSnapshot: () => ({ dislikedVideoIds: new Set(), blockedNames: new Set() }),
      onSnapshot: () => {
        snapshots += 1;
      }
    });

    await mod.cloud.link('AB12CD34');
    await mod.setMode('cloud');
    await flush();
    const s = sockets.at(-1)!;
    s.open();
    s.push({
      t: 'ready',
      v: 1,
      chat: [
        { id: 'old-day', from: 'pos', author: 'Caja', text: 'Ayer', at: localIso(2026, 12, 6, 23, 0) },
        { id: 'today-1', from: 'pos', author: 'Caja', text: 'Buenas noches', at: new Date(nowMs).toISOString() }
      ]
    });
    await flush();

    expect(mod.snapshot().chat.map((m) => m.id)).toEqual(['today-1']);

    // Midnight rollover emits and clears active chat immediately without any incoming message
    nowMs = new Date(2026, 11, 8, 0, 1, 0, 0).getTime();
    const changed = mod.checkDayRollover(nowMs);
    expect(changed).toBe(true);
    expect(mod.snapshot().chat).toEqual([]);
    await flush();
    expect(snapshots).toBeGreaterThan(0);

    // Send a new message and clear manually
    s.push({ t: 'chat', msg: { id: 'today-2', from: 'pos', author: 'Caja', text: 'Hola', at: new Date(nowMs).toISOString() } });
    await flush();
    expect(mod.snapshot().chat.map((m) => m.id)).toEqual(['today-2']);

    const clearedSnap = mod.clearChat();
    expect(clearedSnap.chat).toEqual([]);
    expect(chatHistory.getDayMessages('2026-12-08').map((m) => m.id)).toEqual(['today-2']);
    expect(chatHistory.getDayMessages('2026-12-07').map((m) => m.id)).toEqual(['today-1']);

    await mod.stop();
  });

  it('matches repeated messages one-to-one across replays, preserving pending locals', async () => {
    const db = await makeDb();
    const now = new Date(2026, 11, 7, 20).getTime();
    const service = new ChatHistoryService(db, { now: () => now });
    const msg = (id: string, delta: number): ChatMessage => ({ id, from: 'dj', author: 'DJ', text: 'Listo', at: new Date(now + delta).toISOString() });
    const p1 = msg('dj-one', 0), p2 = msg('dj-two', 2000), c1 = msg('server-one', 1000), c2 = msg('server-two', 3000);
    service.archiveAndFilter([p1, p2]);
    expect(service.archiveAndFilter([p1, p2, c1]).map((m) => m.id)).toEqual(['dj-two', 'server-one']);
    expect(service.archiveAndFilter([p1, p2, c1]).map((m) => m.id)).toEqual(['dj-two', 'server-one']);
    expect(service.getDayMessages('2026-12-07')).toHaveLength(2);
    expect(service.archiveAndFilter([p1, p2, c1, c2]).map((m) => m.id)).toEqual(['server-one', 'server-two']);
    expect(service.getDayMessages('2026-12-07')).toHaveLength(2);
    service.clearActiveSession('manual', now + 500);
    expect(service.archiveAndFilter([p1, c1]).map((m) => m.id)).toEqual([]);
  });

  it('keeps invalid timestamps stable on replay and excludes messages cleared at the same millisecond', async () => {
    const db = await makeDb();
    let now = new Date(2026, 11, 7, 20).getTime();
    const service = new ChatHistoryService(db, { now: () => now });
    const message: ChatMessage = { id: 'invalid', from: 'pos', author: 'Caja', text: 'Hola', at: 'bad' };
    expect(service.archiveAndFilter([message])).toHaveLength(1);
    service.clearActiveSession('manual');
    expect(service.archiveAndFilter([message])).toEqual([]);
    now += 1000;
    expect(service.archiveAndFilter([message])).toEqual([]);
  });

  it('bounds and paginates messages and validates calendar dates', async () => {
    const db = await makeDb();
    const now = new Date(2026, 11, 7, 20).getTime();
    const service = new ChatHistoryService(db, { now: () => now });
    service.archiveAndFilter(Array.from({ length: 250 }, (_, i) => ({ id: `pos-${i}`, from: 'pos', author: 'Caja', text: String(i), at: new Date(now + i).toISOString() })));
    expect(service.getDayMessages('2026-12-07')).toHaveLength(200);
    expect(service.getDayMessages('2026-12-07', 200)).toHaveLength(50);
    expect(service.getDayMessages('2026-02-30')).toEqual([]);
    expect(service.getDayMessages('2026-12-07 OR 1=1')).toEqual([]);
    expect(service.listDays(1)).toEqual([]);
    service.archiveAndFilter(Array.from({ length: 105 }, (_, i) => ({ id: `day-${i}`, from: 'pos', author: 'Caja', text: 'Hola', at: new Date(2026, 11, 6 - i, 20).toISOString() })));
    expect(service.listDays()).toHaveLength(100);
    expect(service.listDays(100)).toHaveLength(6);
  });

  it('automatically emits an empty snapshot at midnight without receiving another frame', async () => {
    const db = await makeDb();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 23, 59, 50));
    const mod = createSongRequestsModule({ settings: db, db,
      http: fakeCloud(() => ({ status: 200, body: {} })).http,
      openSocket: (url) => new FakeSocket(url), search: async () => [],
      getTasteSnapshot: () => ({ dislikedVideoIds: new Set(), blockedNames: new Set() }), onSnapshot: vi.fn()
    });
    try {
      mod.start();
      await vi.advanceTimersByTimeAsync(1);
      // Isolate the rollover scheduler from transport setup.
      const cloud = mod.cloud as unknown as { chat: ChatMessage[] };
      const message: ChatMessage = { id: 'midnight', from: 'pos', author: 'Caja', text: 'Hola', at: new Date().toISOString() };
      cloud.chat = mod.chatHistory!.archiveAndFilter([message]);
      expect(mod.snapshot().chat).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(9999);
      expect(mod.snapshot().chat).toEqual([]);
      expect(mod.chatHistory!.getDayMessages('2026-12-07')).toHaveLength(1);
      await mod.stop();
    } finally { vi.useRealTimers(); }
  });

  it('works cleanly with CloudMusicConnector even when chatHistory is omitted', async () => {
    const db = await makeDb();
    const { hub, gateway } = makeHub();
    const { http } = fakeCloud(() => ({
      status: 200,
      body: { venueId: 'ab12cd34', hostSecret: 'secret-secret-secret-123', business: { name: 'Nativos', slug: 'nativos' } }
    }));
    const cloud = new CloudMusicConnector({
      hub,
      gateway,
      settings: db,
      http,
      openSocket: (url) => new FakeSocket(url)
    });
    expect(cloud.clearChat()).toEqual([]);
    expect(cloud.checkDayRollover()).toBe(false);
  });
});
