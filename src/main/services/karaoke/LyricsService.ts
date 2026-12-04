/**
 * Synchronised lyrics from LRCLIB (no key), cached in SQLite together with the per-song
 * offset the DJ sets. Misses are cached for a week so a song without lyrics is not asked
 * for again on every play.
 */
import type { KaraokeLyricsResult } from '../../../shared/types';

export const LRCLIB_BASE = 'https://lrclib.net/api';
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_OFFSET_MS = 5000;

export interface LyricsDb {
  queryOne<T extends Record<string, unknown>>(sql: string, params?: unknown[]): T | null;
  run(sql: string, params?: unknown[], autoSave?: boolean): void;
}
export type LyricsFetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

export interface LyricsQuery {
  videoId: string;
  title: string;
  artist: string;
  album?: string;
  durationSec: number;
}

/** "Artista - Canción (Official Video)" → { artist, track } with the usual YouTube noise removed. */
export function guessArtistTrack(title: string, channel: string): { artist: string; track: string } {
  const clean = title
    .replace(/[([{][^)\]}]*(official|video|audio|lyrics?|letra|karaoke|hd|4k|remaster|live|visualizer|clip)[^)\]}]*[)\]}]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = clean.split(/\s[-–—]\s/);
  const fromChannel = channel.replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  if (parts.length >= 2) return { artist: parts[0].trim(), track: parts.slice(1).join(' - ').trim() };
  return { artist: fromChannel, track: clean };
}

export class LyricsService {
  private ready = false;
  private readonly inflight = new Map<string, Promise<KaraokeLyricsResult>>();

  constructor(
    private readonly db: LyricsDb,
    private readonly fetcher: LyricsFetch,
    private readonly now: () => number = Date.now
  ) {}

  private ensure(): void {
    if (this.ready) return;
    this.db.run(
      `CREATE TABLE IF NOT EXISTS karaoke_lyrics (
         video_id TEXT PRIMARY KEY,
         synced TEXT,
         found INTEGER NOT NULL DEFAULT 0,
         offset_ms INTEGER NOT NULL DEFAULT 0,
         fetched_at INTEGER NOT NULL DEFAULT 0
       )`
    );
    this.ready = true;
  }

  async get(q: LyricsQuery): Promise<KaraokeLyricsResult> {
    this.ensure();
    const row = this.db.queryOne<{ synced: string | null; found: number; offset_ms: number; fetched_at: number }>(
      'SELECT synced, found, offset_ms, fetched_at FROM karaoke_lyrics WHERE video_id = ?',
      [q.videoId]
    );
    if (row && (row.found === 1 || this.now() - row.fetched_at < MISS_TTL_MS)) {
      return { found: row.found === 1, synced: row.synced, offsetMs: row.offset_ms };
    }
    const pending = this.inflight.get(q.videoId) ?? this.fetchAndStore(q, row?.offset_ms ?? 0);
    this.inflight.set(q.videoId, pending);
    try {
      return await pending;
    } finally {
      this.inflight.delete(q.videoId);
    }
  }

  setOffset(videoId: string, offsetMs: number): number {
    this.ensure();
    const v = Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(offsetMs / 100) * 100));
    this.db.run(
      `INSERT INTO karaoke_lyrics (video_id, synced, found, offset_ms, fetched_at) VALUES (?, NULL, 0, ?, 0)
       ON CONFLICT(video_id) DO UPDATE SET offset_ms = excluded.offset_ms`,
      [videoId, v]
    );
    return v;
  }

  private async fetchAndStore(q: LyricsQuery, offsetMs: number): Promise<KaraokeLyricsResult> {
    let synced: string | null = null;
    try {
      synced = await this.lookup(q);
    } catch {
      // offline or LRCLIB down: show nothing, ask again next time (no negative cache)
      return { found: false, synced: null, offsetMs };
    }
    this.db.run(
      `INSERT INTO karaoke_lyrics (video_id, synced, found, offset_ms, fetched_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(video_id) DO UPDATE SET synced = excluded.synced, found = excluded.found, fetched_at = excluded.fetched_at`,
      [q.videoId, synced, synced ? 1 : 0, offsetMs, this.now()]
    );
    return { found: Boolean(synced), synced, offsetMs };
  }

  private async getJson(url: string): Promise<{ status: number; body: unknown }> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 8000);
    try {
      const res = await this.fetcher(url, { headers: { 'User-Agent': 'Proyecta (Lantify)' }, signal: ctl.signal });
      return { status: res.status, body: res.status === 200 ? await res.json() : null };
    } finally {
      clearTimeout(timer);
    }
  }

  private async lookup(q: LyricsQuery): Promise<string | null> {
    const { artist, track } = guessArtistTrack(q.title, q.artist);
    const qs = new URLSearchParams({ artist_name: artist, track_name: track });
    if (q.album) qs.set('album_name', q.album);
    if (q.durationSec > 0) qs.set('duration', String(Math.round(q.durationSec)));
    const exact = await this.getJson(`${LRCLIB_BASE}/get?${qs.toString()}`);
    const direct = (exact.body as { syncedLyrics?: unknown } | null)?.syncedLyrics;
    if (typeof direct === 'string' && direct.trim()) return direct;
    if (exact.status >= 500) throw new Error('LRCLIB');
    // not found with that exact data: nearest search hit by duration
    const found = await this.getJson(`${LRCLIB_BASE}/search?${new URLSearchParams({ track_name: track, artist_name: artist }).toString()}`);
    if (!Array.isArray(found.body)) return null;
    const hits = (found.body as Array<{ syncedLyrics?: unknown; duration?: unknown }>).filter(
      (h) => typeof h.syncedLyrics === 'string' && h.syncedLyrics.trim() && (q.durationSec <= 0 || Math.abs(Number(h.duration) - q.durationSec) <= 4)
    );
    return hits.length > 0 ? (hits[0].syncedLyrics as string) : null;
  }
}
