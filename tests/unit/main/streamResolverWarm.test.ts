import { describe, it, expect, vi } from 'vitest';
import {
  StreamResolverService,
  PERSIST_MARGIN_MS,
  type ResolvedStreamStore,
  type YtDlpRunner
} from '../../../src/main/services/StreamResolverService';
import type { ResolvedStream } from '../../../src/shared/types';

const expireSec = (offsetMs: number) => Math.floor((Date.now() + offsetMs) / 1000);

function infoFor(id: string, offsetMs = 3_600_000) {
  return {
    formats: [
      {
        format_id: '22',
        ext: 'mp4',
        height: 720,
        vcodec: 'avc1',
        acodec: 'mp4a',
        fps: 30,
        url: `https://cdn.example/${id}?expire=${expireSec(offsetMs)}`
      }
    ]
  };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `video${String(i).padStart(6, '0')}`);

describe('StreamResolverService warm-up', () => {
  it('resolves at most 2 at a time and in queue order', async () => {
    const started: string[] = [];
    let running = 0;
    let peak = 0;
    const gates: Array<() => void> = [];
    const runner: YtDlpRunner = (id) =>
      new Promise((resolve) => {
        started.push(id);
        running += 1;
        peak = Math.max(peak, running);
        gates.push(() => {
          running -= 1;
          resolve(infoFor(id));
        });
      });
    const svc = new StreamResolverService(runner);
    const list = ids(4);
    svc.warm(list);
    expect(started).toEqual([list[0], list[1]]);
    gates.shift()!();
    await vi.waitFor(() => expect(started).toEqual([list[0], list[1], list[2]]));
    gates.shift()!();
    await vi.waitFor(() => expect(started).toHaveLength(4));
    expect(started).toEqual(list);
    expect(peak).toBe(2);
  });

  it('replace swaps the waiting list and front puts ids first', () => {
    const started: string[] = [];
    const runner: YtDlpRunner = (id) => {
      started.push(id);
      return new Promise(() => {});
    };
    const svc = new StreamResolverService(runner);
    const l = ids(6);
    svc.warm([l[0], l[1], l[2], l[3]]);
    svc.warm([l[4], l[5]], 'replace');
    svc.warm([l[3]], 'front');
    expect(started).toEqual([l[0], l[1]]);
  });
});

describe('StreamResolverService saved URLs and timing', () => {
  it('saves a resolution, serves it from the store after a restart, and reports the source', async () => {
    const saved = new Map<string, ResolvedStream>();
    const store: ResolvedStreamStore = {
      load: (id) => saved.get(id) ?? null,
      save: (e) => void saved.set(e.videoId, e)
    };
    const timings: Array<[string, string]> = [];
    const runner = vi.fn<YtDlpRunner>(async (id) => infoFor(id));
    const first = new StreamResolverService(runner, undefined, {
      store,
      onTiming: (id, _ms, src) => timings.push([id, src])
    });
    await first.resolve('abcdefghijk');
    expect(saved.has('abcdefghijk')).toBe(true);

    const second = new StreamResolverService(runner, undefined, {
      store,
      onTiming: (id, _ms, src) => timings.push([id, src])
    });
    await second.resolve('abcdefghijk');
    expect(runner).toHaveBeenCalledTimes(1);
    expect(timings).toEqual([
      ['abcdefghijk', 'yt-dlp'],
      ['abcdefghijk', 'sqlite']
    ]);
  });

  it('does not save or reuse URLs that expire within the 10 minute margin', async () => {
    const saved = new Map<string, ResolvedStream>();
    const store: ResolvedStreamStore = {
      load: (id) => saved.get(id) ?? null,
      save: (e) => void saved.set(e.videoId, e)
    };
    const runner = vi.fn<YtDlpRunner>(async (id) => infoFor(id, PERSIST_MARGIN_MS - 60_000));
    const svc = new StreamResolverService(runner, undefined, { store });
    await svc.resolve('abcdefghijk');
    expect(saved.size).toBe(0);

    saved.set('abcdefghijk', {
      videoId: 'abcdefghijk',
      mode: 'muxed',
      muxedUrl: 'https://cdn.example/x',
      expiresAtMs: Date.now() + PERSIST_MARGIN_MS - 1000,
      mimeTypes: {}
    });
    const fresh = new StreamResolverService(runner, undefined, { store });
    await fresh.resolve('abcdefghijk');
    expect(runner).toHaveBeenCalledTimes(2);
  });
});
