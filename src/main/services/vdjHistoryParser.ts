import { looseSongKey } from '../../shared/songIdentity';

export const MAX_VDJ_FILE_BYTES = 5 * 1024 * 1024;

export interface ParsedVdjEntry {
  day: string;
  playedAt: number;
  title: string;
  artist: string;
  songKey: string;
  durationSec: number;
  bpm: number | null;
  sourcePath: string;
  trackRef: string;
}

export interface ParseVdjOptions {
  fallbackMtimeMs?: number;
}

const XML_NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'"
};

/** Decodes standard XML named and numeric entities in a single pass (zero XML DOM / XXE). */
export function decodeXmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (full, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : full;
    }
    return XML_NAMED_ENTITIES[entity] ?? full;
  });
}

function getFileBasename(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] ?? filePath;
}

export function formatLocalDay(ms: number): string {
  const d = new Date(ms);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isValidDayParts(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(year, month - 1, day);
  return dt.getFullYear() === year && dt.getMonth() === month - 1 && dt.getDate() === day;
}

/** Extracts `YYYY-MM-DD` from a VirtualDJ history filename (e.g. `2026-12-07.m3u`). */
export function extractDayFromFilename(filePath: string): string | null {
  const base = getFileBasename(filePath);
  const match = base.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (!isValidDayParts(year, month, day)) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function splitArtistTitle(raw: string): { artist: string; title: string } {
  const trimmed = raw.trim();
  const sepMatch = trimmed.match(/\s[-–—]\s/);
  if (!sepMatch || sepMatch.index === undefined) {
    return { artist: '', title: trimmed };
  }
  const artist = trimmed.slice(0, sepMatch.index).trim();
  const title = trimmed.slice(sepMatch.index + sepMatch[0].length).trim();
  if (!title) return { artist: '', title: artist };
  return { artist, title };
}

/** Derives a clean artist/title pair from a media path or URL when tags are missing. */
export function cleanBasenameToArtistTitle(rawRef: string): { artist: string; title: string } {
  let name = getFileBasename(rawRef.trim());
  if (/^https?:\/\//i.test(rawRef.trim())) {
    name = name.replace(/[?#].*$/, '');
  } else {
    name = name.replace(/\.[a-zA-Z0-9]{1,8}$/, '');
  }
  name = name
    .replace(/^\d{1,3}\s*[-._)]\s+/, '')
    .replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return splitArtistTitle(name);
}

function extractExtVdjTags(payload: string): Record<string, string> {
  const tags: Record<string, string> = {};
  const tagRe = /<([a-zA-Z0-9_]+)>([\s\S]*?)<\/\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(payload)) !== null) {
    const key = m[1].toLowerCase();
    const val = decodeXmlEntities(m[2]).trim();
    if (val.length > 0) {
      tags[key] = val;
    }
  }
  return tags;
}

function parseExtInf(line: string): { durationSec: number; artist: string; title: string } | null {
  const match = line.match(/^#EXTINF:(-?\d+(?:\.\d+)?)\s*,(.*)$/i);
  if (!match) return null;
  const rawDur = Number.parseFloat(match[1]);
  const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
  const display = match[2].trim();
  const { artist, title } = splitArtistTitle(display);
  return { durationSec, artist, title };
}

function parseClockToMs(day: string, clock: string): number | null {
  const m = clock.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const hh = Number.parseInt(m[1], 10);
  const mm = Number.parseInt(m[2], 10);
  const ss = m[3] ? Number.parseInt(m[3], 10) : 0;
  if (hh > 23 || mm > 59 || ss > 59) return null;
  const [y, mo, d] = day.split('-').map((v) => Number.parseInt(v, 10));
  return new Date(y, mo - 1, d, hh, mm, ss).getTime();
}

function resolvePlayedAt(
  tags: Record<string, string>,
  day: string | null,
  index: number,
  fallbackMtimeMs?: number
): { playedAt: number; resolvedDay: string | null } {
  const rawLast = tags.lastplaytime?.trim();
  if (rawLast) {
    if (/^\d+$/.test(rawLast)) {
      const n = Number.parseInt(rawLast, 10);
      if (Number.isFinite(n) && n > 0) {
        const ms = n < 1e11 ? n * 1000 : n;
        return { playedAt: ms, resolvedDay: day ?? formatLocalDay(ms) };
      }
    }
    const fullDateMatch = rawLast.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2}(?::\d{2})?)$/);
    if (fullDateMatch) {
      const ms = parseClockToMs(fullDateMatch[1], fullDateMatch[2]);
      if (ms !== null) {
        return { playedAt: ms, resolvedDay: day ?? fullDateMatch[1] };
      }
    }
    if (day) {
      const clockMs = parseClockToMs(day, rawLast);
      if (clockMs !== null) {
        return { playedAt: clockMs, resolvedDay: day };
      }
    }
  }

  const rawTime = tags.time?.trim();
  if (rawTime && day) {
    const clockMs = parseClockToMs(day, rawTime);
    if (clockMs !== null) {
      return { playedAt: clockMs, resolvedDay: day };
    }
  }

  if (day) {
    const [y, mo, d] = day.split('-').map((v) => Number.parseInt(v, 10));
    const baseMs = new Date(y, mo - 1, d, 12, 0, 0).getTime();
    return { playedAt: baseMs + index * 1000, resolvedDay: day };
  }

  if (typeof fallbackMtimeMs === 'number' && Number.isFinite(fallbackMtimeMs) && fallbackMtimeMs > 0) {
    return {
      playedAt: fallbackMtimeMs + index * 1000,
      resolvedDay: formatLocalDay(fallbackMtimeMs)
    };
  }

  return { playedAt: index * 1000, resolvedDay: null };
}

function buildSongKey(artist: string, title: string): string {
  const canonical = artist && title ? `${artist} - ${title}` : title || artist;
  const loose = looseSongKey(canonical);
  if (loose) return loose;
  return canonical
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Parses a VirtualDJ daily `.m3u` / `.m3u8` file content without disk or DOM access.
 * Files exceeding 5 MB are omitted to keep RAM and startup safe.
 */
export function parseVdjM3u(
  rawContent: string,
  filePath: string,
  options: ParseVdjOptions = {}
): ParsedVdjEntry[] {
  if (!rawContent || Buffer.byteLength(rawContent, 'utf8') > MAX_VDJ_FILE_BYTES) {
    return [];
  }

  const content = rawContent.replace(/^\uFEFF/, '');
  const fileDay = extractDayFromFilename(filePath);
  const lines = content.split(/\r?\n/);

  const entries: ParsedVdjEntry[] = [];
  let pendingVdj: Record<string, string> = {};
  let pendingExtInf: { durationSec: number; artist: string; title: string } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      if (/^#EXTVDJ:/i.test(line)) {
        pendingVdj = {
          ...pendingVdj,
          ...extractExtVdjTags(line.slice(7))
        };
      } else if (/^#EXTINF:/i.test(line)) {
        pendingExtInf = parseExtInf(line);
      }
      continue;
    }

    const fromPath = cleanBasenameToArtistTitle(line);
    const artist = (pendingVdj.artist ?? pendingExtInf?.artist ?? fromPath.artist).trim();
    const title = (pendingVdj.title ?? pendingExtInf?.title ?? fromPath.title).trim();

    if (title || artist) {
      const { playedAt, resolvedDay } = resolvePlayedAt(
        pendingVdj,
        fileDay,
        entries.length,
        options.fallbackMtimeMs
      );
      if (resolvedDay) {
        const rawBpm = pendingVdj.bpm ? Number.parseFloat(pendingVdj.bpm) : Number.NaN;
        const bpm = Number.isFinite(rawBpm) && rawBpm > 0 && rawBpm < 400 ? Number(rawBpm.toFixed(1)) : null;

        const rawLen = pendingVdj.songlength ? Number.parseFloat(pendingVdj.songlength) : Number.NaN;
        const durationSec =
          Number.isFinite(rawLen) && rawLen >= 0
            ? rawLen
            : pendingExtInf?.durationSec ?? 0;

        entries.push({
          day: resolvedDay,
          playedAt,
          title: title || artist,
          artist,
          songKey: buildSongKey(artist, title),
          durationSec,
          bpm,
          sourcePath: filePath,
          trackRef: line
        });
      }
    }

    pendingVdj = {};
    pendingExtInf = null;
  }

  return entries;
}
