/**
 * Wires the song-request hub to its two transports and keeps exactly one active:
 * "cloud" talks to the Lantify Música relay (any network, with or without Lantify POS),
 * "local" serves the page on the venue WiFi, "off" closes both. Snapshots for the
 * renderer are coalesced so a burst of changes sends one IPC message.
 */
import path from 'path';
import type { CloudQueueSnapshot, CtlErrorCode, ParsedCtlCommand, ResolvedCloudPromo } from '../../shared/lantifyControl';
import type { SongRequestMode, SongRequestsSnapshot, YouTubeTrack } from '../../shared/types';
import { ChatHistoryService, type ChatHistoryDb } from './ChatHistoryService';
import { CloudFlyersService } from './CloudFlyersService';
import { CloudMusicConnector, type HostSocket, type MusicHttp } from './CloudMusicConnector';
import { GuestGateway } from './GuestGateway';
import { PromoService } from './PromoService';
import type { KaraokeService } from './karaoke/KaraokeService';
import { LocalRequestServer } from './LocalRequestServer';
import { SongRequestsService, type SettingsStore } from './SongRequestsService';
import type { TasteSnapshot } from './TasteFeedbackService';

export interface SongRequestsModuleDeps {
  settings: SettingsStore;
  db?: ChatHistoryDb;
  chatHistory?: ChatHistoryService;
  http: MusicHttp;
  openSocket: (url: string) => HostSocket;
  appVersion?: string;
  search: (query: string) => Promise<YouTubeTrack[]>;
  getTasteSnapshot: () => Pick<TasteSnapshot, 'dislikedVideoIds' | 'blockedNames'>;
  onSnapshot: (snapshot: SongRequestsSnapshot) => void;
  onFlyersChange?: (items: ResolvedCloudPromo[]) => void;
  onCtl?: (
    cmd: ParsedCtlCommand,
    resolvedTrack: YouTubeTrack | null
  ) => Promise<{ status: 'ok' | 'rejected'; error?: CtlErrorCode; queueVersion: number } | null>;
  flyersCacheDir?: string;
  karaoke?: KaraokeService;
}

export interface SongRequestsModule {
  hub: SongRequestsService;
  cloud: CloudMusicConnector;
  local: LocalRequestServer;
  flyers: CloudFlyersService;
  chatHistory: ChatHistoryService | null;
  snapshot: () => SongRequestsSnapshot;
  setMode: (mode: SongRequestMode) => Promise<SongRequestsSnapshot>;
  /** Printable QR sheet for the active mode. */
  buildTableSheet: (tables: number) => Promise<string>;
  clearChat: () => SongRequestsSnapshot;
  resetChat: () => SongRequestsSnapshot;
  setRemoteLock: (locked: boolean) => SongRequestsSnapshot;
  unlockSeats: (table?: string) => SongRequestsSnapshot;
  reportQueueState: (snapshot: CloudQueueSnapshot) => void;
  checkDayRollover: (nowMs?: number) => boolean;
  start: () => void;
  stop: () => Promise<void>;
}

function isChatHistoryDb(value: unknown): value is ChatHistoryDb {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.queryAll === 'function' &&
    typeof candidate.queryOne === 'function' &&
    typeof candidate.run === 'function' &&
    typeof candidate.getSetting === 'function' &&
    typeof candidate.setSetting === 'function'
  );
}

export function createSongRequestsModule(deps: SongRequestsModuleDeps): SongRequestsModule {
  let scheduled = false;
  let rolloverTimer: ReturnType<typeof setTimeout> | null = null;
  const emit = (): void => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      deps.onSnapshot(snapshot());
    }, 0);
  };

  const resolvedDb = deps.db ?? (isChatHistoryDb(deps.settings) ? deps.settings : null);
  const chatHistory = deps.chatHistory ?? (resolvedDb ? new ChatHistoryService(resolvedDb) : null);
  const flyers = new CloudFlyersService({
    settings: deps.settings,
    cacheDir: deps.flyersCacheDir ?? path.join(process.cwd(), '.cloud-flyers-cache')
  });
  if (deps.onFlyersChange) {
    flyers.onChange(deps.onFlyersChange);
  }

  const hub = new SongRequestsService({
    settings: deps.settings,
    search: deps.search,
    getTasteSnapshot: deps.getTasteSnapshot,
    onChange: emit
  });
  let cloudConnector: CloudMusicConnector | null = null;
  const gateway = new GuestGateway({
    hub,
    search: deps.search,
    getTasteSnapshot: deps.getTasteSnapshot,
    promos: new PromoService(deps.settings),
    karaoke: deps.karaoke,
    ecosystemGoogleReview: () => cloudConnector?.getEcosystemGoogleReview() ?? null
  });
  const cloud = new CloudMusicConnector({
    hub,
    gateway,
    karaoke: deps.karaoke,
    chatHistory: chatHistory ?? undefined,
    flyers,
    onCtl: deps.onCtl,
    settings: deps.settings,
    http: deps.http,
    openSocket: deps.openSocket,
    appVersion: deps.appVersion,
    onChange: emit
  });
  cloudConnector = cloud;
  const local = new LocalRequestServer({ hub, gateway, settings: deps.settings, onChange: emit });

  const snapshot = (): SongRequestsSnapshot => ({
    mode: hub.getMode(),
    prefs: hub.getPrefs(),
    page: hub.getPageSettings(),
    cloud: cloud.getStatus(),
    local: local.getStatus(),
    requests: hub.getRequests(),
    chat: cloud.getChat(),
    desk: { ...hub.getDesk(), posLinked: cloud.posLinked() },
    lockedSeats: gateway.listLockedSeats()
  });

  let applying: Promise<void> = Promise.resolve();
  const applyMode = (mode: SongRequestMode): Promise<void> => {
    applying = applying.then(async () => {
      cloud.setActive(mode === 'cloud');
      if (mode === 'local') await local.start();
      else await local.stop();
    });
    return applying;
  };
  hub.onModeChange((mode) => void applyMode(mode));

  const scheduleRollover = (): void => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    rolloverTimer = setTimeout(() => {
      cloud.checkDayRollover();
      scheduleRollover();
    }, Math.max(1, next - now.getTime()));
    rolloverTimer.unref?.();
  };

  return {
    hub,
    cloud,
    local,
    flyers,
    chatHistory,
    snapshot,
    setMode: async (mode) => {
      hub.setMode(mode);
      await applyMode(mode);
      return snapshot();
    },
    buildTableSheet: (tables) =>
      hub.getMode() === 'local' ? local.buildTableSheet(tables) : cloud.buildTableSheet(tables),
    clearChat: () => {
      cloud.clearChat('manual');
      return snapshot();
    },
    resetChat: () => {
      cloud.resetChat();
      return snapshot();
    },
    setRemoteLock: (locked) => {
      hub.setRemoteLock(locked);
      return snapshot();
    },
    unlockSeats: (table) => {
      gateway.unlockSeats(table);
      emit();
      return snapshot();
    },
    reportQueueState: (queueSnapshot) => {
      const ids = [
        ...(queueSnapshot.nowPlaying?.trackId ? [queueSnapshot.nowPlaying.trackId] : []),
        ...queueSnapshot.upNext.map((item) => item.trackId)
      ].filter((v): v is string => typeof v === 'string' && v.length > 0);
      hub.setQueuedVideoIds(ids);
      cloud.reportQueueState(queueSnapshot);
    },
    checkDayRollover: (nowMs?: number) => cloud.checkDayRollover(nowMs),
    start: () => {
      if (rolloverTimer) return;
      cloud.clearChat('startup');
      scheduleRollover();
      void flyers.init();
      void applyMode(hub.getMode());
    },
    stop: async () => {
      if (rolloverTimer) {
        clearTimeout(rolloverTimer);
        rolloverTimer = null;
      }
      cloud.clearChat('shutdown');
      cloud.dispose();
      hub.dispose();
      await local.stop();
    }
  };
}
