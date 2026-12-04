import type { YouTubeTrack } from '../../shared/types';

export const PLAYLIST_MAX_TRACKS = 200;
/** YouTube "Mix" lists (RD…) never end: only the first songs make sense. */
export const MIX_MAX_TRACKS = 50;

/** The `list=` id inside pasted text (a playlist URL or a `watch?v=..&list=..` one), or null. */
export function playlistIdFromText(text: string): string | null {
  const m = /[?&]list=([A-Za-z0-9_-]{10,})/.exec(text.trim());
  return m ? m[1] : null;
}

export function playlistLimit(listId: string): number {
  return listId.startsWith('RD') ? MIX_MAX_TRACKS : PLAYLIST_MAX_TRACKS;
}

/** Playlist songs without repeats, cut to the limit for that kind of list. */
export function capPlaylist(tracks: YouTubeTrack[], listId: string): YouTubeTrack[] {
  const seen = new Set<string>();
  const out: YouTubeTrack[] = [];
  for (const t of tracks) {
    if (seen.has(t.videoId)) continue;
    seen.add(t.videoId);
    out.push(t);
    if (out.length >= playlistLimit(listId)) break;
  }
  return out;
}

/** Drops songs that are already waiting in the queue. */
export function withoutQueued(tracks: YouTubeTrack[], queuedVideoIds: Iterable<string>): YouTubeTrack[] {
  const queued = new Set(queuedVideoIds);
  return tracks.filter((t) => !queued.has(t.videoId));
}
