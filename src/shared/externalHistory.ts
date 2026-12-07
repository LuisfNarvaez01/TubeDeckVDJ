export interface ExternalHistoryInsight {
  recentSongKeys: string[];
  slotTopKeys: string[];
  topArtists: Array<{ artist: string; count: number }>;
  nextTrackMap: Record<string, string[]>;
}
