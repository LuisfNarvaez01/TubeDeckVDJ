import type { DeckId, StreamMode, VideoQualityPreference, VideoQualityTier } from '../../shared/types';

export interface DeckMediaElements {
  audioSourceEl: HTMLMediaElement;
  videoEl: HTMLVideoElement;
}

export interface LoadDeckStreamParams {
  mode: StreamMode;
  muxedUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  videoQualityUrls?: Partial<Record<VideoQualityTier, string>>;
  preferredQuality?: VideoQualityPreference;
  mediaKind?: 'video' | 'audio';
  loadTimeoutMs?: number;
  onQualityDowngraded?: (quality: VideoQualityTier, reason: string) => void;
  onMuxedFallback?: (reason: string) => void;
  onSyncDegraded?: (reason: 'downgraded' | 'hide-video', detail: string) => void;
}

const SOFT_DRIFT_DEADBAND_SEC = 0.06;
const HARD_DRIFT_THRESHOLD_SEC = 0.65;
const HARD_DRIFT_COOLDOWN_MS = 2500;
const STALL_DETECTION_MS = 2500;
const TIER_ORDER_DESC: VideoQualityTier[] = ['1080p', '720p', '480p', '360p'];

function clampRate(rate: number): number {
  return Math.min(2.0, Math.max(0.25, rate));
}

function waitForCanPlay(el: HTMLMediaElement, timeoutMs = 4500): Promise<void> {
  if (!el.src || el.readyState >= 3) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      el.removeEventListener('canplay', onReady);
      el.removeEventListener('error', onReady);
      clearTimeout(timer);
      resolve();
    };
    const onReady = () => finish();
    const timer = setTimeout(finish, timeoutMs);
    el.addEventListener('canplay', onReady, { once: true });
    el.addEventListener('error', onReady, { once: true });
  });
}

/** True once the element knows the duration (metadata) and has not failed. */
export function hasMediaData(el: HTMLMediaElement): boolean {
  return Boolean(el.src) && !el.error && el.readyState >= 1 && Number.isFinite(el.duration) && el.duration > 0;
}

/** Waits until the element has metadata, fails, or the time runs out. */
export function waitForMediaData(el: HTMLMediaElement, timeoutMs: number): Promise<boolean> {
  if (hasMediaData(el)) return Promise.resolve(true);
  if (!el.src || el.error) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const finish = (): void => {
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('durationchange', onMeta);
      el.removeEventListener('error', onError);
      clearTimeout(timer);
      resolve(hasMediaData(el));
    };
    const onMeta = (): void => {
      if (hasMediaData(el)) finish();
    };
    const onError = (): void => finish();
    const timer = setTimeout(finish, timeoutMs);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('durationchange', onMeta);
    el.addEventListener('error', onError, { once: true });
  });
}

function setElementPreservesPitch(el: HTMLMediaElement, enabled: boolean): void {
  const target = el as HTMLMediaElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  target.preservesPitch = enabled;
  target.mozPreservesPitch = enabled;
  target.webkitPreservesPitch = enabled;
}

function pickInitialVideoVariant(
  pref: VideoQualityPreference,
  variants?: Partial<Record<VideoQualityTier, string>>,
  fallbackUrl?: string
): { tier: VideoQualityTier | null; url: string } {
  const candidatesByPref: Record<VideoQualityPreference, VideoQualityTier[]> = {
    auto: ['720p', '480p', '360p', '1080p'],
    '1080p': ['1080p', '720p', '480p', '360p'],
    '720p': ['720p', '480p', '360p', '1080p'],
    '480p': ['480p', '360p', '720p', '1080p'],
    '360p': ['360p', '480p', '720p', '1080p']
  };

  if (variants) {
    for (const tier of candidatesByPref[pref]) {
      const url = variants[tier];
      if (url) return { tier, url };
    }
  }
  return { tier: pref === 'auto' ? '720p' : pref, url: fallbackUrl ?? '' };
}

export class DualDeckMediaSync {
  readonly deckId: DeckId;
  private readonly audioEl: HTMLAudioElement;
  private readonly videoEl: HTMLVideoElement;
  private mode: StreamMode = 'muxed';
  private mediaKind: 'video' | 'audio' = 'video';
  private preferredQuality: VideoQualityPreference = 'auto';
  private activeQuality: VideoQualityTier | null = null;
  private videoQualityUrls: Partial<Record<VideoQualityTier, string>> = {};
  private muxedFallbackUrl: string | null = null;
  private canPlayTimeoutMs = 4500;
  private onQualityDowngraded?: (quality: VideoQualityTier, reason: string) => void;
  private onMuxedFallback?: (reason: string) => void;
  private onSyncDegraded?: (reason: 'downgraded' | 'hide-video', detail: string) => void;

  private basePlaybackRate = 1;
  private tempBendMultiplier = 1;
  private keyLock = true;
  private lastDriftCorrectionMs = -Infinity;

  private lastHealthAudioTime = 0;
  private lastHealthVideoTime = 0;
  private stallStartedMs: number | null = null;
  private lagStartedMs: number | null = null;
  private stallRecoveryCount = 0;
  private hasDowngraded = false;
  private videoHidden = false;
  private hasPlayedCurrentTrack = false;
  private disposed = false;

  constructor(
    deckId: DeckId,
    elements?: { audioEl?: HTMLAudioElement; videoEl?: HTMLVideoElement }
  ) {
    this.deckId = deckId;
    this.audioEl = elements?.audioEl ?? document.createElement('audio');
    this.videoEl = elements?.videoEl ?? document.createElement('video');

    this.audioEl.crossOrigin = 'anonymous';
    this.audioEl.preload = 'auto';

    this.videoEl.crossOrigin = 'anonymous';
    this.videoEl.preload = 'auto';
    this.videoEl.playsInline = true;
  }

  getMode(): StreamMode {
    return this.mode;
  }

  getMediaKind(): 'video' | 'audio' {
    return this.mediaKind;
  }

  getActiveQuality(): VideoQualityTier | null {
    return this.activeQuality;
  }

  isVideoHidden(): boolean {
    return this.videoHidden;
  }

  getAudioElement(): HTMLMediaElement {
    if (this.mediaKind === 'audio' || this.mode === 'dash-split') {
      return this.audioEl;
    }
    return this.videoEl;
  }

  getAllMediaElements(): [HTMLAudioElement, HTMLVideoElement] {
    return [this.audioEl, this.videoEl];
  }

  getVideoElement(): HTMLVideoElement {
    return this.videoEl;
  }

  private resetHealthTracker(): void {
    this.lastHealthAudioTime = 0;
    this.lastHealthVideoTime = 0;
    this.stallStartedMs = null;
    this.lagStartedMs = null;
    this.stallRecoveryCount = 0;
  }

  /** Switches from dash-split to muxed strictly before audio starts playing. */
  private async switchToMuxedBeforePlay(reason: string): Promise<void> {
    if (
      this.hasPlayedCurrentTrack ||
      !this.audioEl.paused ||
      !this.videoEl.paused ||
      this.mode !== 'dash-split' ||
      this.mediaKind !== 'video' ||
      !this.muxedFallbackUrl
    ) {
      return;
    }
    this.mode = 'muxed';
    this.activeQuality = null;
    this.audioEl.src = '';
    this.videoEl.crossOrigin = 'anonymous';
    this.videoEl.muted = false;
    this.videoEl.src = this.muxedFallbackUrl;
    this.videoEl.currentTime = 0;
    this.videoEl.load();
    this.applyEffectivePlaybackRate();
    this.applyPreservesPitch();
    await waitForCanPlay(this.videoEl, this.canPlayTimeoutMs);
    this.onMuxedFallback?.(reason);
  }

  async load(params: LoadDeckStreamParams): Promise<DeckMediaElements> {
    if (this.disposed) {
      throw new Error(`DualDeckMediaSync(${this.deckId}) has been disposed`);
    }

    this.pause();
    this.resetHealthTracker();
    this.hasDowngraded = false;
    this.videoHidden = false;
    this.hasPlayedCurrentTrack = false;
    this.mode = params.mode;
    this.mediaKind = params.mediaKind ?? 'video';
    this.preferredQuality = params.preferredQuality ?? this.preferredQuality;
    this.videoQualityUrls = params.videoQualityUrls ? { ...params.videoQualityUrls } : {};
    this.muxedFallbackUrl = params.muxedUrl ?? null;
    this.canPlayTimeoutMs = params.loadTimeoutMs ?? 4500;
    this.onQualityDowngraded = params.onQualityDowngraded;
    this.onMuxedFallback = params.onMuxedFallback;
    this.onSyncDegraded = params.onSyncDegraded;

    if (this.mediaKind === 'audio') {
      const audioSrc = params.audioUrl ?? params.muxedUrl;
      if (!audioSrc) {
        throw new Error('audio mediaKind requires audioUrl or muxedUrl');
      }
      this.activeQuality = null;
      this.videoEl.src = '';
      this.audioEl.crossOrigin = 'anonymous';
      this.audioEl.muted = false;
      this.audioEl.src = audioSrc;
      this.audioEl.currentTime = 0;
      this.audioEl.load();
      await waitForCanPlay(this.audioEl, this.canPlayTimeoutMs);
    } else if (params.mode === 'dash-split') {
      if (!params.videoUrl || !params.audioUrl) {
        throw new Error('dash-split mode requires both videoUrl and audioUrl');
      }
      const picked = pickInitialVideoVariant(
        this.preferredQuality,
        this.videoQualityUrls,
        params.videoUrl
      );
      this.activeQuality = picked.tier;
      this.audioEl.crossOrigin = 'anonymous';
      this.videoEl.crossOrigin = 'anonymous';
      this.audioEl.muted = false;
      this.videoEl.muted = true;
      this.audioEl.src = params.audioUrl;
      this.videoEl.src = picked.url || params.videoUrl;
      this.audioEl.currentTime = 0;
      this.videoEl.currentTime = 0;
      this.audioEl.load();
      this.videoEl.load();
      await Promise.all([
        waitForCanPlay(this.audioEl, this.canPlayTimeoutMs),
        waitForCanPlay(this.videoEl, this.canPlayTimeoutMs)
      ]);
      if (this.muxedFallbackUrl && (this.videoEl.readyState < 2 || Boolean(this.videoEl.error))) {
        await this.switchToMuxedBeforePlay(
          'Video DASH no respondió al cargar; usando respaldo entrelazado'
        );
      }
    } else {
      if (!params.muxedUrl) {
        throw new Error('muxed mode requires muxedUrl');
      }
      this.activeQuality = null;
      this.audioEl.src = '';
      this.videoEl.crossOrigin = 'anonymous';
      this.videoEl.muted = false;
      this.videoEl.src = params.muxedUrl;
      this.videoEl.currentTime = 0;
      this.videoEl.load();
      await waitForCanPlay(this.videoEl, this.canPlayTimeoutMs);
    }

    this.applyEffectivePlaybackRate();
    this.applyPreservesPitch();
    return {
      audioSourceEl: this.getAudioElement(),
      videoEl: this.videoEl
    };
  }

  /** The element that carries the sound of the loaded stream. */
  private primaryElement(): HTMLMediaElement {
    if (this.mediaKind === 'audio' || this.mode === 'dash-split') return this.audioEl;
    return this.videoEl;
  }

  /**
   * After load(): true when the stream really delivered data. A load can "finish" on the
   * canplay timeout with nothing received, which left the deck at 00:00.
   */
  async waitUntilReady(timeoutMs: number): Promise<boolean> {
    const ready = await waitForMediaData(this.primaryElement(), timeoutMs);
    if (
      this.mode === 'dash-split' &&
      this.mediaKind === 'video' &&
      !this.hasPlayedCurrentTrack &&
      this.audioEl.paused &&
      this.videoEl.paused &&
      this.muxedFallbackUrl &&
      (this.videoEl.readyState < 2 || Boolean(this.videoEl.error) || !ready)
    ) {
      await this.switchToMuxedBeforePlay(
        'Video DASH lento al preparar; usando respaldo entrelazado'
      );
      return waitForMediaData(this.primaryElement(), Math.max(2000, Math.floor(timeoutMs / 2)));
    }
    return ready;
  }

  setPreferredQuality(pref: VideoQualityPreference): VideoQualityTier | null {
    this.preferredQuality = pref;
    if (this.mode !== 'dash-split' || this.mediaKind !== 'video') {
      return this.activeQuality;
    }
    const picked = pickInitialVideoVariant(pref, this.videoQualityUrls);
    if (picked.url && picked.tier && picked.tier !== this.activeQuality) {
      this.hotSwapVideoQuality(picked.tier, picked.url);
    }
    return this.activeQuality;
  }

  private hotSwapVideoQuality(nextTier: VideoQualityTier, url: string): void {
    const wasPlaying = !this.audioEl.paused;
    const syncTime = this.audioEl.currentTime || 0;
    this.activeQuality = nextTier;
    this.videoEl.src = url;
    this.videoEl.currentTime = syncTime;
    this.videoEl.load();
    this.applyEffectivePlaybackRate();
    this.applyPreservesPitch();
    this.resetHealthTracker();
    if (wasPlaying) {
      void Promise.resolve(this.videoEl.play?.()).catch(() => {});
    }
  }

  async play(): Promise<void> {
    this.hasPlayedCurrentTrack = true;
    this.applyEffectivePlaybackRate();
    this.applyPreservesPitch();
    if (this.mediaKind === 'audio') {
      await this.audioEl.play();
      return;
    }
    if (this.mode === 'dash-split') {
      if (this.videoHidden) {
        await this.audioEl.play();
        return;
      }
      if (Math.abs(this.videoEl.currentTime - this.audioEl.currentTime) > 0.15) {
        this.videoEl.currentTime = this.audioEl.currentTime;
      }
      await Promise.all([this.audioEl.play(), this.videoEl.play()]);
      return;
    }
    await this.videoEl.play();
  }

  pause(): void {
    this.audioEl.pause();
    this.videoEl.pause();
  }

  async seek(timeSec: number): Promise<void> {
    const safeTime = Math.max(0, timeSec);
    if (this.mediaKind === 'audio') {
      this.audioEl.currentTime = safeTime;
      await waitForCanPlay(this.audioEl, 1500);
      return;
    }
    if (this.mode === 'dash-split') {
      if (this.videoHidden) {
        this.audioEl.currentTime = safeTime;
        await waitForCanPlay(this.audioEl, 1500);
        return;
      }
      const wasPlaying = !this.audioEl.paused;
      if (wasPlaying) {
        this.pause();
      }
      this.audioEl.currentTime = safeTime;
      this.videoEl.currentTime = safeTime;
      this.resetHealthTracker();
      await Promise.all([waitForCanPlay(this.audioEl, 1500), waitForCanPlay(this.videoEl, 1500)]);
      if (wasPlaying) {
        await this.play();
      }
      return;
    }

    this.videoEl.currentTime = safeTime;
    await waitForCanPlay(this.videoEl, 1500);
  }

  private applyEffectivePlaybackRate(): void {
    const effective = clampRate(this.basePlaybackRate * this.tempBendMultiplier);
    this.audioEl.defaultPlaybackRate = effective;
    this.audioEl.playbackRate = effective;
    this.videoEl.defaultPlaybackRate = effective;
    this.videoEl.playbackRate = effective;
  }

  private applyPreservesPitch(): void {
    setElementPreservesPitch(this.audioEl, this.keyLock);
    setElementPreservesPitch(this.videoEl, this.keyLock);
  }

  getPlaybackRate(): number {
    return clampRate(this.basePlaybackRate * this.tempBendMultiplier);
  }

  setPlaybackRate(rate: number, keyLock: boolean): void {
    this.basePlaybackRate = clampRate(rate);
    this.keyLock = keyLock;
    this.applyEffectivePlaybackRate();
    this.applyPreservesPitch();
  }

  setTemporaryBend(multiplier: number): void {
    this.tempBendMultiplier = Math.min(1.35, Math.max(0.5, multiplier));
    this.applyEffectivePlaybackRate();
  }

  syncDrift(nowMs = Date.now()): boolean {
    if (this.mode !== 'dash-split' || this.mediaKind !== 'video' || this.videoHidden) {
      return false;
    }
    if (this.audioEl.paused || this.videoEl.paused || this.videoEl.readyState < 3) {
      return false;
    }

    const baseRate = clampRate(this.basePlaybackRate * this.tempBendMultiplier);
    const signedDrift = this.audioEl.currentTime - this.videoEl.currentTime;
    const absDrift = Math.abs(signedDrift);

    if (absDrift <= SOFT_DRIFT_DEADBAND_SEC) {
      if (this.videoEl.playbackRate !== baseRate) {
        this.videoEl.playbackRate = baseRate;
      }
      return false;
    }

    if (absDrift <= HARD_DRIFT_THRESHOLD_SEC) {
      const nudgeFactor = 1 + Math.min(0.05, Math.max(-0.05, signedDrift * 0.18));
      this.videoEl.playbackRate = clampRate(baseRate * nudgeFactor);
      return false;
    }

    if (nowMs - this.lastDriftCorrectionMs < HARD_DRIFT_COOLDOWN_MS || this.videoEl.seeking) {
      return false;
    }

    this.videoEl.playbackRate = baseRate;
    this.videoEl.currentTime = this.audioEl.currentTime;
    this.lastDriftCorrectionMs = nowMs;
    return true;
  }

  checkVideoHealth(nowMs = Date.now()): 'ok' | 'resumed' | 'kicked' | 'downgraded' | 'hide-video' {
    if (this.mode === 'dash-split' && this.mediaKind === 'video' && this.audioEl.ended && !this.videoEl.paused) {
      // The song is over: the picture must stop with it, never keep running on its own.
      this.videoEl.pause();
    }
    if (
      this.mode !== 'dash-split' ||
      this.mediaKind !== 'video' ||
      this.audioEl.paused ||
      this.audioEl.ended ||
      this.videoHidden
    ) {
      this.stallStartedMs = null;
      this.lagStartedMs = null;
      return 'ok';
    }

    // An ended video is not stalled: play() on it would restart it from 0 (picture with no
    // sound). The video stream is often a little shorter than the audio one.
    if (this.videoEl.ended || this.nearEnd(this.videoEl)) {
      this.stallStartedMs = null;
      this.lagStartedMs = null;
      return 'ok';
    }

    if (this.videoEl.paused && this.videoEl.readyState >= 2) {
      void Promise.resolve(this.videoEl.play?.()).catch(() => {});
      return 'resumed';
    }

    // Both baselines move only when the picture moves. Comparing audio against the previous
    // tick (about 16 ms at 60 fps) never reached the 0.04 s threshold, so a frozen picture was
    // never detected and stayed frozen for the whole song.
    const audioDelta = Math.abs(this.audioEl.currentTime - this.lastHealthAudioTime);
    const videoDelta = Math.abs(this.videoEl.currentTime - this.lastHealthVideoTime);
    const absDrift = Math.abs(this.audioEl.currentTime - this.videoEl.currentTime);
    const isBufferingOrLagging = this.videoEl.readyState < 3 || absDrift > 0.35;

    if (videoDelta >= 0.05) {
      this.lastHealthVideoTime = this.videoEl.currentTime;
      this.lastHealthAudioTime = this.audioEl.currentTime;
      this.stallStartedMs = null;
      if (!isBufferingOrLagging || audioDelta <= 0.02) {
        this.lagStartedMs = null;
        return 'ok';
      }
      if (this.lagStartedMs === null) {
        this.lagStartedMs = nowMs;
        return 'ok';
      }
      if (nowMs - this.lagStartedMs < STALL_DETECTION_MS) {
        return 'ok';
      }
    } else if (audioDelta > 0.04) {
      this.stallStartedMs ??= nowMs;
      this.lagStartedMs ??= nowMs;
    }

    const stallElapsed = this.stallStartedMs !== null ? nowMs - this.stallStartedMs : 0;
    const lagElapsed = this.lagStartedMs !== null ? nowMs - this.lagStartedMs : 0;

    if (
      (audioDelta > 0.04 || videoDelta >= 0.05) &&
      (stallElapsed >= STALL_DETECTION_MS || lagElapsed >= STALL_DETECTION_MS)
    ) {
      if (this.stallRecoveryCount === 0 && !this.hasDowngraded) {
        this.stallRecoveryCount = 1;
        this.stallStartedMs = nowMs;
        this.lagStartedMs = nowMs;
        if (this.videoEl.readyState >= 2) {
          this.videoEl.currentTime = this.audioEl.currentTime + 0.12;
        }
        this.lastHealthVideoTime = this.videoEl.currentTime;
        this.lastHealthAudioTime = this.audioEl.currentTime;
        void Promise.resolve(this.videoEl.play?.()).catch(() => {});
        return 'kicked';
      }

      const currentIdx = this.activeQuality ? TIER_ORDER_DESC.indexOf(this.activeQuality) : 1;
      const lowerTier = TIER_ORDER_DESC.slice(Math.max(0, currentIdx + 1)).find(
        (t) => Boolean(this.videoQualityUrls[t])
      );
      if (lowerTier && this.videoQualityUrls[lowerTier]) {
        const nextUrl = this.videoQualityUrls[lowerTier]!;
        this.hotSwapVideoQuality(lowerTier, nextUrl);
        this.hasDowngraded = true;
        const msg = `Video ajustado a ${lowerTier} para mantener fluidez sin cortes`;
        this.onQualityDowngraded?.(lowerTier, msg);
        this.onSyncDegraded?.('downgraded', msg);
        return 'downgraded';
      }

      this.videoHidden = true;
      this.stallStartedMs = null;
      this.lagStartedMs = null;
      this.videoEl.pause();
      this.onSyncDegraded?.('hide-video', 'Video pausado por red lenta (audio estable)');
      return 'hide-video';
    }

    return 'ok';
  }

  private nearEnd(el: HTMLMediaElement, marginSec = 0.6): boolean {
    const d = el.duration;
    return Number.isFinite(d) && d > 0 && el.currentTime >= d - marginSec;
  }

  isEnded(): boolean {
    const el = this.getAudioElement();
    if (el.ended) return true;
    // Some streams stop a hair before their reported duration and never fire "ended".
    return el.paused && el.readyState >= 1 && this.nearEnd(el, 0.35);
  }

  getCurrentTime(): number {
    return this.getAudioElement().currentTime || 0;
  }

  getDuration(): number {
    const d = this.getAudioElement().duration;
    return Number.isFinite(d) ? d : 0;
  }

  getBufferedRatio(): number {
    const el = this.getAudioElement();
    const duration = this.getDuration();
    if (duration <= 0) return 0;

    const computeRatio = (media: HTMLMediaElement): number => {
      const ranges = media.buffered;
      if (!ranges || ranges.length === 0) return 0;
      const now = media.currentTime || 0;
      let maxEnd = 0;
      for (let i = 0; i < ranges.length; i += 1) {
        const start = ranges.start(i);
        const end = ranges.end(i);
        if (now >= start - 0.5 && now <= end + 0.5) {
          return Math.min(1, Math.max(0, end / duration));
        }
        if (end > maxEnd) maxEnd = end;
      }
      return Math.min(1, Math.max(0, maxEnd / duration));
    };

    const audioRatio = computeRatio(el);
    if (this.mode === 'dash-split' && this.mediaKind === 'video') {
      const videoRatio = computeRatio(this.videoEl);
      return videoRatio > 0 ? Math.min(audioRatio || videoRatio, videoRatio) : audioRatio;
    }
    return audioRatio;
  }

  /** Empties the deck: stops playback and releases both media sources. */
  unload(): void {
    this.pause();
    this.resetHealthTracker();
    this.activeQuality = null;
    this.basePlaybackRate = 1;
    this.tempBendMultiplier = 1;
    this.keyLock = true;
    for (const el of [this.audioEl, this.videoEl]) {
      el.removeAttribute('src');
      el.load();
    }
    this.applyEffectivePlaybackRate();
    this.applyPreservesPitch();
  }

  isPaused(): boolean {
    return this.getAudioElement().paused;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pause();
    this.audioEl.src = '';
    this.videoEl.src = '';
  }
}
