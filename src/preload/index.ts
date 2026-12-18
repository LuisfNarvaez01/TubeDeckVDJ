import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { IPC_CHANNELS } from '../shared/ipcChannels';
import type {
  CloudQueueSnapshot,
  CtlDispatchPayload,
  CtlReplyPayload,
  ResolvedCloudPromo
} from '../shared/lantifyControl';
import type {
  AutomixInsights,
  KaraokeFlags,
  KaraokeLyricsResult,
  KaraokeReactionEvent,
  KaraokeSnapshot,
  DjSuggestionRequest,
  DjSuggestions,
  MediaCacheSettings,
  MediaCacheUsage,
  BatchDownloadProgress,
  Crate,
  DeckStreamEndpoints,
  DisplayInfo,
  HistoryEntry,
  HistoryTasteProfile,
  LocalDirListing,
  LocalPlace,
  MidiMapping,
  MixSession,
  Result,
  RtcSignalPayload,
  SmartCrateQuery,
  SmartCrateTrack,
  TasteSeedTrack,
  TasteSummary,
  TrackFeedbackInput,
  TrackMetadataRecord,
  UpdateStatus,
  YouTubeAccessStatus,
  NetworkStatus,
  YouTubeTrack,
  YtDlpStatus,
  GuestMoment,
  GuestPageSettings,
  RequestPendingReason,
  LocalRequestSettings,
  NowPlayingInfo,
  UpNextInfo,
  SongRequest,
  SongRequestDecision,
  SongRequestMode,
  SongRequestPrefs,
  SongRequestsSnapshot,
  AccountStatus,
  ChatMessage,
  ChatHistoryDaySummary
} from '../shared/types';
import type {
  VdjDaySummary,
  VdjHistoryConfig,
  VdjHistoryEntry,
  VdjSyncSummary
} from '../shared/externalHistory';

export interface TubeDeckAPI {
  searchYouTube: (query: string) => Promise<Result<{ items: YouTubeTrack[]; hasMore: boolean }>>;
  searchYouTubeNext: () => Promise<Result<{ items: YouTubeTrack[]; hasMore: boolean }>>;
  getSuggestions: (query: string) => Promise<Result<string[]>>;
  getPlaylistTracks: (urlOrId: string) => Promise<Result<YouTubeTrack[]>>;
  getRelatedTracks: (videoId: string, excludeIds?: string[]) => Promise<Result<YouTubeTrack[]>>;
  getRecommendedTracks: (
    videoId: string,
    excludeIds?: string[],
    seedTitle?: string
  ) => Promise<Result<YouTubeTrack[]>>;
  sendTrackFeedback: (input: TrackFeedbackInput) => Promise<Result<boolean>>;
  getTasteSeeds: () => Promise<Result<TasteSeedTrack[]>>;
  setTasteSeeds: (seeds: TasteSeedTrack[]) => Promise<Result<TasteSeedTrack[]>>;
  getTasteSummary: () => Promise<Result<TasteSummary>>;
  unblockChannel: (name: string) => Promise<Result<boolean>>;
  resetTasteFeedback: () => Promise<Result<boolean>>;
  /** `meta` lets the main process save the song in the media cache after it resolves. */
  resolveStream: (
    videoId: string,
    meta?: { title: string; channel: string; durationSec: number; thumbnailUrl: string }
  ) => Promise<Result<DeckStreamEndpoints>>;
  getCachedTracks: () => Promise<Result<YouTubeTrack[]>>;
  getDjSuggestions: (request: DjSuggestionRequest) => Promise<Result<DjSuggestions>>;
  getMediaCacheUsage: () => Promise<Result<MediaCacheUsage>>;
  clearMediaCache: () => Promise<Result<MediaCacheUsage>>;
  configureMediaCache: (settings: MediaCacheSettings) => Promise<Result<MediaCacheUsage>>;
  getMediaCacheSettings: () => Promise<Result<MediaCacheSettings>>;
  onMediaCacheChanged: (cb: () => void) => () => void;
  invalidateStream: (videoId: string) => Promise<Result<DeckStreamEndpoints>>;
  /** Fire and forget: resolves these songs in the background (queue order, or `front` for a hovered search result). */
  warmStreams: (videoIds: string[], mode?: 'replace' | 'front') => void;
  getYtDlpStatus: () => Promise<Result<YtDlpStatus>>;
  ensureYtDlp: () => Promise<Result<YtDlpStatus>>;
  getSetting: <T>(key: string, fallback: T) => Promise<Result<T>>;
  setSetting: <T>(key: string, value: T) => Promise<Result<void>>;
  getTrackMeta: (videoId: string) => Promise<Result<TrackMetadataRecord | null>>;
  upsertTrackMeta: (
    track: Partial<TrackMetadataRecord> & { videoId: string }
  ) => Promise<Result<TrackMetadataRecord>>;
  listDisplays: () => Promise<Result<DisplayInfo[]>>;
  openOutputWindow: (displayId?: number | null, fullscreen?: boolean) => Promise<Result<boolean>>;
  moveOutputToDisplay: (displayId: number, fullscreen?: boolean) => Promise<Result<boolean>>;
  closeOutputWindow: () => Promise<Result<void>>;
  sendSignalToOutput: (signal: RtcSignalPayload) => Promise<Result<boolean>>;
  sendSignalToMain: (signal: RtcSignalPayload) => Promise<Result<boolean>>;
  onDisplaysChanged: (cb: (displays: DisplayInfo[]) => void) => () => void;
  onOutputClosed: (cb: () => void) => () => void;
  onSignalFromMain: (cb: (signal: RtcSignalPayload) => void) => () => void;
  onSignalFromOutput: (cb: (signal: RtcSignalPayload) => void) => () => void;
  startSession: (title?: string) => Promise<Result<MixSession>>;
  endSession: (sessionId: string) => Promise<Result<void>>;
  listSessions: () => Promise<Result<MixSession[]>>;
  logTrackPlay: (entry: Omit<HistoryEntry, 'id'>) => Promise<Result<HistoryEntry>>;
  getSessionHistory: (sessionId: string) => Promise<Result<HistoryEntry[]>>;
  exportSession: (sessionId: string, format: 'json' | 'csv' | 'm3u') => Promise<Result<string | null>>;
  listCrates: () => Promise<Result<Crate[]>>;
  createCrate: (name: string, color?: string) => Promise<Result<Crate>>;
  addTrackToCrate: (crateId: string, track: YouTubeTrack) => Promise<Result<void>>;
  getCrateTracks: (crateId: string) => Promise<Result<YouTubeTrack[]>>;
  getSmartCrate: (query: SmartCrateQuery) => Promise<Result<SmartCrateTrack[]>>;
  listMidiMappings: (deviceName?: string) => Promise<Result<MidiMapping[]>>;
  saveMidiMapping: (mapping: Omit<MidiMapping, 'id'>) => Promise<Result<MidiMapping>>;
  deleteMidiMapping: (id: string) => Promise<Result<void>>;
  getUpdateStatus: () => Promise<Result<UpdateStatus | null>>;
  checkForUpdates: () => Promise<Result<UpdateStatus | null>>;
  downloadUpdate: () => Promise<Result<UpdateStatus | null>>;
  installUpdate: () => Promise<Result<boolean>>;
  onUpdateStatus: (cb: (status: UpdateStatus) => void) => () => void;
  getYouTubeAccess: () => Promise<Result<YouTubeAccessStatus>>;
  checkYouTubeAccess: () => Promise<Result<YouTubeAccessStatus>>;
  connectYouTube: () => Promise<Result<YouTubeAccessStatus>>;
  disconnectYouTube: () => Promise<Result<YouTubeAccessStatus>>;
  onYouTubeAccess: (cb: (status: YouTubeAccessStatus) => void) => () => void;
  getNetworkStatus: () => Promise<Result<NetworkStatus>>;
  checkNetwork: () => Promise<Result<NetworkStatus>>;
  onNetworkStatus: (cb: (status: NetworkStatus) => void) => () => void;
  getHistoryTasteProfile: () => Promise<Result<HistoryTasteProfile>>;
  getAutomixInsights: () => Promise<Result<AutomixInsights>>;
  startBatchDownload: (
    sessionId: string,
    format: 'video' | 'audio'
  ) => Promise<Result<BatchDownloadProgress | null>>;
  cancelBatchDownload: () => Promise<Result<boolean>>;
  /** Opens Proyecta's session-downloads folder (or one session folder inside it) in Explorer. */
  openSessionDownloads: (dirPath?: string) => Promise<Result<void>>;
  onBatchDownloadProgress: (cb: (progress: BatchDownloadProgress) => void) => () => void;
  listLocalLibrary: () => Promise<Result<{ folders: string[]; tracks: YouTubeTrack[] }>>;
  pickLocalFiles: () => Promise<Result<{ folders: string[]; tracks: YouTubeTrack[] }>>;
  pickLocalFolder: () => Promise<Result<{ folders: string[]; tracks: YouTubeTrack[] }>>;
  removeLocalFolder: (folderPath: string) => Promise<Result<{ folders: string[]; tracks: YouTubeTrack[] }>>;
  resolveLocalFile: (filePath: string) => Promise<Result<DeckStreamEndpoints>>;
  listLocalPlaces: () => Promise<Result<LocalPlace[]>>;
  startMixRecording: (kind: 'audio' | 'video') => Promise<Result<{ id: string; filePath: string }>>;
  appendMixRecording: (id: string, chunk: Uint8Array) => Promise<Result<number>>;
  stopMixRecording: (id: string) => Promise<Result<{ filePath: string; bytes: number }>>;
  revealMixRecording: (filePath: string) => Promise<Result<void>>;
  browseLocalDir: (dirPath: string, recursive?: boolean) => Promise<Result<LocalDirListing>>;
  addLocalFolderPath: (dirPath: string) => Promise<Result<{ folders: string[]; tracks: YouTubeTrack[] }>>;
  /** Guests' song requests: Lantify POS table QR, or Proyecta's own QR on the venue WiFi. */
  karaokeSnapshot: () => Promise<Result<KaraokeSnapshot>>;
  onKaraokeEvent: (cb: (snapshot: KaraokeSnapshot) => void) => () => void;
  onKaraokeReaction: (cb: (ev: KaraokeReactionEvent) => void) => () => void;
  setKaraokeFlags: (patch: Partial<KaraokeFlags>) => Promise<Result<KaraokeSnapshot>>;
  karaokeAction: (action: Record<string, unknown>) => Promise<Result<KaraokeSnapshot>>;
  setKaraokeMic: (v: { deviceId?: string; noMic?: boolean }) => Promise<Result<KaraokeSnapshot>>;
  getKaraokeLyrics: (q: {
    videoId: string;
    title: string;
    artist: string;
    durationSec: number;
    forceRefresh?: boolean;
  }) => Promise<Result<KaraokeLyricsResult>>;
  setKaraokeLyricsOffset: (videoId: string, offsetMs: number) => Promise<Result<number>>;
  /** Song on air (an accepted singer's turn starts when it is theirs). */
  karaokeOnAir: (videoId: string | null) => void;
  requestsSnapshot: () => Promise<Result<SongRequestsSnapshot>>;
  onRequestsEvent: (cb: (snapshot: SongRequestsSnapshot) => void) => () => void;
  setRequestMode: (mode: SongRequestMode) => Promise<Result<SongRequestsSnapshot>>;
  decideRequest: (id: string, decision: SongRequestDecision) => Promise<Result<SongRequest>>;
  reportNowPlaying: (np: NowPlayingInfo) => Promise<Result<void>>;
  reportUpNext: (next: UpNextInfo | null) => Promise<Result<void>>;
  /** Request ids in queue order (first = next to play). */
  reportQueueOrder: (requestIds: string[]) => Promise<Result<void>>;
  setRequestPrefs: (patch: Partial<SongRequestPrefs>) => Promise<Result<SongRequestsSnapshot>>;
  setGuestPageSettings: (patch: Partial<GuestPageSettings>) => Promise<Result<SongRequestsSnapshot>>;
  sendRequestChat: (text: string) => Promise<Result<SongRequestsSnapshot>>;
  clearRequestChat: () => Promise<Result<SongRequestsSnapshot>>;
  listChatHistoryDays: (offset?: number) => Promise<Result<ChatHistoryDaySummary[]>>;
  getChatHistoryDay: (day: string, offset?: number) => Promise<Result<ChatMessage[]>>;
  registerCloudRequests: () => Promise<Result<SongRequestsSnapshot>>;
  linkCloudRequests: (code: string) => Promise<Result<SongRequestsSnapshot>>;
  unregisterCloudRequests: () => Promise<Result<SongRequestsSnapshot>>;
  setLocalRequestSettings: (patch: Partial<LocalRequestSettings>) => Promise<Result<SongRequestsSnapshot>>;
  rotateLocalRequestKey: () => Promise<Result<SongRequestsSnapshot>>;
  /** The booth: with a DJ (decides in Proyecta) or without (Lantify POS decides / autopilot). */
  setDjPresent: (present: boolean) => Promise<Result<SongRequestsSnapshot>>;
  /** Locks remote control (`ctl`) from the Lantify POS cash register. */
  setRemoteLock: (locked: boolean) => Promise<Result<SongRequestsSnapshot>>;
  /** Unlocks a guest table/name binding (or all bindings when table is omitted). */
  unlockRequestSeats: (table?: string) => Promise<Result<SongRequestsSnapshot>>;
  /** Marks why a request remained pending instead of auto-approving. */
  markRequestPendingReason: (id: string, reason: RequestPendingReason) => Promise<Result<void>>;
  /** Updates the active Pulso musical moment shown to guests. */
  setRequestsMoment: (moment: GuestMoment | null) => Promise<Result<void>>;
  /** DJ clears all chat history in booth and notifies Lantify POS (`chatreset`). */
  resetRequestChat: () => Promise<Result<SongRequestsSnapshot>>;
  /** Sends the latest queue snapshot for Lantify POS (`t: 'queue'`). */
  reportCloudQueueState: (snapshot: CloudQueueSnapshot) => Promise<Result<void>>;
  /** Subscribes to remote control (`ctl`) commands forwarded from Lantify POS. */
  onCloudCtlCommand: (cb: (payload: CtlDispatchPayload) => void) => () => void;
  /** Sends the execution result of a remote control (`ctl`) command back to main. */
  replyCloudCtlCommand: (reply: CtlReplyPayload) => Promise<Result<void>>;
  /** Lists the active Lantify cloud flyers cached locally. */
  getCloudFlyers: () => Promise<Result<ResolvedCloudPromo[]>>;
  /** Subscribes to updates of Lantify cloud flyers. */
  onCloudFlyers: (cb: (items: ResolvedCloudPromo[]) => void) => () => void;
  /** Tells Lantify POS about a song that failed to load (only when no DJ is in the booth). */
  sendRequestAlert: (alert: { kind: 'load_failed' | 'skipped' | 'info'; text: string }) => Promise<Result<void>>;
  /** Venue logo for the Screen 2 QR card (file picker). */
  pickVenueLogo: () => Promise<Result<SongRequestsSnapshot>>;
  /** Opens a validated Google review link in the default browser. */
  openGoogleReviewUrl: (url: string) => Promise<Result<void>>;
  /** Links Lantify Música with the signed-in Lantify account (no code). */
  linkCloudRequestsWithAccount: () => Promise<Result<SongRequestsSnapshot>>;
  /** Lantify account (Proyecta opens with it). */
  accountStatus: () => Promise<Result<AccountStatus>>;
  onAccountEvent: (cb: (status: AccountStatus) => void) => () => void;
  signIn: (input: { tenantCode?: string; username: string; password: string }) => Promise<Result<AccountStatus>>;
  signInWithLocalPos: () => Promise<Result<AccountStatus>>;
  signOut: () => Promise<Result<AccountStatus>>;
  openProyectaSignup: () => Promise<Result<void>>;
  printRequestSheet: (tables: number) => Promise<Result<string>>;
  vdjGetConfig: () => Promise<Result<VdjHistoryConfig>>;
  vdjSetFolder: (folder: string | null) => Promise<Result<VdjHistoryConfig>>;
  vdjSetEnabled: (enabled: boolean) => Promise<Result<VdjHistoryConfig>>;
  vdjPickFolder: () => Promise<Result<VdjHistoryConfig>>;
  vdjSync: () => Promise<Result<VdjSyncSummary>>;
  vdjListDays: () => Promise<Result<VdjDaySummary[]>>;
  vdjGetDay: (day: string) => Promise<Result<VdjHistoryEntry[]>>;
}

function subscribeChannel<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: TubeDeckAPI = {
  searchYouTube: (query) => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_SEARCH, query),
  searchYouTubeNext: () => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_SEARCH_NEXT),
  getSuggestions: (query) => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_SUGGESTIONS, query),
  getPlaylistTracks: (urlOrId) => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_PLAYLIST, urlOrId),
  getRelatedTracks: (videoId, excludeIds = []) =>
    ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_RELATED, videoId, excludeIds),
  getRecommendedTracks: (videoId, excludeIds = [], seedTitle) =>
    ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_RECOMMENDED, videoId, excludeIds, seedTitle),
  sendTrackFeedback: (input) => ipcRenderer.invoke(IPC_CHANNELS.TASTE_FEEDBACK, input),
  getTasteSeeds: () => ipcRenderer.invoke(IPC_CHANNELS.TASTE_GET_SEEDS),
  setTasteSeeds: (seeds) => ipcRenderer.invoke(IPC_CHANNELS.TASTE_SET_SEEDS, seeds),
  getTasteSummary: () => ipcRenderer.invoke(IPC_CHANNELS.TASTE_SUMMARY),
  unblockChannel: (name) => ipcRenderer.invoke(IPC_CHANNELS.TASTE_UNBLOCK_CHANNEL, name),
  resetTasteFeedback: () => ipcRenderer.invoke(IPC_CHANNELS.TASTE_RESET),
  resolveStream: (videoId, meta) => ipcRenderer.invoke(IPC_CHANNELS.STREAM_RESOLVE, videoId, meta),
  getCachedTracks: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CACHE_LIST),
  getDjSuggestions: (request) => ipcRenderer.invoke(IPC_CHANNELS.DJ_SUGGESTIONS, request),
  getMediaCacheUsage: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CACHE_USAGE),
  clearMediaCache: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CACHE_CLEAR),
  configureMediaCache: (settings) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CACHE_CONFIGURE, settings),
  getMediaCacheSettings: () => ipcRenderer.invoke(IPC_CHANNELS.DB_GET_SETTING, 'mediaCache', { maxGb: 5, saveVideo: true }),
  onMediaCacheChanged: (cb) => subscribeChannel(IPC_CHANNELS.MEDIA_CACHE_EVENT, cb),
  invalidateStream: (videoId) => ipcRenderer.invoke(IPC_CHANNELS.STREAM_INVALIDATE, videoId),
  warmStreams: (videoIds, mode) => ipcRenderer.send(IPC_CHANNELS.STREAM_WARM, videoIds, mode),
  getYtDlpStatus: () => ipcRenderer.invoke(IPC_CHANNELS.YTDLP_STATUS),
  ensureYtDlp: () => ipcRenderer.invoke(IPC_CHANNELS.YTDLP_ENSURE),
  getSetting: (key, fallback) => ipcRenderer.invoke(IPC_CHANNELS.DB_GET_SETTING, key, fallback),
  setSetting: (key, value) => ipcRenderer.invoke(IPC_CHANNELS.DB_SET_SETTING, key, value),
  getTrackMeta: (videoId) => ipcRenderer.invoke(IPC_CHANNELS.DB_GET_TRACK_META, videoId),
  upsertTrackMeta: (track) => ipcRenderer.invoke(IPC_CHANNELS.DB_UPSERT_TRACK_META, track),
  listDisplays: () => ipcRenderer.invoke(IPC_CHANNELS.DISPLAY_LIST),
  openOutputWindow: (displayId, fullscreen = true) =>
    ipcRenderer.invoke(IPC_CHANNELS.DISPLAY_OPEN_OUTPUT, displayId, fullscreen),
  moveOutputToDisplay: (displayId, fullscreen = true) =>
    ipcRenderer.invoke(IPC_CHANNELS.DISPLAY_MOVE_OUTPUT, displayId, fullscreen),
  closeOutputWindow: () => ipcRenderer.invoke(IPC_CHANNELS.DISPLAY_CLOSE_OUTPUT),
  sendSignalToOutput: (signal) => ipcRenderer.invoke(IPC_CHANNELS.DISPLAY_SIGNAL_TO_OUTPUT, signal),
  sendSignalToMain: (signal) => ipcRenderer.invoke(IPC_CHANNELS.DISPLAY_SIGNAL_TO_MAIN, signal),
  onDisplaysChanged: (cb) => subscribeChannel(IPC_CHANNELS.DISPLAY_CHANGED_EVENT, cb),
  onOutputClosed: (cb) => {
    const listener = () => cb();
    ipcRenderer.on(IPC_CHANNELS.DISPLAY_OUTPUT_CLOSED_EVENT, listener);
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DISPLAY_OUTPUT_CLOSED_EVENT, listener);
  },
  onSignalFromMain: (cb) => subscribeChannel(IPC_CHANNELS.DISPLAY_SIGNAL_TO_OUTPUT, cb),
  onSignalFromOutput: (cb) => subscribeChannel(IPC_CHANNELS.DISPLAY_SIGNAL_TO_MAIN, cb),
  startSession: (title) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_START_SESSION, title),
  endSession: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_END_SESSION, sessionId),
  listSessions: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_LIST_SESSIONS),
  logTrackPlay: (entry) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_LOG_PLAY, entry),
  getSessionHistory: (sessionId) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET_ENTRIES, sessionId),
  exportSession: (sessionId, format) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_EXPORT_SESSION, sessionId, format),
  listCrates: () => ipcRenderer.invoke(IPC_CHANNELS.CRATE_LIST),
  createCrate: (name, color) => ipcRenderer.invoke(IPC_CHANNELS.CRATE_CREATE, name, color),
  addTrackToCrate: (crateId, track) => ipcRenderer.invoke(IPC_CHANNELS.CRATE_ADD_TRACK, crateId, track),
  getCrateTracks: (crateId) => ipcRenderer.invoke(IPC_CHANNELS.CRATE_GET_TRACKS, crateId),
  getSmartCrate: (query) => ipcRenderer.invoke(IPC_CHANNELS.CRATE_SMART, query),
  listMidiMappings: (deviceName) => ipcRenderer.invoke(IPC_CHANNELS.MIDI_LIST_MAPPINGS, deviceName),
  saveMidiMapping: (mapping) => ipcRenderer.invoke(IPC_CHANNELS.MIDI_SAVE_MAPPING, mapping),
  deleteMidiMapping: (id) => ipcRenderer.invoke(IPC_CHANNELS.MIDI_DELETE_MAPPING, id),
  getUpdateStatus: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_STATUS),
  checkForUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_CHECK),
  downloadUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_DOWNLOAD),
  installUpdate: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATER_INSTALL),
  onUpdateStatus: (cb) => subscribeChannel(IPC_CHANNELS.UPDATER_STATUS_EVENT, cb),
  getYouTubeAccess: () => ipcRenderer.invoke(IPC_CHANNELS.YT_ACCESS_STATUS),
  checkYouTubeAccess: () => ipcRenderer.invoke(IPC_CHANNELS.YT_ACCESS_CHECK),
  connectYouTube: () => ipcRenderer.invoke(IPC_CHANNELS.YT_ACCESS_CONNECT),
  disconnectYouTube: () => ipcRenderer.invoke(IPC_CHANNELS.YT_ACCESS_DISCONNECT),
  onYouTubeAccess: (cb) => subscribeChannel(IPC_CHANNELS.YT_ACCESS_EVENT, cb),
  getNetworkStatus: () => ipcRenderer.invoke(IPC_CHANNELS.NET_STATUS),
  checkNetwork: () => ipcRenderer.invoke(IPC_CHANNELS.NET_CHECK),
  onNetworkStatus: (cb) => subscribeChannel(IPC_CHANNELS.NET_EVENT, cb),
  getHistoryTasteProfile: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_TASTE_PROFILE),
  getAutomixInsights: () => ipcRenderer.invoke(IPC_CHANNELS.AUTOMIX_INSIGHTS),
  startBatchDownload: (sessionId, format) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_BATCH_DOWNLOAD, sessionId, format),
  cancelBatchDownload: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_BATCH_DOWNLOAD_CANCEL),
  openSessionDownloads: (dirPath) => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_BATCH_OPEN_FOLDER, dirPath),
  onBatchDownloadProgress: (cb) => subscribeChannel(IPC_CHANNELS.HISTORY_BATCH_DOWNLOAD_PROGRESS, cb),
  listLocalLibrary: () => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_LIST_LIBRARY),
  pickLocalFiles: () => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_PICK_FILES),
  pickLocalFolder: () => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_PICK_FOLDER),
  removeLocalFolder: (folderPath) => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_REMOVE_FOLDER, folderPath),
  resolveLocalFile: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_RESOLVE_FILE, filePath),
  listLocalPlaces: () => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_LIST_PLACES),
  startMixRecording: (kind) => ipcRenderer.invoke(IPC_CHANNELS.REC_START, kind),
  appendMixRecording: (id, chunk) => ipcRenderer.invoke(IPC_CHANNELS.REC_CHUNK, id, chunk),
  stopMixRecording: (id) => ipcRenderer.invoke(IPC_CHANNELS.REC_STOP, id),
  revealMixRecording: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.REC_REVEAL, filePath),
  browseLocalDir: (dirPath, recursive) =>
    ipcRenderer.invoke(IPC_CHANNELS.LOCAL_BROWSE_DIR, dirPath, recursive === true),
  addLocalFolderPath: (dirPath) => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_ADD_FOLDER_PATH, dirPath),
  karaokeSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.KARAOKE_SNAPSHOT),
  onKaraokeEvent: (cb) => subscribeChannel(IPC_CHANNELS.KARAOKE_SNAPSHOT, cb),
  onKaraokeReaction: (cb) => subscribeChannel(IPC_CHANNELS.KARAOKE_REACTION, cb),
  setKaraokeFlags: (patch) => ipcRenderer.invoke(IPC_CHANNELS.KARAOKE_SET_FLAGS, patch),
  karaokeAction: (action) => ipcRenderer.invoke(IPC_CHANNELS.KARAOKE_ACTION, action),
  setKaraokeMic: (v) => ipcRenderer.invoke(IPC_CHANNELS.KARAOKE_SET_MIC, v),
  getKaraokeLyrics: (q) => ipcRenderer.invoke(IPC_CHANNELS.KARAOKE_LYRICS, q),
  setKaraokeLyricsOffset: (videoId, offsetMs) => ipcRenderer.invoke(IPC_CHANNELS.KARAOKE_LYRICS_OFFSET, videoId, offsetMs),
  karaokeOnAir: (videoId) => ipcRenderer.send(IPC_CHANNELS.KARAOKE_EVENT, videoId),
  requestsSnapshot: () => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_SNAPSHOT),
  onRequestsEvent: (cb) => subscribeChannel(IPC_CHANNELS.REQUESTS_EVENT, cb),
  setRequestMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_SET_MODE, mode),
  decideRequest: (id, decision) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_DECIDE, id, decision),
  reportNowPlaying: (np) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_NOW_PLAYING, np),
  reportUpNext: (next) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_UP_NEXT, next),
  reportQueueOrder: (ids) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_QUEUE_ORDER, ids),
  setRequestPrefs: (patch) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_SET_PREFS, patch),
  setGuestPageSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_PAGE_SETTINGS, patch),
  sendRequestChat: (text) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_CHAT_SEND, text),
  clearRequestChat: () => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_CHAT_CLEAR),
  listChatHistoryDays: (offset) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_CHAT_HISTORY_DAYS, offset),
  getChatHistoryDay: (day, offset) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_CHAT_HISTORY_DAY, day, offset),
  registerCloudRequests: () => ipcRenderer.invoke(IPC_CHANNELS.CLOUD_REQUESTS_REGISTER),
  linkCloudRequests: (code) => ipcRenderer.invoke(IPC_CHANNELS.CLOUD_REQUESTS_LINK, { code }),
  unregisterCloudRequests: () => ipcRenderer.invoke(IPC_CHANNELS.CLOUD_REQUESTS_UNREGISTER),
  setDjPresent: (present) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_SET_DJ_PRESENT, present),
  setRemoteLock: (locked) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_SET_REMOTE_LOCK, locked),
  unlockRequestSeats: (table) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_UNLOCK_SEATS, table),
  markRequestPendingReason: (id, reason) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_MARK_PENDING_REASON, { id, reason }),
  setRequestsMoment: (moment) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_SET_MOMENT, moment),
  resetRequestChat: () => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_CHAT_RESET),
  reportCloudQueueState: (snapshot) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_QUEUE_STATE, snapshot),
  onCloudCtlCommand: (cb) => subscribeChannel(IPC_CHANNELS.REQUESTS_CTL_COMMAND, cb),
  replyCloudCtlCommand: (reply) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_CTL_REPLY, reply),
  getCloudFlyers: () => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_CLOUD_FLYERS),
  onCloudFlyers: (cb) => subscribeChannel(IPC_CHANNELS.REQUESTS_CLOUD_FLYERS_EVENT, cb),
  sendRequestAlert: (alert) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_ALERT, alert),
  pickVenueLogo: () => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_PICK_LOGO),
  openGoogleReviewUrl: (url) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_OPEN_REVIEW_URL, url),
  linkCloudRequestsWithAccount: () => ipcRenderer.invoke(IPC_CHANNELS.CLOUD_REQUESTS_LINK_ACCOUNT),
  accountStatus: () => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_STATUS),
  onAccountEvent: (cb) => subscribeChannel(IPC_CHANNELS.ACCOUNT_EVENT, cb),
  signIn: (input) => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_SIGN_IN, input),
  signInWithLocalPos: () => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_SIGN_IN_POS),
  signOut: () => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_SIGN_OUT),
  openProyectaSignup: () => ipcRenderer.invoke(IPC_CHANNELS.ACCOUNT_OPEN_SIGNUP),
  setLocalRequestSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_REQUESTS_SETTINGS, patch),
  rotateLocalRequestKey: () => ipcRenderer.invoke(IPC_CHANNELS.LOCAL_REQUESTS_ROTATE_KEY),
  printRequestSheet: (tables) => ipcRenderer.invoke(IPC_CHANNELS.REQUESTS_PRINT_SHEET, tables),
  vdjGetConfig: () => ipcRenderer.invoke(IPC_CHANNELS.VDJ_GET_CONFIG),
  vdjSetFolder: (folder) => ipcRenderer.invoke(IPC_CHANNELS.VDJ_SET_FOLDER, folder),
  vdjSetEnabled: (enabled) => ipcRenderer.invoke(IPC_CHANNELS.VDJ_SET_ENABLED, enabled),
  vdjPickFolder: () => ipcRenderer.invoke(IPC_CHANNELS.VDJ_PICK_FOLDER),
  vdjSync: () => ipcRenderer.invoke(IPC_CHANNELS.VDJ_SYNC),
  vdjListDays: () => ipcRenderer.invoke(IPC_CHANNELS.VDJ_LIST_DAYS),
  vdjGetDay: (day) => ipcRenderer.invoke(IPC_CHANNELS.VDJ_GET_DAY, day)
};

contextBridge.exposeInMainWorld('tubedeckAPI', api);
