import { describe, it, expect, vi } from 'vitest';
import { DualDeckMediaSync } from '../../../src/renderer/audio/DualDeckMediaSync';

function createFakeMediaElement(tag: 'audio' | 'video'): HTMLMediaElement {
  const listeners = new Map<string, Set<EventListener>>();
  const el = {
    tagName: tag.toUpperCase(),
    src: '',
    crossOrigin: null as string | null,
    muted: false,
    currentTime: 0,
    playbackRate: 1,
    defaultPlaybackRate: 1,
    preservesPitch: true,
    readyState: 4,
    paused: true,
    seeking: false,
    ended: false,
    load: vi.fn(() => {
      // Simulate Chromium resetting live playbackRate back to 1 on load()
      el.playbackRate = 1;
      const set = listeners.get('canplay');
      if (set) {
        for (const fn of set) fn(new Event('canplay'));
      }
    }),
    play: vi.fn(async () => {
      el.paused = false;
    }),
    pause: vi.fn(() => {
      el.paused = true;
    }),
    addEventListener: vi.fn((type: string, fn: EventListener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    }),
    dispatchEvent: vi.fn((evt: Event) => {
      const set = listeners.get(evt.type);
      if (set) {
        for (const fn of set) fn(evt);
      }
      return true;
    })
  };
  return el as unknown as HTMLMediaElement;
}

describe('DualDeckMediaSync', () => {
  it('routes dash-split to audio master + muted video and replicates playbackRate/preservesPitch', async () => {
    const audioEl = createFakeMediaElement('audio') as HTMLAudioElement;
    const videoEl = createFakeMediaElement('video') as HTMLVideoElement;
    const sync = new DualDeckMediaSync('A', { audioEl, videoEl });

    const elements = await sync.load({
      mode: 'dash-split',
      videoUrl: 'http://127.0.0.1:9999/stream/abc12345678/video?token=t',
      audioUrl: 'http://127.0.0.1:9999/stream/abc12345678/audio?token=t'
    });

    expect(elements.audioSourceEl).toBe(audioEl);
    expect(elements.videoEl).toBe(videoEl);
    expect(videoEl.muted).toBe(true);
    expect(videoEl.crossOrigin).toBe('anonymous');
    expect(audioEl.crossOrigin).toBe('anonymous');

    sync.setPlaybackRate(1.06, true);
    expect(audioEl.playbackRate).toBe(1.06);
    expect(videoEl.playbackRate).toBe(1.06);
    expect((audioEl as unknown as { preservesPitch: boolean }).preservesPitch).toBe(true);
    expect((videoEl as unknown as { preservesPitch: boolean }).preservesPitch).toBe(true);
  });

  it('soft-nudges small DASH drift without seeking and hard-seeks only on >0.65s drift with 2500ms cooldown', async () => {
    const audioEl = createFakeMediaElement('audio') as HTMLAudioElement;
    const videoEl = createFakeMediaElement('video') as HTMLVideoElement;
    const sync = new DualDeckMediaSync('B', { audioEl, videoEl });

    await sync.load({
      mode: 'dash-split',
      videoUrl: 'http://127.0.0.1:9999/stream/abc12345678/video?token=t',
      audioUrl: 'http://127.0.0.1:9999/stream/abc12345678/audio?token=t'
    });
    await sync.play();

    // Small 150ms drift (<= 0.65s): softly nudges video playbackRate without touching currentTime
    audioEl.currentTime = 12.5;
    videoEl.currentTime = 12.35;
    expect(sync.syncDrift(1000)).toBe(false);
    expect(videoEl.currentTime).toBe(12.35);
    expect(videoEl.playbackRate).toBeGreaterThan(1);

    // Drift back within <= 60ms: restores nominal video playbackRate
    videoEl.currentTime = 12.48;
    expect(sync.syncDrift(1200)).toBe(false);
    expect(videoEl.playbackRate).toBe(1);

    // Large drift (> 0.65s): performs hard seek once, then enforces 2500ms cooldown
    audioEl.currentTime = 20.0;
    videoEl.currentTime = 19.1;
    expect(sync.syncDrift(1500)).toBe(true);
    expect(videoEl.currentTime).toBe(20.0);

    videoEl.currentTime = 19.1;
    expect(sync.syncDrift(2500)).toBe(false);
    expect(videoEl.currentTime).toBe(19.1);

    expect(sync.syncDrift(4100)).toBe(true);
    expect(videoEl.currentTime).toBe(20.0);

    // Temporary jog bend scales base playbackRate and restores cleanly
    sync.setPlaybackRate(1.04, true);
    sync.setTemporaryBend(1.03);
    expect(audioEl.playbackRate).toBeCloseTo(1.04 * 1.03, 5);
    expect(videoEl.playbackRate).toBeCloseTo(1.04 * 1.03, 5);
    sync.setTemporaryBend(1);
    expect(audioEl.playbackRate).toBeCloseTo(1.04, 5);

    expect(sync.isEnded()).toBe(false);
    (audioEl as unknown as { ended: boolean }).ended = true;
    expect(sync.isEnded()).toBe(true);

    await sync.seek(45.5);
    expect(audioEl.currentTime).toBe(45.5);
    expect(videoEl.currentTime).toBe(45.5);
  });

  it('detects a frozen picture when checked every frame (16 ms ticks), not only on big audio jumps', async () => {
    const audioEl = createFakeMediaElement('audio') as HTMLAudioElement;
    const videoEl = createFakeMediaElement('video') as HTMLVideoElement;
    const sync = new DualDeckMediaSync('A', { audioEl, videoEl });
    await sync.load({
      mode: 'dash-split',
      videoUrl: 'http://127.0.0.1:9999/stream/abc12345678/video?token=t',
      audioUrl: 'http://127.0.0.1:9999/stream/abc12345678/audio?token=t'
    });
    await sync.play();

    let t = 1000;
    audioEl.currentTime = 10;
    videoEl.currentTime = 10;
    expect(sync.checkVideoHealth(t)).toBe('ok');
    // Picture freezes at 10.0 while the audio keeps going, polled like requestAnimationFrame.
    const results: string[] = [];
    for (let i = 0; i < 220; i += 1) {
      t += 16;
      audioEl.currentTime += 0.016;
      results.push(sync.checkVideoHealth(t));
    }
    expect(results).toContain('kicked');
  });

  it('detects frozen video while audio progresses and auto-downgrades quality without stopping audio', async () => {
    const audioEl = createFakeMediaElement('audio') as HTMLAudioElement;
    const videoEl = createFakeMediaElement('video') as HTMLVideoElement;
    const onQualityDowngraded = vi.fn();
    const sync = new DualDeckMediaSync('A', { audioEl, videoEl });

    await sync.load({
      mode: 'dash-split',
      videoUrl: 'http://127.0.0.1:9999/stream/abc12345678/video?token=t',
      audioUrl: 'http://127.0.0.1:9999/stream/abc12345678/audio?token=t',
      preferredQuality: 'auto',
      videoQualityUrls: {
        '720p': 'http://127.0.0.1:9999/stream/abc12345678/video?token=t&quality=720p',
        '480p': 'http://127.0.0.1:9999/stream/abc12345678/video?token=t&quality=480p'
      },
      onQualityDowngraded
    });
    expect(sync.getActiveQuality()).toBe('720p');
    await sync.play();

    // Simulate audio advancing while video stays frozen at 5.0s
    videoEl.currentTime = 5.0;
    audioEl.currentTime = 5.1;
    expect(sync.checkVideoHealth(1000)).toBe('ok');

    audioEl.currentTime = 5.3;
    expect(sync.checkVideoHealth(2000)).toBe('ok');

    // First stall window >= 2500ms -> kicks video
    audioEl.currentTime = 7.6;
    expect(sync.checkVideoHealth(4600)).toBe('kicked');

    // Still frozen 2600ms later -> downgrades 720p -> 480p seamlessly while audio stays unpaused
    audioEl.currentTime = 10.3;
    expect(sync.checkVideoHealth(7200)).toBe('downgraded');
    expect(sync.getActiveQuality()).toBe('480p');
    expect(videoEl.src).toContain('quality=480p');
    expect(audioEl.paused).toBe(false);
    expect(onQualityDowngraded).toHaveBeenCalledWith('480p', expect.any(String));

    // Audio-only local file loads cleanly without video element
    const localAud = await sync.load({
      mode: 'muxed',
      mediaKind: 'audio',
      muxedUrl: 'http://127.0.0.1:9999/local/track1?token=t'
    });
    expect(localAud.audioSourceEl).toBe(audioEl);
    expect(sync.getMediaKind()).toBe('audio');
  });

  it('switches to muxed during load() when dash-split video fails to arrive, and never switches audio mid-playback', async () => {
    const audioEl = createFakeMediaElement('audio') as HTMLAudioElement;
    const videoEl = createFakeMediaElement('video') as HTMLVideoElement;
    // Simulate DASH video element stalling at readyState=0 on load
    Object.defineProperty(videoEl, 'readyState', { value: 0, writable: true });
    const onMuxedFallback = vi.fn();
    const sync = new DualDeckMediaSync('A', { audioEl, videoEl });

    const loaded = await sync.load({
      mode: 'dash-split',
      videoUrl: 'http://127.0.0.1:9999/stream/abc12345678/video?token=t',
      audioUrl: 'http://127.0.0.1:9999/stream/abc12345678/audio?token=t',
      muxedUrl: 'http://127.0.0.1:9999/stream/abc12345678/muxed?token=t',
      loadTimeoutMs: 20,
      onMuxedFallback
    });

    expect(sync.getMode()).toBe('muxed');
    expect(loaded.audioSourceEl).toBe(videoEl);
    expect(videoEl.src).toContain('/muxed');
    expect(onMuxedFallback).toHaveBeenCalledTimes(1);

    // Once playback starts in dash-split, audio source is NEVER replaced even if video degrades
    const audioEl2 = createFakeMediaElement('audio') as HTMLAudioElement;
    const videoEl2 = createFakeMediaElement('video') as HTMLVideoElement;
    const onSyncDegraded = vi.fn();
    const sync2 = new DualDeckMediaSync('B', { audioEl: audioEl2, videoEl: videoEl2 });
    const originalAudioSrc = 'http://127.0.0.1:9999/stream/xyz98765432/audio?token=t';
    await sync2.load({
      mode: 'dash-split',
      videoUrl: 'http://127.0.0.1:9999/stream/xyz98765432/video?token=t',
      audioUrl: originalAudioSrc,
      muxedUrl: 'http://127.0.0.1:9999/stream/xyz98765432/muxed?token=t',
      videoQualityUrls: {
        '720p': 'http://127.0.0.1:9999/stream/xyz98765432/video?token=t&quality=720p',
        '480p': 'http://127.0.0.1:9999/stream/xyz98765432/video?token=t&quality=480p'
      },
      onSyncDegraded
    });
    await sync2.play();

    // Simulate slow buffering lag (readyState < 3 and drift > 0.35s) while video creeps slowly
    (videoEl2 as unknown as { readyState: number }).readyState = 2;
    audioEl2.currentTime = 1.0;
    videoEl2.currentTime = 0.5;
    expect(sync2.checkVideoHealth(1000)).toBe('ok');

    audioEl2.currentTime = 3.8;
    videoEl2.currentTime = 2.5;
    expect(sync2.checkVideoHealth(3600)).toBe('kicked');
    expect(audioEl2.src).toBe(originalAudioSrc);

    audioEl2.currentTime = 6.5;
    videoEl2.currentTime = 5.0;
    expect(sync2.checkVideoHealth(6200)).toBe('downgraded');
    expect(sync2.getActiveQuality()).toBe('480p');
    expect(audioEl2.src).toBe(originalAudioSrc);

    // Still lagging after downgrade -> hides video, keeps audio untouched and playing
    audioEl2.currentTime = 6.7;
    videoEl2.currentTime = 5.1;
    expect(sync2.checkVideoHealth(6300)).toBe('ok');

    audioEl2.currentTime = 9.4;
    videoEl2.currentTime = 7.0;
    expect(sync2.checkVideoHealth(9000)).toBe('hide-video');
    expect(sync2.isVideoHidden()).toBe(true);
    expect(sync2.getMode()).toBe('dash-split');
    expect(audioEl2.src).toBe(originalAudioSrc);
    expect(audioEl2.paused).toBe(false);
    expect(onSyncDegraded).toHaveBeenCalledWith('hide-video', expect.any(String));
  });

  it('preserves playbackRate, defaultPlaybackRate and keyLock across load(), hotSwapVideoQuality() and play()', async () => {
    const audioEl = createFakeMediaElement('audio') as HTMLAudioElement;
    const videoEl = createFakeMediaElement('video') as HTMLVideoElement;
    const sync = new DualDeckMediaSync('A', { audioEl, videoEl });

    sync.setPlaybackRate(1.12, false);
    await sync.load({
      mode: 'dash-split',
      videoUrl: 'http://127.0.0.1:9999/stream/abc12345678/video?token=t&quality=720p',
      audioUrl: 'http://127.0.0.1:9999/stream/abc12345678/audio?token=t',
      videoQualityUrls: {
        '720p': 'http://127.0.0.1:9999/stream/abc12345678/video?token=t&quality=720p',
        '360p': 'http://127.0.0.1:9999/stream/abc12345678/video?token=t&quality=360p'
      }
    });

    expect(audioEl.playbackRate).toBe(1.12);
    expect(audioEl.defaultPlaybackRate).toBe(1.12);
    expect(videoEl.playbackRate).toBe(1.12);
    expect(videoEl.defaultPlaybackRate).toBe(1.12);
    expect((audioEl as unknown as { preservesPitch: boolean }).preservesPitch).toBe(false);

    // Hot swapping video quality calls videoEl.load(), must still keep 1.12
    sync.setPreferredQuality('360p');
    expect(videoEl.playbackRate).toBe(1.12);
    expect(videoEl.defaultPlaybackRate).toBe(1.12);
    expect((videoEl as unknown as { preservesPitch: boolean }).preservesPitch).toBe(false);

    // Even if browser tampered with playbackRate before play(), play() enforces effective rate
    audioEl.playbackRate = 1;
    videoEl.playbackRate = 1;
    await sync.play();
    expect(audioEl.playbackRate).toBe(1.12);
    expect(videoEl.playbackRate).toBe(1.12);
  });
});

