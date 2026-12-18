import { looseSongKey } from '../../shared/songIdentity';
import { isIndividualSong } from '../../shared/songQuality';
import { pickSimilarTrack } from './localFallback';
import type { AutomixInsights, DeckId, YouTubeTrack } from '../../shared/types';
import { genreOf, type Genre } from './automix/genreOf';
import { buildMomentSeeds, pickSeed } from './automix/momentSeeds';
import { passesQuality } from './automix/qualityFilter';
import { currentRun, pickBest, artistsOf, type PlayedRef } from './automix/scoreCandidate';
import type { EnergyProfile } from './pulso/energyCurve';
import {
  chooseScheduledNextGenre,
  getActiveScheduleSlot,
  type PulsoScheduleSlot
} from './pulso/schedulePlanner';
import {
  buildTandaStatus,
  chooseNextGenreHint,
  drawTandaTarget,
  listNeighbourGenres,
  shouldHoldCurrentGenre,
  type TandaSize,
  type TandaStatus
} from './pulso/tandaPlanner';

export type QueueSource = 'user' | 'youtube-radio' | 'local' | 'request' | 'lantify';

/** A guest asked for this song from the table QR (Lantify POS). */
export interface QueueRequestInfo {
  requestId: string;
  table: string;
  guest: string;
  urgent?: boolean;
}

/** A request song that played this recently counts as a repeat. */
export const REQUEST_REPEAT_WINDOW_MS = 60 * 60 * 1000;
export type AutomixFadeType = 'smart-crossfade' | 'fade-out-in' | 'cut' | 'backspin';
export type PreloadMode = 'immediate' | '90s' | '60s' | '30s';
/**
 * Where Automix finds songs when the queue runs dry: only the local library, YouTube radio
 * (with local songs as backup), or Autopilot, which mixes both and picks what fits.
 */
export type AutomixSourceMode = 'youtube' | 'local' | 'autopilot';

export interface QueueItem {
  queueId: string;
  track: YouTubeTrack;
  status: 'pending' | 'preloading' | 'loaded' | 'failed';
  source?: QueueSource;
  errorMessage?: string;
  /** Only for `source: 'request'`: table and guest shown in the queue. */
  request?: QueueRequestInfo;
  /** The DJ placed this item by hand (drag or "next"): guest requests never jump ahead of it. */
  pinned?: boolean;
}

export interface AutomixOptions {
  enabled: boolean;
  preloadLeadSec: number;
  preloadMode?: PreloadMode;
  crossfadeDurationSec: number;
  outroTriggerSec: number;
  autoRadioEnabled: boolean;
  fadeType: AutomixFadeType;
  sourceMode?: AutomixSourceMode;
  /**
   * Automix is off but the next song is a guest request: play only requests (no radio,
   * no backup songs, no other queued songs).
   */
  onlyRequests?: boolean;
  /** Autonomous DJ mode "Pulso": false by default (100% parity with 3.8). */
  pulsoEnabled?: boolean;
  /** Energy curve profile when Pulso is enabled ('auto' by default). */
  energyProfile?: EnergyProfile;
  /** Genre tanda length ('short' 1-2 or 'standard' 2-4) applied from the next tanda. */
  tandaSize?: TandaSize;
  /** Optional planned transition duration (sec) used to coordinate outro trigger timing. */
  plannedTransitionSec?: number;
  /** In Pulso mode, QR requests wait until the tanda closes unless 'urgent' is configured. */
  qrPriority?: 'tanda-end' | 'urgent';
  /** Optional scheduled genre blocks evaluated against current time in Pulso mode. */
  scheduleSlots?: PulsoScheduleSlot[];
}

export interface AutomixTickContext {
  activeDeck: DeckId;
  activeVideoId: string | null;
  otherDeckVideoId: string | null;
  elapsedSec?: number;
  remainingSec: number;
  isActivePlaying: boolean;
  isActiveEnded: boolean;
  isTransitioning?: boolean;
  /** On-air song text, used to find a similar backup song. */
  activeTitle?: string;
  activeChannel?: string;
  /** Active track BPM and Camelot key for Pulso harmonic/tempo progression. */
  activeBpm?: number | null;
  activeMusicalKey?: string | null;
  /** True when Pulso Smart Outro detected sustained silence in the last 35 s. */
  forceOutro?: boolean;
}

export interface AutomixCallbacks {
  loadDeck: (deck: DeckId, track: YouTubeTrack) => Promise<void>;
  startTransition: (
    fromDeck: DeckId,
    toDeck: DeckId,
    durationSec: number,
    fadeType: AutomixFadeType
  ) => Promise<void>;
  onTrackSkipped: (item: QueueItem, reason: string) => void;
  fetchSuggestedTracks?: (seedVideoId: string, excludeIds: string[]) => Promise<YouTubeTrack[]>;
  onRadioQueued?: (track: YouTubeTrack) => void;
  /**
   * What this venue likes (same weekday/hour, songs ever played, taste). When given, Automix
   * picks with the smart rules (quality, genre steps, novelty); requests and the DJ are never filtered.
   */
  getAutomixInsights?: () => Promise<AutomixInsights | null>;
  /** True while the computer has no internet: failed loads wait instead of being skipped. */
  isOffline?: () => boolean;
  /** Radio found nothing new from any seed this round (shown to the DJ). */
  onRadioEmpty?: () => void;
  /**
   * Songs that play without internet: the local library plus YouTube songs saved in the
   * media cache. Used as backup so the music never stops.
   */
  getFallbackTracks?: () => YouTubeTrack[];
  /** True when a YouTube song is saved in the media cache and can play offline. */
  canPlayOffline?: (track: YouTubeTrack) => boolean;
  /** A backup song was queued (offline, a failure, or the queue ran out). */
  onFallbackQueued?: (track: YouTubeTrack, reason: FallbackReason) => void;
  /** Optional dynamic transition duration planner (sec) so outro trigger coordinates with long mixes. */
  planTransitionSec?: (fromDeck: DeckId, toDeck: DeckId, loadedTrack?: YouTubeTrack) => number | null | undefined;
  /** Notifies caller as soon as a transition is confirmed so pending Smart Outro state can clear. */
  onTransitionStarted?: (fromDeck: DeckId, toDeck: DeckId) => void;
  /** Optional genre search fallback when YouTube Radio lacks tracks in the target/scheduled genre. */
  searchGenreTracks?: (genre: Genre, excludeIds: string[]) => Promise<YouTubeTrack[]>;
}

export type FallbackReason = 'offline' | 'empty' | 'failed' | 'local-mode' | 'autopilot';

const RADIO_RETRY_COOLDOWN_MS = 8000;
/** A deck load (resolve + buffer) slower than this is treated as failed so Automix keeps going. */
export const LOAD_TIMEOUT_MS = 60_000;
const FETCH_TIMEOUT_MS = 20_000;
const MAX_EXCLUDE_IDS = 300;
const MAX_RECENT_SEEDS = 12;
const MAX_ON_AIR = 30;
const INSIGHTS_TTL_MS = 5 * 60_000;
const PULSO_INSIGHTS_TTL_MS = 30_000;

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
export function isYouTubeVideoId(id: string | null | undefined): id is string {
  return Boolean(id && YOUTUBE_ID_RE.test(id));
}

export class AutomixTimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label}: tardó más de ${Math.round(ms / 1000)} s`);
    this.name = 'AutomixTimeoutError';
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AutomixTimeoutError(label, ms)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Marks a deck the DJ loaded by hand: Automix must not overwrite it and will mix into it. */
export const MANUAL_DECK_CLAIM = 'manual';

/** Thrown by a deck loader when a newer load for the same deck replaced this one. */
export class DeckLoadSupersededError extends Error {
  readonly superseded = true;
  constructor(deck: DeckId) {
    super(`Deck ${deck}: carga reemplazada por una más reciente`);
    this.name = 'DeckLoadSupersededError';
  }
}

function isSuperseded(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { superseded?: boolean }).superseded);
}

export class QueueAndAutomixEngine {
  private queue: QueueItem[] = [];
  private tickLocked = false;
  private preloadedForDeck: Partial<Record<DeckId, string>> = {};
  private transitionedForDeck: Partial<Record<DeckId, boolean>> = {};
  private playedVideoIds = new Set<string>();
  private playedSongKeys = new Set<string>();
  /** When each song (by id and by loose key) last went to a deck. */
  private lastPlayedAtById = new Map<string, number>();
  private lastPlayedAtByKey = new Map<string, number>();
  private lastArtistAt = new Map<string, number>();
  /** Songs the DJ took out this session (not a dislike: just "not this one"). */
  private dismissedVideoIds = new Set<string>();
  private dismissedSongKeys = new Set<string>();
  private radioSeedVideoId: string | null = null;
  private radioPool: YouTubeTrack[] = [];
  private lastRadioFetchMs = -Infinity;
  /** Consecutive radio rounds that found nothing new: rotates to another seed song. */
  private radioMissCount = 0;
  /** Autopilot alternates sources; this is the one it will try next. */
  private autopilotNext: 'local' | 'youtube' = 'youtube';
  random: () => number = Math.random;
  /** YouTube songs that played recently, newest last: fallback radio seeds. */
  private recentSeedIds: string[] = [];
  /** Deck that was on air at the previous tick (to notice manual crossfader moves). */
  private lastActiveDeck: DeckId | null = null;
  private idCounter = 0;
  /** Songs that were on air this session, newest last, with their genre (smart Automix). */
  private recentOnAir: PlayedRef[] = [];
  /** Songs in a row of one genre before turning to a neighbour: 4 to 6 (3.8), or 2 to 4 in Pulso. */
  private runTarget = 5;
  private insights: AutomixInsights | null = null;
  private insightsAtMs = -Infinity;
  private pulsoActive = false;
  private energyProfile: EnergyProfile = 'auto';
  private activeTandaSize: TandaSize = 'standard';
  private nextGenreHint: Genre | null = null;
  private queueVersion = 0;
  private activeScheduleSlot: PulsoScheduleSlot | null = null;
  private lastGenreSearchMs = -Infinity;
  private pendingOutro = false;
  private forcedTurn = false;

  getQueueVersion(): number {
    return this.queueVersion;
  }

  bumpQueueVersion(): number {
    this.queueVersion += 1;
    return this.queueVersion;
  }

  hasPendingOutro(): boolean {
    return this.pendingOutro;
  }

  clearPendingOutro(): void {
    this.pendingOutro = false;
  }

  /** Pulso shortcut: adds +2 songs to the current tanda without violating played <= target. */
  holdCurrentGenre(extra = 2, nowMs = Date.now()): TandaStatus {
    const run = currentRun(this.recentOnAir);
    const add = Math.max(1, Math.floor(extra));
    this.runTarget = Math.max(this.runTarget, run.length) + add;
    this.forcedTurn = false;
    return this.getPulsoStatus(nowMs).tanda;
  }

  /** Pulso shortcut: ends the current tanda now and advances/targets the immediate neighbour or scheduled genre. */
  forceNextTandaGenre(nowMs = Date.now()): TandaStatus {
    const run = currentRun(this.recentOnAir);
    const hour = new Date(nowMs).getHours();
    const effectiveProfile = this.activeScheduleSlot?.energyProfile ?? this.energyProfile;
    if (this.activeScheduleSlot && this.activeScheduleSlot.genres.length > 0) {
      const slotGenres = this.activeScheduleSlot.genres;
      if (slotGenres.length === 1) {
        this.nextGenreHint = slotGenres[0];
      } else {
        const anchor = this.forcedTurn && this.nextGenreHint ? this.nextGenreHint : run.genre;
        const others = slotGenres.filter((g) => g !== anchor);
        if (this.forcedTurn && others.length > 0) {
          const idx = slotGenres.indexOf(anchor);
          this.nextGenreHint = slotGenres[(idx + 1) % slotGenres.length];
        } else {
          this.nextGenreHint = chooseScheduledNextGenre(
            this.activeScheduleSlot,
            run.genre,
            this.recentOnAir.map((r) => r.genre),
            this.random
          );
        }
      }
    } else {
      const neighbours = listNeighbourGenres(run.genre, effectiveProfile, hour);
      if (!this.nextGenreHint || this.nextGenreHint === run.genre) {
        this.nextGenreHint = neighbours[0] ?? chooseNextGenreHint(run.genre, effectiveProfile, hour, this.random);
      } else if (this.forcedTurn && neighbours.length > 1) {
        const idx = neighbours.indexOf(this.nextGenreHint);
        this.nextGenreHint = neighbours[(idx + 1) % neighbours.length];
      }
    }
    this.runTarget = Math.max(1, run.length);
    this.forcedTurn = true;
    return this.getPulsoStatus(nowMs).tanda;
  }

  getPulsoStatus(nowMs = Date.now()): {
    enabled: boolean;
    profile: EnergyProfile;
    activeScheduleSlot: PulsoScheduleSlot | null;
    tanda: TandaStatus;
  } {
    const effectiveProfile = this.activeScheduleSlot?.energyProfile ?? this.energyProfile;
    return {
      enabled: this.pulsoActive,
      profile: effectiveProfile,
      activeScheduleSlot: this.activeScheduleSlot,
      tanda: buildTandaStatus(
        this.recentOnAir,
        this.runTarget,
        effectiveProfile,
        new Date(nowMs).getHours(),
        this.nextGenreHint,
        this.activeTandaSize
      )
    };
  }

  private nextId(): string {
    this.idCounter += 1;
    return `q-${Date.now()}-${this.idCounter}`;
  }

  enqueue(track: YouTubeTrack, source?: QueueSource, request?: QueueRequestInfo): QueueItem {
    const resolvedSource: QueueSource = source ?? (track.source === 'local' ? 'local' : 'user');
    const item: QueueItem = {
      queueId: this.nextId(),
      track,
      status: 'pending',
      source: resolvedSource
    };
    if (resolvedSource === 'request' && request) item.request = { ...request };
    if (resolvedSource === 'request') {
      this.queue.splice(this.requestInsertIndex(), 0, item);
    } else {
      this.queue.push(item);
    }
    this.queueVersion += 1;
    return item;
  }

  /** Inserts a track at `'next'` (right after any preloaded/loaded deck item) or `'end'`. */
  enqueueAt(track: YouTubeTrack, source: QueueSource, at: 'next' | 'end'): QueueItem {
    const item: QueueItem = {
      queueId: this.nextId(),
      track,
      status: 'pending',
      source
    };
    if (at === 'next') {
      let targetIdx = this.queue.findIndex((q) => q.status === 'pending' || q.status === 'failed');
      if (targetIdx === -1) targetIdx = this.queue.length;
      item.pinned = true;
      this.queue.splice(targetIdx, 0, item);
    } else {
      this.queue.push(item);
    }
    this.queueVersion += 1;
    return item;
  }

  /**
   * Queue hierarchy: guest requests go ahead of the DJ's and the radio's songs, in the
   * order they were approved, but never ahead of what is already on a deck or of songs the
   * DJ placed by hand. Moving a request later by hand is respected (it becomes pinned).
   */
  private requestInsertIndex(): number {
    let i = 0;
    while (i < this.queue.length) {
      const q = this.queue[i];
      const ahead = q.status === 'loaded' || q.status === 'preloading' || q.source === 'request' || q.pinned;
      if (!ahead) break;
      i += 1;
    }
    return i;
  }

  /** True when the next song to play is a guest request (used while Automix is off). */
  nextIsRequest(): boolean {
    const next = this.queue.find((q) => q.status === 'pending' || q.status === 'loaded' || q.status === 'preloading');
    return next?.source === 'request';
  }

  enqueueMany(tracks: YouTubeTrack[], source?: QueueSource): QueueItem[] {
    return tracks.map((t) => this.enqueue(t, source));
  }

  reorder(fromIndex: number, toIndex: number): void {
    if (
      fromIndex < 0 ||
      fromIndex >= this.queue.length ||
      toIndex < 0 ||
      toIndex >= this.queue.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const [moved] = this.queue.splice(fromIndex, 1);
    moved.pinned = true;
    this.queue.splice(toIndex, 0, moved);
    this.queueVersion += 1;
  }

  /** Moves a queue item by ID, clamping `toIndex` cleanly to the end. Returns false if missing. */
  moveById(queueId: string, toIndex: number): boolean {
    const idx = this.queue.findIndex((q) => q.queueId === queueId);
    if (idx === -1) return false;
    const clampedTo = Math.max(0, Math.min(Math.floor(toIndex), this.queue.length - 1));
    const [moved] = this.queue.splice(idx, 1);
    moved.pinned = true;
    this.queue.splice(clampedTo, 0, moved);
    this.queueVersion += 1;
    return true;
  }

  /**
   * Moves `queueId` to index 0 as the real next song. If an item was preloaded/loaded
   * onto `inactiveDeck` (or any claimed deck when omitted), it returns to `pending`
   * and that deck claim is cleared so the promoted song actually plays next.
   * When `inactiveDeck` holds a manual load claim, that claim is cleared too.
   */
  promoteToNext(queueId: string, inactiveDeck?: DeckId): { evictedDeck: DeckId | null; promoted: QueueItem | null } {
    const idx = this.queue.findIndex((q) => q.queueId === queueId);
    if (idx === -1) return { evictedDeck: null, promoted: null };
    const item = this.queue[idx];
    if (item.status === 'loaded' || item.status === 'preloading') {
      item.pinned = true;
      return { evictedDeck: null, promoted: item };
    }

    let evictedDeck: DeckId | null = null;
    const decksToCheck: DeckId[] = inactiveDeck ? [inactiveDeck] : ['A', 'B'];
    for (const deck of decksToCheck) {
      const claim = this.preloadedForDeck[deck];
      if (!claim) continue;
      if (claim === MANUAL_DECK_CLAIM) {
        if (inactiveDeck === deck) {
          delete this.preloadedForDeck[deck];
          this.transitionedForDeck[deck] = false;
          evictedDeck = deck;
        }
        continue;
      }
      const claimed = this.queue.find((q) => q.queueId === claim);
      if (claimed && (claimed.status === 'loaded' || claimed.status === 'preloading')) {
        claimed.status = 'pending';
        claimed.errorMessage = undefined;
      }
      delete this.preloadedForDeck[deck];
      this.transitionedForDeck[deck] = false;
      evictedDeck = deck;
    }

    item.pinned = true;
    if (idx > 0) {
      this.queue.splice(idx, 1);
      this.queue.unshift(item);
      this.queueVersion += 1;
    } else if (evictedDeck) {
      this.queueVersion += 1;
    }
    return { evictedDeck, promoted: item };
  }

  moveToNext(queueId: string): void {
    this.promoteToNext(queueId);
  }

  interleaveBySource(): void {
    const pinned = this.queue.filter((q) => q.status === 'loaded' || q.status === 'preloading');
    const pending = this.queue.filter((q) => q.status !== 'loaded' && q.status !== 'preloading');
    const yt = pending.filter((q) => q.track.source !== 'local');
    const local = pending.filter((q) => q.track.source === 'local');
    const zipped: QueueItem[] = [];
    const maxLen = Math.max(yt.length, local.length);
    for (let i = 0; i < maxLen; i += 1) {
      if (yt[i]) zipped.push(yt[i]);
      if (local[i]) zipped.push(local[i]);
    }
    this.queue = [...pinned, ...zipped];
    this.queueVersion += 1;
  }

  remove(queueId: string): void {
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.queueId !== queueId);
    for (const deck of ['A', 'B'] as DeckId[]) {
      if (this.preloadedForDeck[deck] === queueId) {
        delete this.preloadedForDeck[deck];
      }
    }
    if (this.queue.length !== before) {
      this.queueVersion += 1;
    }
  }

  dequeueById(queueId: string): QueueItem | null {
    const found = this.queue.find((q) => q.queueId === queueId) ?? null;
    if (found) {
      this.remove(queueId);
    }
    return found;
  }

  clear(): void {
    const hadItems = this.queue.length > 0;
    this.queue = [];
    this.preloadedForDeck = {};
    this.transitionedForDeck = {};
    this.radioPool = [];
    if (hadItems) this.queueVersion += 1;
  }

  getQueue(): QueueItem[] {
    return this.queue.map((item) => ({ ...item }));
  }

  /**
   * Why a guest's request would repeat a song: it is already in the queue (any upload of
   * it), or it went on a deck less than `windowMs` ago. Null when it is fine to queue.
   */
  requestConflict(
    track: YouTubeTrack,
    nowMs = Date.now(),
    windowMs = REQUEST_REPEAT_WINDOW_MS
  ): 'queued' | 'played' | null {
    const key = looseSongKey(track.title);
    if (this.queue.some((q) => q.track.videoId === track.videoId || (key && looseSongKey(q.track.title) === key))) {
      return 'queued';
    }
    const at = Math.max(
      this.lastPlayedAtById.get(track.videoId) ?? -Infinity,
      key ? (this.lastPlayedAtByKey.get(key) ?? -Infinity) : -Infinity
    );
    return nowMs - at < windowMs ? 'played' : null;
  }

  private recordArtistsPlayed(channel?: string, artists?: string[], nowMs = Date.now()): void {
    if (!channel && !artists?.length) return;
    for (const k of artistsOf({ channel: channel ?? '', artists })) {
      this.lastArtistAt.set(k, nowMs);
    }
  }

  recordPlayed(
    videoId: string,
    title?: string,
    nowMs = Date.now(),
    channel?: string,
    artists?: string[]
  ): void {
    if (videoId) {
      this.lastPlayedAtById.set(videoId, nowMs);
      this.playedVideoIds.add(videoId);
      if (isYouTubeVideoId(videoId)) {
        this.recentSeedIds = [...this.recentSeedIds.filter((id) => id !== videoId), videoId].slice(
          -MAX_RECENT_SEEDS
        );
      }
    }
    if (title) {
      const key = looseSongKey(title);
      if (key) {
        this.lastPlayedAtByKey.set(key, nowMs);
        this.playedSongKeys.add(key);
        if (videoId) this.titleKeys.set(videoId, key);
      }
    }
    this.recordArtistsPlayed(channel, artists, nowMs);
  }

  /** The DJ removed this song from the queue or ejected it: never suggest it again this session. */
  dismissSong(track: YouTubeTrack): void {
    this.dismissedVideoIds.add(track.videoId);
    const key = looseSongKey(track.title);
    if (key) this.dismissedSongKeys.add(key);
    this.radioPool = this.radioPool.filter((t) => !this.isDismissed(t));
  }

  isDismissed(track: YouTubeTrack): boolean {
    if (this.dismissedVideoIds.has(track.videoId)) return true;
    const key = looseSongKey(track.title);
    return key.length > 0 && this.dismissedSongKeys.has(key);
  }

  /** User removal from the queue (as opposed to the engine consuming an item). */
  removeByUser(queueId: string): QueueItem | null {
    const item = this.queue.find((q) => q.queueId === queueId) ?? null;
    if (item) {
      this.dismissSong(item.track);
      this.remove(queueId);
    }
    return item;
  }

  /** Keeps only suggestions that are new: not played, queued, dismissed or a re-upload of those. */
  filterFreshSuggestions(tracks: YouTubeTrack[]): YouTubeTrack[] {
    const seen = new Set<string>();
    return tracks.filter((t) => {
      if (this.isQueuedOrPlayedSong(t)) return false;
      const key = looseSongKey(t.title) || t.videoId;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  getDismissedVideoIds(): string[] {
    return Array.from(this.dismissedVideoIds);
  }

  /** True while the DJ's hand-loaded song waits on this deck (Automix will mix into it). */
  isManualDeck(deck: DeckId): boolean {
    return this.preloadedForDeck[deck] === MANUAL_DECK_CLAIM;
  }

  /**
   * True when `deck` holds a fresh track ready to play next (either manually loaded
   * by the DJ or preloaded from the queue), as opposed to an already-played outgoing track.
   */
  hasReadyNextTrack(deck: DeckId): boolean {
    const claim = this.preloadedForDeck[deck];
    if (!claim) return false;
    if (claim === MANUAL_DECK_CLAIM) return true;
    const item = this.queue.find((q) => q.queueId === claim);
    return Boolean(item && item.status === 'loaded');
  }

  /** Clears a deck's claim without modifying `transitionedForDeck`. */
  clearDeckClaim(deck: DeckId): void {
    delete this.preloadedForDeck[deck];
  }

  /** Consumes a deck's ready-next claim (and removes a preloaded queue item if present). */
  consumeDeckClaim(deck: DeckId): QueueItem | null {
    const claim = this.preloadedForDeck[deck];
    delete this.preloadedForDeck[deck];
    if (!claim || claim === MANUAL_DECK_CLAIM) return null;
    return this.dequeueById(claim);
  }

  /** True when this song (any upload of it) already played this session. */
  wasSongPlayed(track: YouTubeTrack): boolean {
    if (this.playedVideoIds.has(track.videoId)) return true;
    const key = looseSongKey(track.title);
    return key.length > 0 && this.playedSongKeys.has(key);
  }

  /**
   * The DJ loaded `track` onto `deck` by hand. Automix keeps its hands off that deck
   * (it will mix into it instead of overwriting it), a queue item that was preloaded
   * there goes back to waiting, and pending copies of the same song leave the queue.
   */
  claimDeckForManualLoad(deck: DeckId, track: YouTubeTrack): void {
    const previous = this.preloadedForDeck[deck];
    if (previous && previous !== MANUAL_DECK_CLAIM) {
      const item = this.queue.find((q) => q.queueId === previous);
      if (item && item.track.videoId === track.videoId) {
        return; // reloading the very queue item that is already there (e.g. retry)
      }
      if (item) {
        item.status = 'pending';
        item.errorMessage = undefined;
      }
    }
    const key = looseSongKey(track.title);
    const before = this.queue.length;
    this.queue = this.queue.filter(
      (q) =>
        q.status === 'loaded' ||
        q.status === 'preloading' ||
        (q.track.videoId !== track.videoId && (!key || looseSongKey(q.track.title) !== key))
    );
    if (this.queue.length !== before) this.queueVersion += 1;
    this.preloadedForDeck[deck] = MANUAL_DECK_CLAIM;
    this.transitionedForDeck[deck] = false;
  }

  /** The deck was emptied (eject): drop the queue item that sat on it. */
  releaseDeck(deck: DeckId): void {
    const previous = this.preloadedForDeck[deck];
    if (previous && previous !== MANUAL_DECK_CLAIM) {
      const before = this.queue.length;
      this.queue = this.queue.filter((q) => q.queueId !== previous);
      if (this.queue.length !== before) this.queueVersion += 1;
    }
    delete this.preloadedForDeck[deck];
    this.transitionedForDeck[deck] = false;
  }

  /** Drops cached radio suggestions so the next fetch reflects fresh feedback. */
  invalidateRadioPool(): void {
    this.radioPool = [];
    this.radioSeedVideoId = null;
    this.lastRadioFetchMs = -Infinity;
    this.radioMissCount = 0;
  }

  /**
   * Seeds to ask the radio with, best first: the song on air, the other deck, then the
   * songs that played before. Local files cannot seed YouTube, so they are skipped.
   */
  radioSeedCandidates(context: Pick<AutomixTickContext, 'activeVideoId' | 'otherDeckVideoId'>): string[] {
    const ordered = [context.activeVideoId, context.otherDeckVideoId, ...[...this.recentSeedIds].reverse()];
    const out: string[] = [];
    for (const id of ordered) {
      if (isYouTubeVideoId(id) && !out.includes(id) && !this.dismissedVideoIds.has(id)) out.push(id);
    }
    return out;
  }

  /**
   * Queue items that say they sit on a deck but no deck claims them any more (the DJ mixed
   * by hand, or the deck was reloaded) already played: drop them so the queue view moves on.
   * Pending copies of the song on air leave too.
   */
  pruneStale(activeVideoId: string | null): boolean {
    const claimed = new Set(Object.values(this.preloadedForDeck));
    const before = this.queue.length;
    const activeKey = activeVideoId ? this.titleKeyOf(activeVideoId) : '';
    this.queue = this.queue.filter((q) => {
      if ((q.status === 'loaded' || q.status === 'preloading') && !claimed.has(q.queueId)) return false;
      if (activeVideoId && q.status !== 'loaded' && q.status !== 'preloading') {
        if (q.track.videoId === activeVideoId) return false;
        if (activeKey && looseSongKey(q.track.title) === activeKey) return false;
      }
      return true;
    });
    if (this.queue.length !== before) {
      this.queueVersion += 1;
      return true;
    }
    return false;
  }

  /** Song key of every track that was loaded, to match re-uploads of the song on air. */
  private readonly titleKeys = new Map<string, string>();

  private titleKeyOf(videoId: string): string {
    return this.titleKeys.get(videoId) ?? '';
  }

  markDeckChanged(deck: DeckId): void {
    delete this.preloadedForDeck[deck];
    this.transitionedForDeck[deck] = false;
  }

  private collectExcludeIds(context: AutomixTickContext): Set<string> {
    const excluded = new Set<string>([...this.playedVideoIds, ...this.dismissedVideoIds]);
    if (context.activeVideoId) excluded.add(context.activeVideoId);
    if (context.otherDeckVideoId) excluded.add(context.otherDeckVideoId);
    for (const item of this.queue) {
      excluded.add(item.track.videoId);
    }
    return excluded;
  }

  /** What is sent to the recommender: YouTube ids only, newest last, capped. */
  private excludeIdsForRequest(excluded: Set<string>): string[] {
    return Array.from(excluded).filter(isYouTubeVideoId).slice(-MAX_EXCLUDE_IDS);
  }

  private noteOnAir(
    context: AutomixTickContext,
    pulsoEnabled: boolean,
    energyProfile: EnergyProfile,
    tandaSize: TandaSize,
    nowMs: number
  ): void {
    const id = context.activeVideoId;
    if (!id || !context.activeTitle || this.recentOnAir[this.recentOnAir.length - 1]?.videoId === id) return;
    const before = currentRun(this.recentOnAir).genre;
    const genre = genreOf({ title: context.activeTitle, channel: context.activeChannel ?? '' }, 'otros');
    this.recordArtistsPlayed(context.activeChannel, undefined, nowMs);
    this.forcedTurn = false;
    this.recentOnAir = [
      ...this.recentOnAir,
      { videoId: id, title: context.activeTitle, channel: context.activeChannel ?? '', genre, playedAtMs: nowMs }
    ].slice(-MAX_ON_AIR);
    if (pulsoEnabled) {
      if (genre !== before) {
        this.runTarget = drawTandaTarget(this.random, tandaSize);
        this.activeTandaSize = tandaSize;
      }
      const effectiveProfile = this.activeScheduleSlot?.energyProfile ?? energyProfile;
      this.nextGenreHint = this.activeScheduleSlot
        ? chooseScheduledNextGenre(
            this.activeScheduleSlot,
            genre,
            this.recentOnAir.map((r) => r.genre),
            this.random
          )
        : chooseNextGenreHint(
            genre,
            effectiveProfile,
            new Date(nowMs).getHours(),
            this.random
          );
    } else if (genre !== before) {
      this.runTarget = 4 + Math.floor(this.random() * 3);
    }
  }

  private async loadInsights(
    callbacks: AutomixCallbacks,
    nowMs: number,
    pulsoEnabled: boolean
  ): Promise<AutomixInsights | null> {
    if (!callbacks.getAutomixInsights) return null;
    const ttl = pulsoEnabled ? PULSO_INSIGHTS_TTL_MS : INSIGHTS_TTL_MS;
    if (nowMs - this.insightsAtMs < ttl) return this.insights;
    this.insightsAtMs = nowMs;
    try {
      this.insights = await withTimeout(callbacks.getAutomixInsights(), 5000, 'Automix insights');
    } catch {
      /* keep the previous insights */
    }
    return this.insights;
  }

  private async ensureRadioSuggestionQueued(
    context: AutomixTickContext,
    options: AutomixOptions,
    callbacks: AutomixCallbacks,
    nowMs: number
  ): Promise<void> {
    if (!callbacks.fetchSuggestedTracks) return;
    const seeds = this.radioSeedCandidates(context);
    if (seeds.length === 0) return;
    const pulsoEnabled = Boolean(options.pulsoEnabled);
    const energyProfile: EnergyProfile = options.energyProfile ?? 'auto';
    const smart = Boolean(callbacks.getAutomixInsights);
    const insights = smart ? await this.loadInsights(callbacks, nowMs, pulsoEnabled) : null;
    const excluded = this.collectExcludeIds(context);
    const isFresh = (t: YouTubeTrack): boolean => !excluded.has(t.videoId) && !this.isQueuedOrPlayedSong(t);

    this.radioPool = this.radioPool.filter(isFresh);

    if (this.radioPool.length === 0) {
      if (nowMs - this.lastRadioFetchMs < RADIO_RETRY_COOLDOWN_MS) return;
      if (callbacks.isOffline?.()) return;
      this.lastRadioFetchMs = nowMs;
      // Same seed while it keeps giving songs; rotate to the next one each time it runs dry.
      let seed = seeds[this.radioMissCount % seeds.length];
      if (smart && this.radioMissCount === 0) {
        const weighted = buildMomentSeeds({
          current: context.activeVideoId,
          recent: this.recentOnAir,
          slot: insights?.slotTracks ?? []
        }).filter((w) => !this.dismissedVideoIds.has(w.videoId));
        seed = pickSeed(weighted, this.random)?.videoId ?? seed;
      }
      this.radioSeedVideoId = seed;
      let fetched: YouTubeTrack[] = [];
      try {
        fetched = await withTimeout(
          callbacks.fetchSuggestedTracks(seed, this.excludeIdsForRequest(excluded)),
          FETCH_TIMEOUT_MS,
          'Radio YT'
        );
      } catch {
        fetched = [];
      }
      const seen = new Set<string>();
      this.radioPool = fetched.filter((t) => {
        if (!isFresh(t) || !isIndividualSong(t) || (smart && !passesQuality(t))) return false;
        const key = looseSongKey(t.title) || t.videoId;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      if (this.radioPool.length === 0) {
        this.radioMissCount += 1;
        // Try the next seed right away on the next tick instead of waiting the full cooldown.
        if (this.radioMissCount % seeds.length !== 0) this.lastRadioFetchMs = -Infinity;
        else callbacks.onRadioEmpty?.();
        return;
      }
      this.radioMissCount = 0;
    }

    let nextSuggested: YouTubeTrack | undefined;
    if (smart) {
      const effectiveProfile = this.activeScheduleSlot?.energyProfile ?? energyProfile;
      const base = {
        recent: this.recentOnAir,
        runTarget: this.runTarget,
        lastPlayedAt: this.lastPlayedAtById,
        insights,
        now: nowMs,
        pulsoEnabled,
        ...(pulsoEnabled
          ? {
              energyProfile: effectiveProfile,
              targetNextGenre: this.nextGenreHint,
              lastArtistAt: this.lastArtistAt,
              allowedGenres: this.activeScheduleSlot?.genres ?? null,
              activeBpm: context.activeBpm ?? null,
              activeMusicalKey: context.activeMusicalKey ?? null
            }
          : {})
      };
      let best = pickBest(base, this.radioPool, this.random) ?? pickBest({ ...base, relaxRun: true }, this.radioPool, this.random);
      if (
        !best &&
        pulsoEnabled &&
        callbacks.searchGenreTracks &&
        nowMs - this.lastGenreSearchMs >= 10_000
      ) {
        const targetGenre: Genre | null = this.activeScheduleSlot
          ? this.nextGenreHint && this.activeScheduleSlot.genres.includes(this.nextGenreHint)
            ? this.nextGenreHint
            : (this.activeScheduleSlot.genres[0] ?? null)
          : this.nextGenreHint;
        if (targetGenre && targetGenre !== 'otros') {
          this.lastGenreSearchMs = nowMs;
          let genreTracks: YouTubeTrack[] = [];
          try {
            genreTracks = await withTimeout(
              callbacks.searchGenreTracks(targetGenre, this.excludeIdsForRequest(excluded)),
              FETCH_TIMEOUT_MS,
              'Búsqueda género Pulso'
            );
          } catch {
            genreTracks = [];
          }
          const existingKeys = new Set(
            this.radioPool.map((t) => looseSongKey(t.title) || t.videoId)
          );
          for (const t of genreTracks) {
            if (!isFresh(t) || !isIndividualSong(t) || !passesQuality(t)) continue;
            const k = looseSongKey(t.title) || t.videoId;
            if (existingKeys.has(k)) continue;
            existingKeys.add(k);
            this.radioPool.push(t);
          }
          best = pickBest(base, this.radioPool, this.random) ?? pickBest({ ...base, relaxRun: true }, this.radioPool, this.random);
        }
      }
      const cycleDone = (this.radioMissCount + 1) % seeds.length === 0;
      // every seed gave nothing that fits: take the best of this pool without the run and artist-gap rules
      if (!best && cycleDone) {
        best =
          pickBest({ ...base, relaxRun: true, relaxArtist: true }, this.radioPool, this.random) ??
          pickBest({ ...base, relaxRun: true, relaxArtist: true, relaxSchedule: true }, this.radioPool, this.random);
      }
      if (!best) {
        // Nothing fits the genre steps right now: ask the radio again with another seed.
        this.radioPool = [];
        this.radioMissCount += 1;
        if (!cycleDone) this.lastRadioFetchMs = -Infinity;
        else {
          // full seed cycle with nothing: wait the cooldown before asking again
          this.lastRadioFetchMs = nowMs;
          callbacks.onRadioEmpty?.();
        }
        return;
      }
      this.radioPool = this.radioPool.filter((t) => t.videoId !== best.track.videoId);
      // Marks it as an Automix suggestion: skipped in the first 30 s counts against it, played through counts for it.
      nextSuggested = { ...best.track, recommendReason: best.track.recommendReason ?? 'Sugerida por la radio' };
    } else {
      nextSuggested = this.radioPool.shift();
    }
    if (nextSuggested) {
      this.enqueue(nextSuggested, 'youtube-radio');
      callbacks.onRadioQueued?.(nextSuggested);
    }
  }

  private playsOffline(track: YouTubeTrack, callbacks: AutomixCallbacks): boolean {
    return track.source === 'local' || Boolean(callbacks.canPlayOffline?.(track));
  }

  /**
   * Queues the most similar backup song (local library, or cached YouTube songs) ahead of
   * anything still waiting, and returns it; null when there is nothing left to play.
   */
  queueFallback(
    context: AutomixTickContext,
    callbacks: AutomixCallbacks,
    reason: FallbackReason,
    offlineOnly = true,
    localOnly = false
  ): QueueItem | null {
    const pool = (callbacks.getFallbackTracks?.() ?? []).filter((t) =>
      localOnly ? t.source === 'local' : !offlineOnly || this.playsOffline(t, callbacks)
    );
    if (pool.length === 0) return null;
    const excluded = this.collectExcludeIds(context);
    const onAir = new Set([context.activeVideoId, context.otherDeckVideoId]);
    const seed = context.activeTitle ? { title: context.activeTitle, channel: context.activeChannel ?? '' } : null;
    let pick = pickSimilarTrack(
      seed,
      pool,
      (t) => onAir.has(t.videoId) || excluded.has(t.videoId) || this.isQueuedOrPlayedSong(t),
      this.random
    );
    if (!pick) {
      // Everything already played tonight: repeat the oldest rather than going silent.
      pick = pickSimilarTrack(seed, pool, (t) => onAir.has(t.videoId) || this.isDismissed(t), this.random);
    }
    if (!pick) return null;
    const item = this.enqueue(pick, pick.source === 'local' ? 'local' : 'user');
    // Play it before songs that are waiting for the internet.
    this.queue = [item, ...this.queue.filter((q) => q.queueId !== item.queueId)];
    callbacks.onFallbackQueued?.(pick, reason);
    return item;
  }

  /** Fills an empty queue according to the Automix source mode. */
  private async ensureAutoSuggestionQueued(
    context: AutomixTickContext,
    options: AutomixOptions,
    callbacks: AutomixCallbacks,
    nowMs: number
  ): Promise<void> {
    const mode = options.sourceMode ?? 'youtube';
    const offline = callbacks.isOffline?.() ?? false;
    if (mode === 'local') {
      this.queueFallback(context, callbacks, 'local-mode', true, true);
      return;
    }
    if (offline) {
      this.queueFallback(context, callbacks, 'offline');
      return;
    }
    if (mode === 'autopilot' && this.autopilotNext === 'local') {
      this.autopilotNext = 'youtube';
      if (this.queueFallback(context, callbacks, 'autopilot', true, true)) return;
    } else if (mode === 'autopilot') {
      this.autopilotNext = 'local';
    }
    const before = this.queue.length;
    await this.ensureRadioSuggestionQueued(context, options, callbacks, nowMs);
    if (this.queue.length === before && mode === 'autopilot') {
      this.queueFallback(context, callbacks, 'autopilot', true, true);
    }
  }

  private isQueuedOrPlayedSong(track: YouTubeTrack): boolean {
    if (this.wasSongPlayed(track) || this.isDismissed(track)) return true;
    const key = looseSongKey(track.title);
    return key.length > 0 && this.queue.some((q) => looseSongKey(q.track.title) === key);
  }

  async tick(
    context: AutomixTickContext,
    options: AutomixOptions,
    callbacks: AutomixCallbacks,
    nowMs = Date.now()
  ): Promise<void> {
    if (!options.enabled || this.tickLocked || context.isTransitioning) {
      return;
    }
    if (!context.isActivePlaying && !context.isActiveEnded) {
      return;
    }

    const pulsoEnabled = Boolean(options.pulsoEnabled);
    const energyProfile: EnergyProfile = options.energyProfile ?? 'auto';
    const tandaSize: TandaSize = options.tandaSize ?? 'standard';
    this.activeScheduleSlot = pulsoEnabled
      ? getActiveScheduleSlot(options.scheduleSlots ?? [], nowMs)
      : null;
    if (pulsoEnabled && !this.pulsoActive) {
      this.runTarget = drawTandaTarget(this.random, tandaSize);
      this.activeTandaSize = tandaSize;
    } else if (!pulsoEnabled && this.pulsoActive) {
      this.runTarget = 4 + Math.floor(this.random() * 3);
      this.activeTandaSize = 'standard';
      this.nextGenreHint = null;
      this.activeScheduleSlot = null;
      this.pendingOutro = false;
    }
    this.pulsoActive = pulsoEnabled;
    this.energyProfile = energyProfile;
    if (pulsoEnabled) {
      if (context.forceOutro === true) this.pendingOutro = true;
      else if (context.forceOutro === false) this.pendingOutro = false;
    } else {
      this.pendingOutro = false;
    }

    const { activeDeck, remainingSec } = context;
    const inactiveDeck: DeckId = activeDeck === 'A' ? 'B' : 'A';
    this.tickLocked = true;

    try {
      if (context.activeVideoId) {
        this.playedVideoIds.add(context.activeVideoId);
      }
      this.noteOnAir(context, pulsoEnabled, energyProfile, tandaSize, nowMs);
      // The deck on air can never be "the next one": forget stale claims on it, and any queue
      // item that was sitting there is now playing (the DJ may have mixed into it by hand).
      if (this.lastActiveDeck !== activeDeck) {
        // A deck that just came on air (Automix or the DJ's fader) is ready to mix out again.
        this.transitionedForDeck[activeDeck] = false;
        this.lastActiveDeck = activeDeck;
      }
      const onAirClaim = this.preloadedForDeck[activeDeck];
      delete this.preloadedForDeck[activeDeck];
      if (onAirClaim && onAirClaim !== MANUAL_DECK_CLAIM) {
        const before = this.queue.length;
        this.queue = this.queue.filter((q) => q.queueId !== onAirClaim);
        if (this.queue.length !== before) this.queueVersion += 1;
      }
      this.pruneStale(context.activeVideoId);

      const staticPlannedSec =
        typeof options.plannedTransitionSec === 'number' && Number.isFinite(options.plannedTransitionSec) && options.plannedTransitionSec > 0
          ? options.plannedTransitionSec
          : 0;
      const mode = options.preloadMode ?? 'immediate';
      const baseLeadSec =
        mode === '90s' ? 90 : mode === '60s' ? 60 : mode === '30s' ? 30 : options.preloadLeadSec;
      const leadSec = Math.max(baseLeadSec, staticPlannedSec > 0 ? staticPlannedSec + 5 : 0);
      const shouldPreloadNow =
        context.isActiveEnded ||
        Boolean(pulsoEnabled && (context.forceOutro || this.pendingOutro)) ||
        remainingSec <= leadSec ||
        (mode === 'immediate' && (context.elapsedSec ?? 0) >= 4);

      // 1. Preload next valid track early so slow internet connections finish buffering before outro
      if (shouldPreloadNow && !this.preloadedForDeck[inactiveDeck]) {
        let safetyIterations = 0;
        while (safetyIterations < 6) {
          safetyIterations += 1;
          const offline = callbacks.isOffline?.() ?? false;
          const deferQrForTanda =
            pulsoEnabled &&
            !options.onlyRequests &&
            options.qrPriority !== 'urgent' &&
            shouldHoldCurrentGenre(this.recentOnAir, this.runTarget, false);
          const findPlayable = (allowDeferredQr = false): QueueItem | undefined =>
            this.queue.find(
              (q) =>
                q.status === 'pending' &&
                (!options.onlyRequests || q.source === 'request') &&
                (!deferQrForTanda || allowDeferredQr || q.source !== 'request' || Boolean(q.request?.urgent)) &&
                (!offline || this.playsOffline(q.track, callbacks))
            );
          let nextPending = findPlayable(false);

          if (!nextPending && options.autoRadioEnabled && !options.onlyRequests) {
            await this.ensureAutoSuggestionQueued(context, options, callbacks, nowMs);
            nextPending = findPlayable(false);
          }

          // Never let the music stop: offline with only YouTube songs waiting, or nothing left
          // as the song ends -> play a deferred QR request or a backup song from the library (or cache).
          const songEnding =
            context.isActiveEnded || remainingSec <= Math.max(options.outroTriggerSec, staticPlannedSec) + 20;
          const waitingOnInternet = offline && this.queue.some((q) => q.status === 'pending');
          if (!nextPending && deferQrForTanda) {
            nextPending = findPlayable(true);
          }
          if (!nextPending && !options.onlyRequests && (waitingOnInternet || songEnding)) {
            nextPending =
              this.queueFallback(context, callbacks, waitingOnInternet ? 'offline' : 'empty', offline) ?? undefined;
          }

          if (!nextPending) break;

          if (nextPending.source === 'youtube-radio' && this.wasSongPlayed(nextPending.track)) {
            const before = this.queue.length;
            this.queue = this.queue.filter((q) => q.queueId !== nextPending?.queueId);
            if (this.queue.length !== before) this.queueVersion += 1;
            continue;
          }

          nextPending.status = 'preloading';
          try {
            await withTimeout(callbacks.loadDeck(inactiveDeck, nextPending.track), LOAD_TIMEOUT_MS, 'Carga');
            if (this.preloadedForDeck[inactiveDeck] === MANUAL_DECK_CLAIM) {
              nextPending.status = 'pending';
              break;
            }
            nextPending.status = 'loaded';
            this.preloadedForDeck[inactiveDeck] = nextPending.queueId;
            break;
          } catch (err) {
            if (isSuperseded(err)) {
              // The DJ loaded something else on that deck meanwhile: keep this song waiting.
              nextPending.status = 'pending';
              break;
            }
            if (callbacks.isOffline?.()) {
              // No internet: the song is not at fault. Keep it and retry when the link is back.
              nextPending.status = 'pending';
              break;
            }
            const reason = err instanceof Error ? err.message : String(err);
            nextPending.status = 'failed';
            nextPending.errorMessage = reason;
            this.recordPlayed(nextPending.track.videoId);
            callbacks.onTrackSkipped({ ...nextPending }, reason);
          }
        }
      }

      // 2. Trigger crossfade transition when within effectiveOutroTriggerSec, track ended, or Pulso Smart Outro
      const loadedQueueId = this.preloadedForDeck[inactiveDeck];
      const loadedItem = loadedQueueId ? this.queue.find((q) => q.queueId === loadedQueueId) : undefined;
      let plannedSec = staticPlannedSec;
      if (pulsoEnabled && loadedQueueId && callbacks.planTransitionSec) {
        const dynamicPlanned = callbacks.planTransitionSec(activeDeck, inactiveDeck, loadedItem?.track);
        if (typeof dynamicPlanned === 'number' && Number.isFinite(dynamicPlanned) && dynamicPlanned > 0) {
          plannedSec = Math.max(plannedSec, dynamicPlanned);
        }
      }
      const effectiveOutroTriggerSec = Math.max(options.outroTriggerSec, plannedSec);
      const transitionDurationSec =
        pulsoEnabled && plannedSec > 0 ? plannedSec : options.crossfadeDurationSec;

      if (
        loadedQueueId &&
        (remainingSec <= effectiveOutroTriggerSec ||
          context.isActiveEnded ||
          Boolean(pulsoEnabled && (context.forceOutro || this.pendingOutro))) &&
        !this.transitionedForDeck[activeDeck]
      ) {
        if (loadedItem) {
          this.recordPlayed(
            loadedItem.track.videoId,
            loadedItem.track.title,
            nowMs,
            loadedItem.track.channel,
            loadedItem.track.artists
          );
        }
        this.transitionedForDeck[activeDeck] = true;
        let started = true;
        try {
          await withTimeout(
            callbacks.startTransition(activeDeck, inactiveDeck, transitionDurationSec, options.fadeType),
            transitionDurationSec * 1000 + 15_000,
            'Transición'
          );
        } catch {
          // A hung transition must not freeze Automix: try again on the next tick.
          started = false;
        }
        if (!started) {
          this.transitionedForDeck[activeDeck] = false;
          return;
        }
        this.clearPendingOutro();
        callbacks.onTransitionStarted?.(activeDeck, inactiveDeck);
        const before = this.queue.length;
        this.queue = this.queue.filter((q) => q.queueId !== loadedQueueId);
        if (this.queue.length !== before) this.queueVersion += 1;
        delete this.preloadedForDeck[inactiveDeck];
        this.transitionedForDeck[inactiveDeck] = false;
      }
    } finally {
      this.tickLocked = false;
    }
  }
}
