import type { KaraokeSnapshot, SongRequestOrigin } from '../../../shared/types';
import type { SettingsStore } from '../SongRequestsService';
import { KaraokeService } from './KaraokeService';
import { LyricsService, type LyricsDb, type LyricsFetch } from './LyricsService';

export interface KaraokeModuleDeps {
  settings: SettingsStore;
  db: LyricsDb;
  fetcher: LyricsFetch;
  resolveVideoId: (origin: SongRequestOrigin, externalId: string) => string | null | undefined;
  rejectRequest: (origin: SongRequestOrigin, externalId: string, reason: string) => void;
  onSnapshot: (s: KaraokeSnapshot) => void;
  onReaction: (ev: { id: string; at: number }) => void;
}

export interface KaraokeModule {
  service: KaraokeService;
  lyrics: LyricsService;
}

export function createKaraokeModule(deps: KaraokeModuleDeps): KaraokeModule {
  let scheduled = false;
  const service: KaraokeService = new KaraokeService({
    settings: deps.settings,
    resolveVideoId: deps.resolveVideoId,
    rejectRequest: deps.rejectRequest,
    onReaction: (ev) => deps.onReaction(ev),
    onChange: () => {
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        deps.onSnapshot(service.snapshot());
      }, 0);
    }
  });
  return { service, lyrics: new LyricsService(deps.db, deps.fetcher) };
}
