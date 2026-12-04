import { describe, it, expect } from 'vitest';
import {
  capPlaylist,
  playlistIdFromText,
  withoutQueued
} from '../../../src/renderer/search/playlistPaste';
import type { YouTubeTrack } from '../../../src/shared/types';

const track = (i: number): YouTubeTrack =>
  ({ videoId: `v${String(i).padStart(10, '0')}`, title: `t${i}`, channel: 'c', durationSec: 100, thumbnailUrl: '' }) as YouTubeTrack;

describe('playlist paste', () => {
  it('finds the list id in playlist and watch URLs, ignores plain text', () => {
    expect(playlistIdFromText('https://www.youtube.com/playlist?list=PLabcdefghij123')).toBe('PLabcdefghij123');
    expect(playlistIdFromText('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ&index=2')).toBe('RDdQw4w9WgXcQ');
    expect(playlistIdFromText('bad bunny')).toBeNull();
  });

  it('caps normal lists at 200 and Mix lists at 50, without repeats', () => {
    const many = Array.from({ length: 300 }, (_, i) => track(i));
    expect(capPlaylist(many, 'PLabcdefghij123')).toHaveLength(200);
    expect(capPlaylist(many, 'RDabcdefghij123')).toHaveLength(50);
    expect(capPlaylist([track(1), track(1), track(2)], 'PLabcdefghij123')).toHaveLength(2);
  });

  it('drops songs already in the queue', () => {
    const out = withoutQueued([track(1), track(2), track(3)], [track(2).videoId]);
    expect(out.map((t) => t.title)).toEqual(['t1', 't3']);
  });
});
