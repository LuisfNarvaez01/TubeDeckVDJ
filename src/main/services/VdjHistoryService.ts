import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  ExternalHistoryInsight,
  VdjDaySummary,
  VdjHistoryConfig,
  VdjHistoryEntry,
  VdjSyncSummary
} from '../../shared/externalHistory';
import type { DatabaseService } from './DatabaseService';
import {
  extractDayFromFilename,
  MAX_VDJ_FILE_BYTES,
  parseVdjM3u
} from './vdjHistoryParser';

const SETTING_FOLDER = 'vdj.historyFolder';
const SETTING_LEARN_ENABLED = 'vdj.learnEnabled';
const DEFAULT_MAX_DEPTH = 3;
const EIGHT_WEEKS_MS = 56 * 24 * 60 * 60 * 1000;
const PAIR_GAP_MAX_MS = 12 * 60 * 1000;
const DEFAULT_RECENT_WINDOW_MS = 2 * 3600 * 1000;

export interface VdjHistoryOptions {
  candidateDirs?: string[];
  getDocumentsDir?: () => string | null;
  userProfileDir?: string | null;
  maxDepth?: number;
}

interface ScannedFile {
  filePath: string;
  mtimeMs: number;
  sizeBytes: number;
}

function sameWeekdayHourSlot(playedAt: number, nowMs: number): boolean {
  const a = new Date(playedAt);
  const b = new Date(nowMs);
  if (a.getDay() !== b.getDay()) return false;
  const diff = Math.abs(a.getHours() * 60 + a.getMinutes() - (b.getHours() * 60 + b.getMinutes()));
  return diff <= 60;
}

function isUnderRoot(filePath: string, rootDir: string): boolean {
  const rel = path.relative(path.resolve(rootDir), path.resolve(filePath));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Read-only indexer for VirtualDJ daily `.m3u` / `.m3u8` history files.
 * Never writes, renames, or deletes anything inside VirtualDJ folders.
 */
export class VdjHistoryService {
  private readonly db: DatabaseService;
  private readonly options: VdjHistoryOptions;
  private syncPromise: Promise<VdjSyncSummary> | null = null;
  private syncTimer: ReturnType<typeof setInterval> | null = null;

  constructor(db: DatabaseService, options: VdjHistoryOptions = {}) {
    this.db = db;
    this.options = options;
  }

  private getCandidateDirs(): string[] {
    if (this.options.candidateDirs) {
      return Array.from(new Set(this.options.candidateDirs.filter(Boolean)));
    }
    const candidates: string[] = [];
    try {
      const docs = this.options.getDocumentsDir?.();
      if (docs) candidates.push(path.join(docs, 'VirtualDJ', 'History'));
    } catch {
      // ignore path resolution error
    }
    const profile =
      this.options.userProfileDir ?? process.env.USERPROFILE ?? os.homedir();
    if (profile) {
      candidates.push(path.join(profile, 'Documents', 'VirtualDJ', 'History'));
      candidates.push(path.join(profile, 'OneDrive', 'Documents', 'VirtualDJ', 'History'));
      candidates.push(path.join(profile, 'OneDrive', 'Documentos', 'VirtualDJ', 'History'));
    }
    return Array.from(new Set(candidates.map((p) => path.normalize(p))));
  }

  detectFolder(): string | null {
    for (const dir of this.getCandidateDirs()) {
      try {
        if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
          return dir;
        }
      } catch {
        // unreadable candidate: continue
      }
    }
    return null;
  }

  private getConfiguredFolder(): string | null {
    const raw = this.db.getSetting<string | null>(SETTING_FOLDER, null);
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  resolveActiveFolder(): string | null {
    return this.getConfiguredFolder() ?? this.detectFolder();
  }

  isLearnEnabled(): boolean {
    return this.db.getSetting<boolean>(SETTING_LEARN_ENABLED, true) !== false;
  }

  getConfig(): VdjHistoryConfig {
    const detectedFolder = this.detectFolder();
    const configured = this.getConfiguredFolder();
    const folder = configured ?? detectedFolder;
    let available = false;
    if (folder) {
      try {
        available = fs.existsSync(folder) && fs.statSync(folder).isDirectory();
      } catch {
        available = false;
      }
    }
    return {
      folder,
      detectedFolder,
      learnEnabled: this.isLearnEnabled(),
      available
    };
  }

  async setFolder(folder: string | null): Promise<VdjHistoryConfig> {
    const normalized = typeof folder === 'string' && folder.trim().length > 0 ? folder.trim() : null;
    this.db.setSetting(SETTING_FOLDER, normalized);
    await this.syncNow();
    return this.getConfig();
  }

  setLearnEnabled(enabled: boolean): VdjHistoryConfig {
    this.db.setSetting(SETTING_LEARN_ENABLED, Boolean(enabled));
    return this.getConfig();
  }

  startBackgroundSync(intervalMs = 10 * 60 * 1000): void {
    this.stopBackgroundSync();
    void this.syncNow().catch(() => undefined);
    this.syncTimer = setInterval(() => {
      if (this.isLearnEnabled()) {
        void this.syncNow().catch(() => undefined);
      }
    }, intervalMs);
  }

  stopBackgroundSync(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }
  }

  private collectHistoryFiles(rootDir: string): ScannedFile[] {
    const maxDepth = this.options.maxDepth ?? DEFAULT_MAX_DEPTH;
    const found: ScannedFile[] = [];

    const walk = (dir: string, depth: number): void => {
      if (depth > maxDepth) return;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth < maxDepth) {
            walk(fullPath, depth + 1);
          }
          continue;
        }
        if (!entry.isFile() || !/\.(m3u8?)$/i.test(entry.name)) {
          continue;
        }
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size > MAX_VDJ_FILE_BYTES) continue;
          found.push({
            filePath: fullPath,
            mtimeMs: Math.floor(stat.mtimeMs),
            sizeBytes: stat.size
          });
        } catch {
          // skip unreadable file
        }
      }
    };

    walk(rootDir, 0);
    return found;
  }

  syncNow(): Promise<VdjSyncSummary> {
    if (this.syncPromise) return this.syncPromise;
    this.syncPromise = this.runSync().finally(() => {
      this.syncPromise = null;
    });
    return this.syncPromise;
  }

  private async runSync(): Promise<VdjSyncSummary> {
    const folder = this.resolveActiveFolder();
    if (!folder) {
      return { folder: null, filesScanned: 0, filesUpdated: 0, entriesImported: 0 };
    }
    let dirExists = false;
    try {
      dirExists = fs.existsSync(folder) && fs.statSync(folder).isDirectory();
    } catch {
      dirExists = false;
    }
    if (!dirExists) {
      return { folder, filesScanned: 0, filesUpdated: 0, entriesImported: 0 };
    }

    const scanned = this.collectHistoryFiles(folder);
    const existingRows = this.db.queryAll<{
      file_path: string;
      mtime_ms: number;
      size_bytes: number;
    }>('SELECT file_path, mtime_ms, size_bytes FROM vdj_history_files');
    const existingMap = new Map<string, { mtimeMs: number; sizeBytes: number }>();
    for (const r of existingRows) {
      existingMap.set(String(r.file_path), {
        mtimeMs: Number(r.mtime_ms),
        sizeBytes: Number(r.size_bytes)
      });
    }

    const scannedPaths = new Set(scanned.map((s) => s.filePath));
    let filesUpdated = 0;
    let entriesImported = 0;

    for (const file of scanned) {
      const prev = existingMap.get(file.filePath);
      if (prev && prev.mtimeMs === file.mtimeMs && prev.sizeBytes === file.sizeBytes) {
        continue;
      }

      let raw: string;
      try {
        raw = fs.readFileSync(file.filePath, 'utf8');
      } catch {
        continue;
      }

      const parsed = parseVdjM3u(raw, file.filePath, { fallbackMtimeMs: file.mtimeMs });
      const fileDay = parsed[0]?.day ?? extractDayFromFilename(file.filePath);

      this.db.transaction(() => {
        this.db.run('DELETE FROM vdj_history_entries WHERE source_path = ?', [file.filePath], false);
        for (const entry of parsed) {
          this.db.run(
            `INSERT INTO vdj_history_entries (
               id, day, played_at, title, artist, song_key, duration_sec, bpm, source_path
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `vdj-${crypto.randomUUID()}`,
              entry.day,
              entry.playedAt,
              entry.title,
              entry.artist,
              entry.songKey,
              entry.durationSec,
              entry.bpm,
              file.filePath
            ],
            false
          );
        }
        this.db.run(
          `INSERT INTO vdj_history_files (file_path, day, mtime_ms, size_bytes)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(file_path) DO UPDATE SET
             day = excluded.day,
             mtime_ms = excluded.mtime_ms,
             size_bytes = excluded.size_bytes`,
          [file.filePath, fileDay, file.mtimeMs, file.sizeBytes],
          false
        );
      });

      filesUpdated += 1;
      entriesImported += parsed.length;
    }

    // Remove entries for files inside this folder that were deleted from disk.
    const stalePaths = existingRows
      .map((r) => String(r.file_path))
      .filter((p) => isUnderRoot(p, folder) && !scannedPaths.has(p));
    if (stalePaths.length > 0) {
      this.db.transaction(() => {
        for (const stale of stalePaths) {
          this.db.run('DELETE FROM vdj_history_entries WHERE source_path = ?', [stale], false);
          this.db.run('DELETE FROM vdj_history_files WHERE file_path = ?', [stale], false);
        }
      });
    }

    return {
      folder,
      filesScanned: scanned.length,
      filesUpdated,
      entriesImported
    };
  }

  listDays(): VdjDaySummary[] {
    const rows = this.db.queryAll<Record<string, unknown>>(
      `SELECT day,
              COUNT(*) AS track_count,
              MIN(played_at) AS first_played_at,
              MAX(played_at) AS last_played_at
       FROM vdj_history_entries
       GROUP BY day
       ORDER BY day DESC`
    );
    return rows.map((r) => ({
      day: String(r.day),
      trackCount: Number(r.track_count ?? 0),
      firstPlayedAt: Number(r.first_played_at ?? 0),
      lastPlayedAt: Number(r.last_played_at ?? 0)
    }));
  }

  getDayEntries(day: string): VdjHistoryEntry[] {
    const rows = this.db.queryAll<Record<string, unknown>>(
      `SELECT id, day, played_at, title, artist, song_key, duration_sec, bpm, source_path
       FROM vdj_history_entries
       WHERE day = ?
       ORDER BY played_at ASC`,
      [day]
    );
    return rows.map((r) => ({
      id: String(r.id),
      day: String(r.day),
      playedAt: Number(r.played_at),
      title: String(r.title),
      artist: String(r.artist),
      songKey: String(r.song_key),
      durationSec: Number(r.duration_sec ?? 0),
      bpm: r.bpm !== null && r.bpm !== undefined ? Number(r.bpm) : null,
      sourcePath: String(r.source_path)
    }));
  }

  getRecentSongKeys(windowMs = DEFAULT_RECENT_WINDOW_MS, nowMs = Date.now()): string[] {
    if (!this.isLearnEnabled()) return [];
    const cutoff = nowMs - Math.max(0, windowMs);
    const rows = this.db.queryAll<{ song_key: string }>(
      `SELECT DISTINCT song_key
       FROM vdj_history_entries
       WHERE played_at >= ? AND played_at <= ? AND song_key != ''
       ORDER BY played_at DESC`,
      [cutoff, nowMs + 60_000]
    );
    return rows.map((r) => String(r.song_key));
  }

  getInsightsForAutomix(nowMs = Date.now()): ExternalHistoryInsight {
    if (!this.isLearnEnabled()) {
      return {
        recentSongKeys: [],
        slotTopKeys: [],
        topArtists: [],
        nextTrackMap: {}
      };
    }

    const recentSongKeys = this.getRecentSongKeys(DEFAULT_RECENT_WINDOW_MS, nowMs);
    const rows = this.db.queryAll<{
      day: string;
      played_at: number;
      artist: string;
      song_key: string;
    }>(
      `SELECT day, played_at, artist, song_key
       FROM vdj_history_entries
       WHERE played_at >= ? AND played_at <= ?
       ORDER BY played_at ASC
       LIMIT 20000`,
      [nowMs - EIGHT_WEEKS_MS, nowMs + 60_000]
    );

    const slotCounts = new Map<string, number>();
    const artistCounts = new Map<string, { label: string; count: number }>();
    const pairCounts = new Map<string, Map<string, number>>();

    let prev: { day: string; playedAt: number; songKey: string } | null = null;

    for (const row of rows) {
      const playedAt = Number(row.played_at);
      const songKey = String(row.song_key ?? '').trim();
      const artist = String(row.artist ?? '').trim();
      const day = String(row.day ?? '');

      if (songKey && sameWeekdayHourSlot(playedAt, nowMs)) {
        slotCounts.set(songKey, (slotCounts.get(songKey) ?? 0) + 1);
      }

      if (artist) {
        const normArtist = artist.toLowerCase();
        const existing = artistCounts.get(normArtist);
        if (existing) {
          existing.count += 1;
        } else {
          artistCounts.set(normArtist, { label: artist, count: 1 });
        }
      }

      if (
        prev &&
        songKey &&
        prev.songKey &&
        prev.songKey !== songKey &&
        prev.day === day &&
        playedAt >= prev.playedAt &&
        playedAt - prev.playedAt <= PAIR_GAP_MAX_MS
      ) {
        let targets = pairCounts.get(prev.songKey);
        if (!targets) {
          targets = new Map<string, number>();
          pairCounts.set(prev.songKey, targets);
        }
        targets.set(songKey, (targets.get(songKey) ?? 0) + 1);
      }

      if (songKey) {
        prev = { day, playedAt, songKey };
      }
    }

    const slotTopKeys = [...slotCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25)
      .map(([key]) => key);

    const topArtists = [...artistCounts.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 20)
      .map(({ label, count }) => ({ artist: label, count }));

    const nextTrackMap: Record<string, string[]> = {};
    for (const [fromKey, targets] of pairCounts.entries()) {
      const ordered = [...targets.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([toKey]) => toKey);
      if (ordered.length > 0) {
        nextTrackMap[fromKey] = ordered;
      }
      if (Object.keys(nextTrackMap).length >= 500) break;
    }

    return {
      recentSongKeys,
      slotTopKeys,
      topArtists,
      nextTrackMap
    };
  }
}
