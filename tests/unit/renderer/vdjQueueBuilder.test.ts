import { describe, it, expect } from 'vitest';
import type { VdjHistoryEntry } from '../../../src/shared/externalHistory';
import type { YouTubeTrack } from '../../../src/shared/types';
import {
  buildQueueFromVdjEntries,
  formatVdjDayLabel
} from '../../../src/renderer/dj/vdjQueueBuilder';

function makeEntry(i: number, artist: string, title: string, songKey: string): VdjHistoryEntry {
  return {
    id: `e-${i}`,
    day: '2026-12-07',
    playedAt: 1_700_000_000_000 + i * 60_000,
    title,
    artist,
    songKey,
    durationSec: 210,
    bpm: 105,
    sourcePath: 'C:\\VirtualDJ\\History\\2026-12-07.m3u'
  };
}

describe('vdjQueueBuilder', () => {
  it('matches local tracks first and filters YouTube searches with 3.8 quality rules at max concurrency 2', async () => {
    const localTracks: YouTubeTrack[] = [
      {
        videoId: 'local_vivirmivida',
        title: 'Marc Anthony - Vivir Mi Vida',
        channel: 'Local',
        durationSec: 250,
        thumbnailUrl: '',
        isLive: false,
        source: 'local'
      }
    ];

    const entries: VdjHistoryEntry[] = [
      makeEntry(1, 'Marc Anthony', 'Vivir Mi Vida', 'vivirmivida'),
      makeEntry(2, 'Carlos Vives', 'La Bicicleta', 'labicicleta'),
      makeEntry(3, 'Grupo Niche', 'Cali Pachanguero', 'calipachanguero'),
      makeEntry(4, 'Unknown', 'Low Quality Clip', 'lowqualityclip')
    ];

    let inFlight = 0;
    let peakConcurrency = 0;
    const queries: string[] = [];

    const result = await buildQueueFromVdjEntries({
      entries,
      localTracks,
      searchYouTube: async (query) => {
        queries.push(query);
        inFlight += 1;
        peakConcurrency = Math.max(peakConcurrency, inFlight);
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;

        if (query.includes('Bicicleta')) {
          return [
            {
              videoId: 'lowviews0001',
              title: 'Cover random',
              channel: 'RandomUser',
              durationSec: 200,
              thumbnailUrl: '',
              isLive: false,
              viewsText: '1,200 views'
            },
            {
              videoId: 'vives1234567',
              title: 'Carlos Vives, Shakira - La Bicicleta',
              channel: 'CarlosVivesVEVO',
              durationSec: 228,
              thumbnailUrl: '',
              isLive: false,
              official: true
            }
          ];
        }
        if (query.includes('Pachanguero')) {
          return [
            {
              videoId: 'niche1234567',
              title: 'Grupo Niche - Cali Pachanguero',
              channel: 'SalsaHits',
              durationSec: 290,
              thumbnailUrl: '',
              isLive: false,
              viewsText: '15M views'
            }
          ];
        }
        return [
          {
            videoId: 'bad00000001',
            title: 'Random Upload',
            channel: 'Nobody',
            durationSec: 180,
            thumbnailUrl: '',
            isLive: false,
            viewsText: '500 views'
          }
        ];
      }
    });

    expect(peakConcurrency).toBeLessThanOrEqual(2);
    expect(queries).toHaveLength(3); // Entry 1 resolved locally
    expect(result.localCount).toBe(1);
    expect(result.youtubeCount).toBe(2);
    expect(result.unresolvedCount).toBe(1);
    expect(result.tracks.map((t) => t.videoId)).toEqual([
      'local_vivirmivida',
      'vives1234567',
      'niche1234567'
    ]);
  });

  it('formats Hoy and Ayer day labels properly', () => {
    const now = new Date(2026, 11, 7, 20, 0, 0).getTime();
    expect(formatVdjDayLabel('2026-12-07', now)).toBe('Hoy (2026-12-07)');
    expect(formatVdjDayLabel('2026-12-06', now)).toBe('Ayer (2026-12-06)');
    expect(formatVdjDayLabel('2026-12-01', now)).toBe('2026-12-01');
  });
});
