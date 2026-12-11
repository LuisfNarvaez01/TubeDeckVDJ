import { describe, expect, it, vi } from 'vitest';
import type { ResolvedCloudPromo } from '../../../src/shared/lantifyControl';
import { defaultPromosConfig } from '../../../src/shared/promo';
import type { YouTubeTrack } from '../../../src/shared/types';
import { QueueAndAutomixEngine } from '../../../src/renderer/dj/QueueAndAutomixEngine';
import { buildCloudQueueSnapshot, executeRemoteCtl, type RemoteCtlAdapters } from '../../../src/renderer/dj/lantifyControlBridge';
import type { OverlayCompositor } from '../../../src/renderer/video/OverlayCompositor';
import { PromoDriver } from '../../../src/renderer/video/promoDriver';

function makeTrack(videoId: string, title: string, channel = 'Karol G'): YouTubeTrack {
  return {
    videoId,
    title,
    channel,
    durationSec: 200,
    thumbnailUrl: '',
    isLive: false
  };
}

function makeAdapters(engine: QueueAndAutomixEngine, active: YouTubeTrack | null = makeTrack('onAir000001', 'Tusa')): RemoteCtlAdapters {
  return {
    getQueueVersion: () => engine.getQueueVersion(),
    bumpQueueVersion: () => engine.bumpQueueVersion(),
    getQueue: () => engine.getQueue(),
    findTrackById: (id) => (id === 'found000002' ? makeTrack('found000002', 'Provenza') : null),
    getActiveTrack: () => (active ? { deck: 'A', track: active } : null),
    skipToNext: vi.fn(async () => true),
    pauseActive: vi.fn(async () => Boolean(active)),
    resumeActive: vi.fn(async () => Boolean(active)),
    setVolumePercent: vi.fn(),
    playTrackNow: vi.fn(async () => {}),
    enqueueTrack: (track, at) => {
      engine.enqueueAt(track, 'lantify', at);
    },
    removeQueueItem: (id) => {
      const hit = engine.dequeueById(id);
      return Boolean(hit);
    },
    moveQueueItem: (id, to) => engine.moveById(id, to),
    dismissTrack: (t) => engine.dismissSong(t)
  };
}

describe('lantifyControlBridge & PromoDriver cloud flyers', () => {
  it('handles STALE_QUEUE, NOT_FOUND, move clamping, and source:lantify enqueue', async () => {
    const engine = new QueueAndAutomixEngine();
    const q1 = engine.enqueue(makeTrack('t1aaaaaaaaa', 'Tema 1'), 'user');
    const q2 = engine.enqueue(makeTrack('t2bbbbbbbbb', 'Tema 2'), 'user');
    const q3 = engine.enqueue(makeTrack('t3ccccccccc', 'Tema 3'), 'user');
    const adapters = makeAdapters(engine);

    const stale = await executeRemoteCtl(
      { id: 'r1', action: 'remove', now: false, queueId: q1.queueId, queueVersion: engine.getQueueVersion() - 1 },
      null,
      adapters
    );
    expect(stale).toMatchObject({ status: 'rejected', error: 'STALE_QUEUE' });
    expect(engine.getQueue()).toHaveLength(3);

    const missing = await executeRemoteCtl(
      { id: 'r2', action: 'remove', now: false, queueId: 'does-not-exist', queueVersion: engine.getQueueVersion() },
      null,
      adapters
    );
    expect(missing).toMatchObject({ status: 'rejected', error: 'NOT_FOUND' });

    // Move q1 beyond length -> clamps to end
    const moved = await executeRemoteCtl(
      { id: 'm1', action: 'move', queueId: q1.queueId, to: 99, queueVersion: engine.getQueueVersion() },
      null,
      adapters
    );
    expect(moved.status).toBe('ok');
    expect(engine.getQueue().map((q) => q.queueId)).toEqual([q2.queueId, q3.queueId, q1.queueId]);

    // Enqueue at 'next' with source: 'lantify'
    const enq = await executeRemoteCtl(
      { id: 'e1', action: 'enqueue', trackId: 'found000002', at: 'next' },
      null,
      adapters
    );
    expect(enq.status).toBe('ok');
    expect(engine.getQueue()[0].source).toBe('lantify');

    const snap = buildCloudQueueSnapshot({
      version: engine.getQueueVersion(),
      nowMs: 123456,
      paused: false,
      masterGain: 0.75,
      activeTrack: makeTrack('onAir000001', 'Tusa'),
      currentTimeSec: 12.5,
      trackStartedAtMs: 100000,
      queue: engine.getQueue()
    });
    expect(snap.volume).toBe(75);
    expect(snap.upNext[0].source).toBe('lantify');
    expect(snap.nowPlaying?.positionMs).toBe(12500);
  });

  it('handles v1.2 remove { now: true } by dismissing track, skipping, and returning NOT_FOUND when idle', async () => {
    const engine = new QueueAndAutomixEngine();
    const activeTrack = makeTrack('kick0000001', 'Canción Quitar');
    const adapters = makeAdapters(engine, activeTrack);

    const vBefore = engine.getQueueVersion();
    const res = await executeRemoteCtl({ id: 'now-1', action: 'remove', now: true }, null, adapters);
    expect(res.status).toBe('ok');
    expect(res.queueVersion).toBe(vBefore + 1);
    expect(adapters.skipToNext).toHaveBeenCalledTimes(1);
    expect(engine.isDismissed(activeTrack)).toBe(true);

    const emptyAdapters = makeAdapters(engine, null);
    const resIdle = await executeRemoteCtl({ id: 'now-2', action: 'remove', now: true }, null, emptyAdapters);
    expect(resIdle).toMatchObject({ status: 'rejected', error: 'NOT_FOUND' });
  });

  it('rotates active cloud flyers as text cards when imageDataUrl is null and skips outside schedule', () => {
    const driver = new PromoDriver();
    const setPromoCue = vi.fn();
    const comp = {
      isRequestBannerVisible: () => false,
      isOsdVisible: () => false,
      setPromoCue
    } as unknown as OverlayCompositor;

    const cfg = { ...defaultPromosConfig(), screenEnabled: true, everyMin: 2 };
    const flyers: ResolvedCloudPromo[] = [
      {
        id: 'cf1',
        title: 'Promo Nocturna',
        text: '2x1 aguardiente',
        days: [5],
        start: '20:00',
        end: '02:00',
        seconds: 10,
        imageDataUrl: null
      }
    ];

    const friday21 = new Date(2026, 11, 11, 21, 0);
    driver.update(comp, 0, cfg, { remainingSec: 120, transitioning: false }, friday21, flyers);
    driver.update(comp, 120_000, cfg, { remainingSec: 120, transitioning: false }, friday21, flyers);
    expect(setPromoCue).toHaveBeenLastCalledWith(
      { card: { kind: 'card', type: 'text', title: 'Promo Nocturna', detail: '2x1 aguardiente' } },
      120_000,
      'cf:cf1:Promo Nocturna|2x1 aguardiente'
    );

    // Outside schedule (Friday 14:00) -> nothing shown
    const friday14 = new Date(2026, 11, 11, 14, 0);
    driver.update(comp, 122_000, cfg, { remainingSec: 120, transitioning: false }, friday14, flyers);
    expect(setPromoCue).toHaveBeenLastCalledWith(null, 122_000, '');
  });

  it('rejects next with NOT_FOUND without bumping queueVersion when skip fails even with active track', async () => {
    const engine = new QueueAndAutomixEngine();
    const activeTrack = makeTrack('onAir000001', 'Tusa');
    const adapters = makeAdapters(engine, activeTrack);
    adapters.skipToNext = vi.fn(async () => false);
    const vBefore = engine.getQueueVersion();

    const res = await executeRemoteCtl({ id: 'next-fail', action: 'next' }, null, adapters);
    expect(res).toEqual({ status: 'rejected', error: 'NOT_FOUND', queueVersion: vBefore });
    expect(engine.getQueueVersion()).toBe(vBefore);
  });

  it('bumps queueVersion when tick prunes an already-played youtube-radio suggestion', async () => {
    const engine = new QueueAndAutomixEngine();
    const dup = makeTrack('dupRadio1234', 'Repetida Radio');
    engine.recordPlayed(dup.videoId, dup.title, 1000, dup.channel);
    engine.enqueue(dup, 'youtube-radio');
    const vBefore = engine.getQueueVersion();

    await engine.tick(
      {
        activeDeck: 'A',
        activeVideoId: 'playingNow01',
        otherDeckVideoId: null,
        remainingSec: 20,
        isActivePlaying: true,
        isActiveEnded: false
      },
      {
        enabled: true,
        autoRadioEnabled: false,
        crossfadeDurationSec: 5,
        outroTriggerSec: 10,
        fadeType: 'smart-crossfade',
        preloadLeadSec: 30
      },
      {
        loadDeck: async () => undefined,
        startTransition: async () => undefined,
        onTrackSkipped: () => undefined
      }
    );

    expect(engine.getQueue()).toHaveLength(0);
    expect(engine.getQueueVersion()).toBeGreaterThan(vBefore);
  });
});
