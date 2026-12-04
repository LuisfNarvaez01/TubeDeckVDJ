import { afterEach, describe, expect, it, vi } from 'vitest';
import { MicMonitor } from '../../../src/renderer/karaoke/MicMonitor';
import { getKaraokeController } from '../../../src/renderer/karaoke/KaraokeController';
import { useKaraokeStore } from '../../../src/renderer/karaoke/useKaraokeStore';
import { flushPromoSave, usePromoStore } from '../../../src/renderer/store/usePromoStore';
import { defaultPromosConfig } from '../../../src/shared/promo';
import { PromoRotation } from '../../../src/renderer/video/promoCard';
import { OverlayCompositor } from '../../../src/renderer/video/OverlayCompositor';
import { pickBest, type PlayedRef, type ScoreContext } from '../../../src/renderer/dj/automix/scoreCandidate';
import {
  QueueAndAutomixEngine,
  type AutomixCallbacks,
  type AutomixOptions,
  type AutomixTickContext
} from '../../../src/renderer/dj/QueueAndAutomixEngine';
import type { YouTubeTrack } from '../../../src/shared/types';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function fakeMedia() {
  const stops: number[] = [];
  const stream = { getTracks: () => [{ stop: () => void stops.push(1) }] } as unknown as MediaStream;
  let release: (s: MediaStream) => void = () => undefined;
  const getUserMedia = vi.fn(() => new Promise<MediaStream>((res) => (release = res)));
  const md = { enumerateDevices: async () => [{ kind: 'audioinput' } as MediaDeviceInfo], getUserMedia };
  return { md, stops, stream, getUserMedia, release: () => release(stream) };
}

describe('MicMonitor start/stop races', () => {
  it('stop() while getUserMedia is pending releases the stream when it arrives', async () => {
    const f = fakeMedia();
    const m = new MicMonitor();
    const started = m.start('', f.md);
    await vi.waitFor(() => expect(f.getUserMedia).toHaveBeenCalled());
    m.stop();
    f.release();
    await started;
    expect(f.stops.length).toBe(1);
    expect(m.read()).toBeNull();
  });

  it('two simultaneous starts open the microphone once', async () => {
    const f = fakeMedia();
    class Ctx {
      sampleRate = 48000;
      createMediaStreamSource() { return { connect: () => undefined }; }
      createAnalyser() { return { fftSize: 0, getFloatTimeDomainData: () => undefined }; }
      close() { return Promise.resolve(); }
    }
    vi.stubGlobal('AudioContext', Ctx);
    const m = new MicMonitor();
    const a = m.start('', f.md);
    const b = m.start('', f.md);
    await vi.waitFor(() => expect(f.getUserMedia).toHaveBeenCalled());
    f.release();
    expect(await a).toBe('ok');
    expect(await b).toBe('ok');
    expect(f.getUserMedia).toHaveBeenCalledTimes(1);
    m.stop();
  });

  it('a failing AudioContext closes the tracks', async () => {
    const f = fakeMedia();
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no audio'); } });
    const m = new MicMonitor();
    const started = m.start('', f.md);
    await vi.waitFor(() => expect(f.getUserMedia).toHaveBeenCalled());
    f.release();
    expect(await started).toBe('error');
    expect(f.stops.length).toBe(1);
  });
});

describe('promo store', () => {
  it('an updater sees the latest config, so overlapping edits are both kept', async () => {
    vi.useFakeTimers();
    const setSetting = vi.fn(async () => ({ success: true }));
    vi.stubGlobal('tubedeckAPI', { setSetting });
    (window as unknown as { tubedeckAPI: unknown }).tubedeckAPI = { setSetting };
    usePromoStore.setState({ config: defaultPromosConfig() });
    const a = usePromoStore.getState().save((c) => ({ ...c, everyMin: 7 }));
    const b = usePromoStore.getState().save((c) => ({ ...c, card: { ...c.card, title: 'Hola' } }));
    expect(usePromoStore.getState().config).toMatchObject({ everyMin: 7, card: { title: 'Hola' } });
    await vi.advanceTimersByTimeAsync(400);
    await Promise.all([a, b]); // the cancelled first save is released too
    expect(setSetting).toHaveBeenCalledTimes(1);
  });

  it('flushPromoSave writes pending changes right away (closing the app)', async () => {
    vi.useFakeTimers();
    const setSetting = vi.fn(async () => ({ success: true }));
    (window as unknown as { tubedeckAPI: unknown }).tubedeckAPI = { setSetting };
    const p = usePromoStore.getState().save((c) => ({ ...c, everyMin: 9 }));
    flushPromoSave();
    await p;
    expect(setSetting).toHaveBeenCalledTimes(1);
    expect((setSetting.mock.calls[0] as unknown[])[1]).toMatchObject({ everyMin: 9 });
  });
});

describe('promo waits for the banner and the OSD', () => {
  const base = { active: true, everyMin: 10, remainingSec: 120, transitioning: false };
  it('does not start while busy, starts once free', () => {
    const r = new PromoRotation();
    r.tick(0, base);
    expect(r.tick(10 * 60_000, { ...base, busy: true })).toBe(false);
    expect(r.tick(10 * 60_000 + 500, base)).toBe(true);
  });
  it('the compositor reports banner and OSD visibility', () => {
    const c = new OverlayCompositor();
    expect(c.isOsdVisible(0)).toBe(false);
    c.triggerRequestBanner('Ana', 1000, 5000);
    expect(c.isRequestBannerVisible(2000)).toBe(true);
    c.triggerTrackOsd('Bichota', 'Karol G', 1000);
    expect(c.isOsdVisible(2000)).toBe(true);
    expect(c.isOsdVisible(1000 + 600_000)).toBe(false);
  });
});

describe('karaoke lyrics offset reaches the store', () => {
  it('nudging publishes the offset', () => {
    const ctl = getKaraokeController() as unknown as { lines: unknown[]; lastVideoId: string | null; nudgeOffset: (n: number, f: () => Promise<never>) => void };
    ctl.lines = [{ timeMs: 0, text: 'x' }];
    ctl.lastVideoId = 'vid00000001';
    ctl.nudgeOffset(100, (async () => ({ success: true, data: 100 })) as never);
    expect(useKaraokeStore.getState().lyrics).toEqual({ has: true, offsetMs: 100 });
  });
});

const id = (n: number): string => `vid${String(n).padStart(8, '0')}`;
const yt = (n: number, title: string, channel: string, extra: Partial<YouTubeTrack> = {}): YouTubeTrack => ({
  videoId: id(n), title, channel, durationSec: 200, thumbnailUrl: '', isLive: false, ...extra
});

describe('Automix radio after a full seed cycle', () => {
  const OPTS: AutomixOptions = {
    enabled: true, preloadLeadSec: 30, preloadMode: 'immediate', crossfadeDurationSec: 8,
    outroTriggerSec: 8, autoRadioEnabled: true, fadeType: 'smart-crossfade'
  };
  const tick: AutomixTickContext = {
    activeDeck: 'A', activeVideoId: id(1), otherDeckVideoId: null, elapsedSec: 60, remainingSec: 120,
    isActivePlaying: true, isActiveEnded: false, activeTitle: 'Feid - Normal', activeChannel: 'Feid'
  };

  it('stops asking every tick when nothing fits, then waits the cooldown', async () => {
    const engine = new QueueAndAutomixEngine();
    // balada never follows reggaeton, even with every relaxable rule off
    const fetchSuggestedTracks = vi.fn(async () => [yt(60, 'Cristian Castro - Azul', 'Cristian Castro', { official: true })]);
    const cbs: AutomixCallbacks = {
      loadDeck: vi.fn(async () => {}), startTransition: vi.fn(async () => {}), onTrackSkipped: vi.fn(),
      fetchSuggestedTracks,
      getAutomixInsights: async () => ({ slotTracks: [], knownVideoIds: [], affinity: {} })
    };
    for (let i = 0; i < 40; i += 1) await engine.tick(tick, OPTS, cbs, 1_000_000 + i * 100);
    const afterCycle = fetchSuggestedTracks.mock.calls.length;
    expect(afterCycle).toBeLessThanOrEqual(6);
    await engine.tick(tick, OPTS, cbs, 1_000_000 + 4000 + 9000);
    expect(fetchSuggestedTracks.mock.calls.length).toBe(afterCycle + 1);
  });

  it('relaxing the artist gap accepts a song the strict rules refuse', () => {
    const recent: PlayedRef[] = [{ videoId: id(1), title: 'Normal', channel: 'Feid', genre: 'reggaeton' }];
    const ctx: ScoreContext = { recent, runTarget: 4, lastPlayedAt: new Map(), insights: { knownVideoIds: [], affinity: {} }, now: 1_000_000_000 };
    const pool = [yt(2, 'Feid - Otra', 'Feid', { official: true })];
    expect(pickBest(ctx, pool, () => 0.5)).toBeNull();
    expect(pickBest({ ...ctx, relaxArtist: true }, pool, () => 0.5)).not.toBeNull();
  });
});
