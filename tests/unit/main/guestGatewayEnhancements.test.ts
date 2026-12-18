import { describe, expect, it, vi } from 'vitest';
import { GuestGateway } from '../../../src/main/services/GuestGateway';
import { SongRequestsService, type SettingsStore } from '../../../src/main/services/SongRequestsService';
import type { YouTubeTrack } from '../../../src/shared/types';

function makeSettings(): SettingsStore {
  const data = new Map<string, unknown>();
  return {
    getSetting<T>(key: string, fallback: T): T {
      return data.has(key) ? (data.get(key) as T) : fallback;
    },
    setSetting<T>(key: string, value: T): void {
      data.set(key, value);
    }
  };
}

function makeTrack(id: string, title = 'Salsa Clasica'): YouTubeTrack {
  return {
    videoId: id,
    title,
    channel: 'Marc Anthony',
    durationSec: 220,
    thumbnailUrl: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg',
    isLive: false
  };
}

function setup() {
  let clock = 1_700_000_000_000;
  const settings = makeSettings();
  const track = makeTrack('aaaaaaaaaaa');
  const hub = new SongRequestsService({
    settings,
    search: vi.fn().mockResolvedValue([track]),
    getTasteSnapshot: () => ({ dislikedVideoIds: new Set(), blockedNames: new Set() }),
    now: () => clock
  });
  hub.setMode('local');
  const gateway = new GuestGateway({
    hub,
    search: vi.fn().mockResolvedValue([track]),
    getTasteSnapshot: () => ({ dislikedVideoIds: new Set(), blockedNames: new Set() }),
    now: () => clock
  });
  return {
    hub,
    gateway,
    track,
    advanceMs: (ms: number) => {
      clock += ms;
    }
  };
}

describe('GuestGateway enhancements', () => {
  it('requires table and guest name on the first request', async () => {
    const { gateway } = setup();
    const resNoTable = await gateway.request('local', { table: '', guest: 'Luis', query: 'Salsa' }, 'dev-1');
    expect(resNoTable.status).toBe(400);

    const resNoName = await gateway.request('local', { table: '4', guest: '', query: 'Salsa' }, 'dev-1');
    expect(resNoName.status).toBe(400);
  });

  it('locks the first table and guest name per device and allows DJ unlock', async () => {
    const { hub, gateway, advanceMs } = setup();
    const first = await gateway.request('local', { table: '4', guest: 'Luis', query: 'Salsa' }, 'dev-1');
    expect(first.status).toBe(201);

    advanceMs(35_000);
    const second = await gateway.request('local', { table: '99', guest: 'Otro', query: 'Merengue' }, 'dev-1');
    expect(second.status).toBe(201);

    const reqs = hub.getRequests();
    expect(reqs).toHaveLength(2);
    expect(reqs[0].table).toBe('4');
    expect(reqs[0].guest).toBe('Luis');
    expect(reqs[1].table).toBe('4');
    expect(reqs[1].guest).toBe('Luis');

    expect(gateway.listLockedSeats()).toEqual([{ table: '4', guest: 'Luis' }]);

    expect(gateway.unlockSeats('4')).toBe(1);
    expect(gateway.listLockedSeats()).toEqual([]);

    advanceMs(35_000);
    const third = await gateway.request('local', { table: '7', guest: 'Luis', query: 'Bachata' }, 'dev-1');
    expect(third.status).toBe(201);
    expect(hub.getRequests()[2].table).toBe('7');
  });

  it('exposes limits, lockedSeat, moment, and queuedVideoIds in info()', async () => {
    const { hub, gateway } = setup();
    hub.setMoment({ title: '¡Empieza el baile!', body: 'Pide salsa o merengue', genres: ['Salsa', 'Merengue'] });
    hub.setQueuedVideoIds(['bbbbbbbbbbb']);
    hub.setNowPlaying({ title: 'Song', artist: 'Artist', videoId: 'ccccccccccc' });

    await gateway.request('local', { table: '5', guest: 'Ana', query: 'Salsa' }, 'dev-ana');
    const info = gateway.info('local', 'dev-ana') as Record<string, any>;

    expect(info.limits.maxOpenPerClient).toBe(3);
    expect(info.limits.openByClient).toBe(1);
    expect(info.limits.cooldownLeftSec).toBe(30);
    expect(info.limits.lockedSeat).toEqual({ table: '5', guest: 'Ana' });
    expect(info.limits.tableUsedLastHour).toBe(1);
    expect(info.moment).toEqual({ title: '¡Empieza el baile!', body: 'Pide salsa o merengue', genres: ['Salsa', 'Merengue'] });
    expect(info.queuedVideoIds).toEqual(['ccccccccccc', 'bbbbbbbbbbb']);
  });

  it('allows a guest to cancel their own pending request and frees their open quota', async () => {
    const { hub, gateway } = setup();
    const created = await gateway.request('local', { table: '2', guest: 'Maria', query: 'Salsa' }, 'dev-m');
    expect(created.status).toBe(201);
    const id = String(created.body.id);

    const wrongDevice = gateway.cancel('local', id, 'other-dev');
    expect(wrongDevice.status).toBe(403);

    const ok = gateway.cancel('local', id, 'dev-m');
    expect(ok.status).toBe(200);
    expect(hub.find('local', id)?.state).toBe('rejected');

    const info = gateway.info('local', 'dev-m') as Record<string, any>;
    expect(info.limits.openByClient).toBe(0);
  });

  it('exposes pendingReason in request view', async () => {
    const { hub, gateway } = setup();
    const created = await gateway.request('local', { table: '3', guest: 'Carlos', query: 'Salsa' }, 'dev-c');
    const id = String(created.body.id);
    await new Promise((r) => setTimeout(r, 10));
    hub.markPendingReason(`local:${id}`, 'limit_table');

    const status = gateway.status('local', id);
    expect(status.status).toBe(200);
    expect(status.body.pendingReason).toBe('limit_table');
  });
});
