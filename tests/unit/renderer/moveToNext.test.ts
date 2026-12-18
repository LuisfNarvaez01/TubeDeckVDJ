import { describe, expect, it, vi } from 'vitest';
import { QueueAndAutomixEngine } from '../../../src/renderer/dj/QueueAndAutomixEngine';
import type { YouTubeTrack } from '../../../src/shared/types';

function makeTrack(id: string, title = `Song ${id}`): YouTubeTrack {
  return {
    videoId: id.padEnd(11, '0').slice(0, 11),
    title,
    channel: 'Artist',
    durationSec: 200,
    thumbnailUrl: '',
    isLive: false
  };
}

async function preloadFirstOntoB(engine: QueueAndAutomixEngine): Promise<void> {
  await engine.tick(
    {
      activeDeck: 'A',
      activeVideoId: 'playing0001',
      otherDeckVideoId: null,
      elapsedSec: 100,
      remainingSec: 100,
      isActivePlaying: true,
      isActiveEnded: false,
      activeTitle: 'Now Playing'
    },
    {
      enabled: true,
      preloadLeadSec: 45,
      preloadMode: 'immediate',
      crossfadeDurationSec: 6,
      outroTriggerSec: 15,
      autoRadioEnabled: false,
      fadeType: 'smart-crossfade'
    },
    {
      loadDeck: vi.fn().mockResolvedValue(undefined),
      startTransition: vi.fn().mockResolvedValue(undefined),
      onTrackSkipped: vi.fn()
    }
  );
}

describe('QueueAndAutomixEngine.promoteToNext', () => {
  it('moves a pending item to index 0, reverts preloaded queue item to pending and clears deck claim', async () => {
    const engine = new QueueAndAutomixEngine();
    const first = engine.enqueue(makeTrack('trackaaaaaa', 'First'));
    const second = engine.enqueue(makeTrack('trackbbbbbb', 'Second'));

    await preloadFirstOntoB(engine);
    expect(engine.hasReadyNextTrack('B')).toBe(true);
    expect(engine.getQueue()[0].status).toBe('loaded');

    const vBefore = engine.getQueueVersion();
    const res = engine.promoteToNext(second.queueId, 'B');

    expect(res.evictedDeck).toBe('B');
    expect(res.promoted?.queueId).toBe(second.queueId);
    expect(engine.hasReadyNextTrack('B')).toBe(false);
    expect(engine.getQueueVersion()).toBeGreaterThan(vBefore);

    const q = engine.getQueue();
    expect(q[0].queueId).toBe(second.queueId);
    expect(q[0].pinned).toBe(true);
    expect(q[1].queueId).toBe(first.queueId);
    expect(q[1].status).toBe('pending');
  });

  it('clears a manual load claim on the inactive deck when promoting a queue item', () => {
    const engine = new QueueAndAutomixEngine();
    const manualTrack = makeTrack('manual11111', 'Manual on B');
    engine.claimDeckForManualLoad('B', manualTrack);
    expect(engine.hasReadyNextTrack('B')).toBe(true);

    const next = engine.enqueue(makeTrack('next2222222', 'Promoted'));
    const res = engine.promoteToNext(next.queueId, 'B');

    expect(res.evictedDeck).toBe('B');
    expect(engine.hasReadyNextTrack('B')).toBe(false);
    expect(engine.getQueue()[0].queueId).toBe(next.queueId);
  });

  it('moveToNext delegates to promoteToNext and places the item at index 0', async () => {
    const engine = new QueueAndAutomixEngine();
    engine.enqueue(makeTrack('aaaaaaaaaaa', 'A'));
    const b = engine.enqueue(makeTrack('bbbbbbbbbbb', 'B'));
    await preloadFirstOntoB(engine);

    engine.moveToNext(b.queueId);
    expect(engine.getQueue()[0].queueId).toBe(b.queueId);
    expect(engine.getQueue()[1].status).toBe('pending');
    expect(engine.hasReadyNextTrack('B')).toBe(false);
  });
});
