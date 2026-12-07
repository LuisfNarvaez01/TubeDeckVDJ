import type { VdjHistoryEntry } from '../../shared/externalHistory';
import { looseSongKey } from '../../shared/songIdentity';
import type { YouTubeTrack } from '../../shared/types';
import { passesQuality } from './automix/qualityFilter';

export interface VdjQueueBuildProgress {
  done: number;
  total: number;
  resolved: number;
}

export interface VdjQueueBuildResult {
  tracks: YouTubeTrack[];
  localCount: number;
  youtubeCount: number;
  unresolvedCount: number;
}

function toLocalDay(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatVdjDayLabel(day: string, nowMs = Date.now()): string {
  if (day === toLocalDay(nowMs)) return `Hoy (${day})`;
  if (day === toLocalDay(nowMs - 24 * 60 * 60 * 1000)) return `Ayer (${day})`;
  return day;
}

function buildLocalTrackMap(localTracks: YouTubeTrack[]): Map<string, YouTubeTrack> {
  const map = new Map<string, YouTubeTrack>();
  for (const track of localTracks) {
    const byTitle = looseSongKey(track.title);
    if (byTitle && !map.has(byTitle)) {
      map.set(byTitle, track);
    }
    if (track.channel) {
      const byChannelTitle = looseSongKey(`${track.channel} - ${track.title}`);
      if (byChannelTitle && !map.has(byChannelTitle)) {
        map.set(byChannelTitle, track);
      }
    }
  }
  return map;
}

export function findLocalMatchForVdjEntry(
  entry: VdjHistoryEntry,
  localMap: Map<string, YouTubeTrack>
): YouTubeTrack | null {
  if (entry.songKey && localMap.has(entry.songKey)) {
    return localMap.get(entry.songKey) ?? null;
  }
  const titleKey = looseSongKey(entry.title);
  if (titleKey && localMap.has(titleKey)) {
    return localMap.get(titleKey) ?? null;
  }
  return null;
}

export function pickQualityYouTubeMatch(items: YouTubeTrack[]): YouTubeTrack | null {
  const quality = items.filter((item) => !item.isLive && passesQuality(item));
  if (quality.length > 0) return quality[0];
  const fallbackLive = items.filter((item) => passesQuality(item));
  return fallbackLive[0] ?? null;
}

/**
 * Resolves VirtualDJ day entries into playable tracks: checks local library first,
 * then searches YouTube with at most `concurrency` (default 2) parallel queries
 * using the 3.8 quality filter (`passesQuality`).
 */
export async function buildQueueFromVdjEntries(params: {
  entries: VdjHistoryEntry[];
  localTracks: YouTubeTrack[];
  searchYouTube: (query: string) => Promise<YouTubeTrack[]>;
  onProgress?: (progress: VdjQueueBuildProgress) => void;
  signal?: AbortSignal;
  concurrency?: number;
}): Promise<VdjQueueBuildResult> {
  const { entries, localTracks, searchYouTube, onProgress, signal } = params;
  const concurrency = Math.max(1, Math.min(2, params.concurrency ?? 2));
  const localMap = buildLocalTrackMap(localTracks);

  const slots: Array<{ track: YouTubeTrack; origin: 'local' | 'youtube' } | null> = new Array(
    entries.length
  ).fill(null);
  const pendingYouTube: number[] = [];

  let done = 0;
  let resolvedCount = 0;

  for (let i = 0; i < entries.length; i += 1) {
    const local = findLocalMatchForVdjEntry(entries[i], localMap);
    if (local) {
      slots[i] = { track: local, origin: 'local' };
      done += 1;
      resolvedCount += 1;
    } else {
      pendingYouTube.push(i);
    }
  }

  onProgress?.({ done, total: entries.length, resolved: resolvedCount });

  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < pendingYouTube.length) {
      if (signal?.aborted) return;
      const idx = pendingYouTube[cursor];
      cursor += 1;
      const entry = entries[idx];
      const query = entry.artist ? `${entry.artist} ${entry.title}` : entry.title;
      try {
        const items = await searchYouTube(query);
        if (signal?.aborted) return;
        const picked = pickQualityYouTubeMatch(items);
        if (picked) {
          slots[idx] = { track: picked, origin: 'youtube' };
          resolvedCount += 1;
        }
      } catch {
        // ignore single track search failure and continue queue build
      } finally {
        done += 1;
        onProgress?.({ done, total: entries.length, resolved: resolvedCount });
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, pendingYouTube.length) }, () => worker())
  );

  const seenIds = new Set<string>();
  const tracks: YouTubeTrack[] = [];
  let localCount = 0;
  let youtubeCount = 0;
  let unresolvedCount = 0;

  for (const slot of slots) {
    if (!slot) {
      unresolvedCount += 1;
      continue;
    }
    if (seenIds.has(slot.track.videoId)) continue;
    seenIds.add(slot.track.videoId);
    tracks.push(slot.track);
    if (slot.origin === 'local') localCount += 1;
    else youtubeCount += 1;
  }

  return { tracks, localCount, youtubeCount, unresolvedCount };
}
