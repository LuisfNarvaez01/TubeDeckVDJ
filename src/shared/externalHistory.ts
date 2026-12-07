export interface ExternalHistoryInsight {
  recentSongKeys: string[];
  slotTopKeys: string[];
  topArtists: Array<{ artist: string; count: number }>;
  nextTrackMap: Record<string, string[]>;
}

export interface VdjHistoryConfig {
  folder: string | null;
  detectedFolder: string | null;
  learnEnabled: boolean;
  available: boolean;
}

export interface VdjDaySummary {
  day: string;
  trackCount: number;
  firstPlayedAt: number;
  lastPlayedAt: number;
}

export interface VdjHistoryEntry {
  id: string;
  day: string;
  playedAt: number;
  title: string;
  artist: string;
  songKey: string;
  durationSec: number;
  bpm: number | null;
  sourcePath: string;
}

export interface VdjSyncSummary {
  folder: string | null;
  filesScanned: number;
  filesUpdated: number;
  entriesImported: number;
}
