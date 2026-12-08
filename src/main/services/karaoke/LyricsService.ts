/**
 * Synchronised lyrics from LRCLIB (no key), cached in SQLite together with the per-song
 * offset the DJ sets. Misses are cached for a week so a song without lyrics is not asked
 * for again on every play.
 */
import { KARAOKE_MAX_OFFSET_MS, type KaraokeLyricsResult } from '../../../shared/types';

export const LRCLIB_BASE = 'https://lrclib.net/api';
const MISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const DURATION_TOLERANCE_SEC = 25;
export const MAX_OFFSET_MS = KARAOKE_MAX_OFFSET_MS;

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
  forceRefresh?: boolean;
}

const VERSION_SIGNAL_RE = /\b(en\s+vivo|live|ac[uú]stic[oa]?|remix|unplugged)\b/i;
const BRACKET_NOISE_RE = /[([{]([^)\]}]*(?:official|oficial|video|audio|lyrics?|letra|karaoke|hd|4k|8k|1080p|remaster(?:ed)?|visualizer|clip|m\/v|mv|ft\.?|feat\.?|featuring|canta\s+conmigo|con\s+letra)[^)\]}]*)[)\]}]/gi;
const INLINE_FEAT_RE = /\s+(?:ft\.?|feat\.?|featuring)\s+[^([\]]+/gi;

function stripNoise(s: string): string {
  return s
    .replace(BRACKET_NOISE_RE, (full, inner: string) => (VERSION_SIGNAL_RE.test(inner) ? full : ''))
    .replace(INLINE_FEAT_RE, '')
    .replace(/\s*\|\s*(?:official|oficial|video|audio|lyrics?|letra|hd|4k).*$/gi, '')
    .replace(/\s+(?:official\s*(?:music\s*)?(?:video|audio)|video\s*oficial|audio\s*oficial)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** "Artista - Canción (Official Video)" → { artist, track } with upload noise removed, keeping version tags. */
export function guessArtistTrack(title: string, channel: string): { artist: string; track: string } {
  const parts = title.split(/\s[-–—]\s/);
  const clean = stripNoise(title);
  const fromChannel = channel
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .replace(/\s+(?:Official|Oficial)$/i, '')
    .trim();
  if (parts.length >= 2) {
    return {
      artist: stripNoise(parts[0]),
      track: stripNoise(parts.slice(1).join(' - '))
    };
  }
  return { artist: fromChannel, track: clean };
}

function normText(s: unknown): string {
  if (typeof s !== 'string') return '';
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function nonEmptyStr(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v : null;
}

function calcDurationDiffSec(querySec: number, hitDuration: unknown): number | null {
  const hit = Number(hitDuration);
  if (querySec > 0 && Number.isFinite(hit) && hit > 0) {
    return Math.round(Math.abs(hit - querySec) * 10) / 10;
  }
  return null;
}

interface LrcLibHit {
  syncedLyrics?: unknown;
  plainLyrics?: unknown;
  trackName?: unknown;
  artistName?: unknown;
  duration?: unknown;
}

function versionTags(s: string): { live: boolean; acoustic: boolean; remix: boolean } {
  const n = normText(s);
  return {
    live: /\b(en vivo|live|unplugged)\b/.test(n),
    acoustic: /\b(acoustic|acustico|acustica)\b/.test(n),
    remix: /\bremix\b/.test(n)
  };
}

function scoreHit(hit: LrcLibHit, artist: string, track: string, durationSec: number): number {
  const nArtist = normText(artist);
  const nTrack = normText(track);
  const hArtist = normText(hit.artistName);
  const hTrack = normText(hit.trackName);

  let score = 0;
  if (hArtist && nArtist) {
    if (hArtist === nArtist) score += 100;
    else if (hArtist.includes(nArtist) || nArtist.includes(hArtist)) score += 40;
  }
  if (hTrack && nTrack) {
    if (hTrack === nTrack) score += 100;
    else if (hTrack.includes(nTrack) || nTrack.includes(hTrack)) score += 40;
  }

  if (hTrack) {
    const qTags = versionTags(track);
    const hTags = versionTags(hTrack);
    for (const k of ['live', 'acoustic', 'remix'] as const) {
      if (qTags[k] && hTags[k]) score += 30;
      else if (qTags[k] !== hTags[k]) score -= 15;
    }
  }

  const dur = Number(hit.duration);
  const durDiff = durationSec > 0 && Number.isFinite(dur) && dur > 0 ? Math.abs(dur - durationSec) : DURATION_TOLERANCE_SEC;
  return score - durDiff;
}

export class LyricsService {
  private ready = false;
  private readonly requestGeneration = new Map<string, number>();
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
         fetched_at INTEGER NOT NULL DEFAULT 0,
         plain_text TEXT,
         duration_diff_sec REAL
       )`
    );
    for (const col of ['plain_text TEXT', 'duration_diff_sec REAL']) {
      const name = col.split(' ')[0];
      try {
        this.db.queryOne(`SELECT ${name} FROM karaoke_lyrics LIMIT 1`);
      } catch {
        try {
          this.db.run(`ALTER TABLE karaoke_lyrics ADD COLUMN ${col}`);
        } catch {
          // column already exists
        }
      }
    }
    this.ready = true;
  }

  async get(q: LyricsQuery): Promise<KaraokeLyricsResult> {
    this.ensure();
    const row = this.db.queryOne<{
      synced: string | null;
      found: number;
      offset_ms: number;
      fetched_at: number;
      plain_text?: string | null;
      duration_diff_sec?: number | null;
    }>('SELECT synced, found, offset_ms, fetched_at, plain_text, duration_diff_sec FROM karaoke_lyrics WHERE video_id = ?', [q.videoId]);

    if (!q.forceRefresh && row) {
      const plain = row.plain_text ?? null;
      const durationDiffSec = row.duration_diff_sec ?? null;
      if (row.found === 1 && row.synced) {
        return { found: true, synced: row.synced, offsetMs: row.offset_ms, status: 'synced', plainText: plain, durationDiffSec };
      }
      if (this.now() - row.fetched_at < MISS_TTL_MS) {
        if (plain) {
          return { found: false, synced: null, offsetMs: row.offset_ms, status: 'plain-only', plainText: plain, durationDiffSec };
        }
        return { found: false, synced: null, offsetMs: row.offset_ms, status: 'not-found', plainText: null, durationDiffSec: null };
      }
    }

    const key = q.forceRefresh ? `force:${q.videoId}` : q.videoId;
    let pending = this.inflight.get(key);
    if (!pending) {
      const generation = (this.requestGeneration.get(q.videoId) ?? 0) + 1;
      this.requestGeneration.set(q.videoId, generation);
      pending = this.fetchAndStore(q, row?.offset_ms ?? 0, generation);
      this.inflight.set(key, pending);
    }
    try {
      return await pending;
    } finally {
      if (this.inflight.get(key) === pending) this.inflight.delete(key);
    }
  }

  setOffset(videoId: string, offsetMs: number): number {
    this.ensure();
    const v = Math.max(-KARAOKE_MAX_OFFSET_MS, Math.min(KARAOKE_MAX_OFFSET_MS, Math.round(offsetMs / 100) * 100));
    this.db.run(
      `INSERT INTO karaoke_lyrics (video_id, synced, found, offset_ms, fetched_at) VALUES (?, NULL, 0, ?, 0)
       ON CONFLICT(video_id) DO UPDATE SET offset_ms = excluded.offset_ms`,
      [videoId, v]
    );
    return v;
  }

  private async fetchAndStore(q: LyricsQuery, offsetMs: number, generation: number): Promise<KaraokeLyricsResult> {
    let synced: string | null = null;
    let plainText: string | null = null;
    let durationDiffSec: number | null = null;
    try {
      const res = await this.lookup(q);
      synced = res.synced;
      plainText = res.plainText;
      durationDiffSec = res.durationDiffSec;
    } catch {
      // offline or LRCLIB down: show nothing, ask again next time (no negative cache)
      return { found: false, synced: null, offsetMs, status: 'not-found', plainText: null, durationDiffSec: null };
    }
    // A nudge made during the lookup must win over the offset captured before the request.
    offsetMs = this.db.queryOne<{ offset_ms: number }>('SELECT offset_ms FROM karaoke_lyrics WHERE video_id = ?', [q.videoId])?.offset_ms ?? offsetMs;
    // An older lookup may finish after a refresh; only the latest generation owns the cache.
    if (this.requestGeneration.get(q.videoId) === generation) this.db.run(
      `INSERT INTO karaoke_lyrics (video_id, synced, found, offset_ms, fetched_at, plain_text, duration_diff_sec) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(video_id) DO UPDATE SET synced = excluded.synced, found = excluded.found, fetched_at = excluded.fetched_at, plain_text = excluded.plain_text, duration_diff_sec = excluded.duration_diff_sec`,
      [q.videoId, synced, synced ? 1 : 0, offsetMs, this.now(), plainText, durationDiffSec]
    );
    if (synced) return { found: true, synced, offsetMs, status: 'synced', plainText, durationDiffSec };
    if (plainText) return { found: false, synced: null, offsetMs, status: 'plain-only', plainText, durationDiffSec };
    return { found: false, synced: null, offsetMs, status: 'not-found', plainText: null, durationDiffSec: null };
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

  private async lookup(q: LyricsQuery): Promise<{ synced: string | null; plainText: string | null; durationDiffSec: number | null }> {
    const { artist, track } = guessArtistTrack(q.title, q.artist);
    const qs = new URLSearchParams({ artist_name: artist, track_name: track });
    if (q.album) qs.set('album_name', q.album);
    if (q.durationSec > 0) qs.set('duration', String(Math.round(q.durationSec)));
    const exact = await this.getJson(`${LRCLIB_BASE}/get?${qs.toString()}`);
    if (exact.status >= 500) throw new Error('LRCLIB');
    const exactBody = exact.body as LrcLibHit | null;
    const matches = (h: LrcLibHit, direct = false): boolean => {
      if (!h || typeof h !== 'object') return false;
      if ((!direct || h.artistName !== undefined) && normText(stripNoise(String(h.artistName ?? ''))) !== normText(artist)) return false;
      if ((!direct || h.trackName !== undefined) && normText(stripNoise(String(h.trackName ?? ''))) !== normText(track)) return false;
      const dur = Number(h.duration);
      return !(q.durationSec > 0 && dur > 0 && Number.isFinite(dur) && Math.abs(dur - q.durationSec) > DURATION_TOLERANCE_SEC);
    };
    const directSynced = matches(exactBody ?? {}, true) ? nonEmptyStr(exactBody?.syncedLyrics) : null;
    const directPlain = matches(exactBody ?? {}, true) ? nonEmptyStr(exactBody?.plainLyrics) : null;
    if (directSynced) {
      return {
        synced: directSynced,
        plainText: directPlain,
        durationDiffSec: calcDurationDiffSec(q.durationSec, exactBody?.duration)
      };
    }

    // not found (or only plain lyrics on exact hit): search and rank by artist+track match & duration closeness (±25 s)
    const found = await this.getJson(`${LRCLIB_BASE}/search?${new URLSearchParams({ track_name: track, artist_name: artist }).toString()}`);
    if (found.status >= 500) throw new Error('LRCLIB');
    if (!Array.isArray(found.body)) {
      return {
        synced: null,
        plainText: directPlain,
        durationDiffSec: directPlain ? calcDurationDiffSec(q.durationSec, exactBody?.duration) : null
      };
    }

    const withinDuration = (found.body as LrcLibHit[]).filter((h) => {
      if (!matches(h)) return false;
      if (q.durationSec <= 0) return true;
      const dur = Number(h.duration);
      if (!Number.isFinite(dur) || dur <= 0) return true;
      return Math.abs(dur - q.durationSec) <= DURATION_TOLERANCE_SEC;
    });

    const syncedHits = withinDuration
      .filter((h) => nonEmptyStr(h.syncedLyrics) !== null)
      .sort((a, b) => scoreHit(b, artist, track, q.durationSec) - scoreHit(a, artist, track, q.durationSec));
    if (syncedHits.length > 0) {
      const top = syncedHits[0];
      return {
        synced: nonEmptyStr(top.syncedLyrics),
        plainText: nonEmptyStr(top.plainLyrics) ?? directPlain,
        durationDiffSec: calcDurationDiffSec(q.durationSec, top.duration)
      };
    }

    const plainHits = withinDuration
      .filter((h) => nonEmptyStr(h.plainLyrics) !== null)
      .sort((a, b) => scoreHit(b, artist, track, q.durationSec) - scoreHit(a, artist, track, q.durationSec));
    if (plainHits.length > 0) {
      return {
        synced: null,
        plainText: nonEmptyStr(plainHits[0].plainLyrics),
        durationDiffSec: calcDurationDiffSec(q.durationSec, plainHits[0].duration)
      };
    }
    return {
      synced: null,
      plainText: directPlain,
      durationDiffSec: directPlain ? calcDurationDiffSec(q.durationSec, exactBody?.duration) : null
    };
  }
}
