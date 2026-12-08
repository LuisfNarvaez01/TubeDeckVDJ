/**
 * Renderer side of karaoke: feeds Screen 2's layer (lyrics time, snapshots, reactions),
 * runs the mic scoring of the singer on stage and reports the result to the main process.
 * No mic (no device, permission denied) → it reports `noMic` and the audience scores.
 */
import {
  KARAOKE_MAX_OFFSET_MS,
  type DeckId,
  type KaraokeLyricStyle,
  type KaraokeLyricsResult,
  type KaraokeSnapshot,
  type KaraokeSinger,
  type Result
} from '../../shared/types';
import { KaraokeLayer } from './KaraokeLayer';
import { lineIndexAt, parseLrc, titleHasBakedLyrics, type LrcLine } from './lrc';
import {
  KARAOKE_LYRIC_STYLE_SETTING_KEY,
  sanitizeLyricStyle,
  type LyricsPlaybackStatus
} from './lyricStyle';
import { MicMonitor, probeMic } from './MicMonitor';
import { ScoreSession, chromaFromSpectrum, decideScoringMode, dominantClasses, type MicState } from './scoring';
import {
  INITIAL_KARAOKE,
  KARAOKE_SPEAKER_LATENCY_SETTING_KEY,
  sanitizeSpeakerLatencyMs,
  useKaraokeStore
} from './useKaraokeStore';

export const APPLAUSE_WINDOW_MS = 8000;
const MIC_STEP_MS = 50;
const CHROMA_STEP_MS = 250;

export interface OnAir {
  videoId: string;
  title: string;
  artist: string;
  deck: DeckId;
  timeSec: number;
  durationSec: number;
  outputLatencyMs?: number;
  baseLatencyMs?: number;
  pitchLatencyMs?: number;
}

export interface KaraokeApi {
  onAir(videoId: string | null): void;
  lyrics(q: {
    videoId: string;
    title: string;
    artist: string;
    durationSec: number;
    forceRefresh?: boolean;
  }): Promise<Result<KaraokeLyricsResult>>;
  action(a: Record<string, unknown>): Promise<unknown>;
  setMic(v: { deviceId?: string; noMic?: boolean }): Promise<unknown>;
}

interface Turn {
  singerId: string;
  videoId: string | null;
  mode: 'mic' | 'audience' | 'off';
  session: ScoreSession;
  phase: 'sing' | 'applause' | 'done';
  endedAtMs: number;
  applause: number[];
  lastMicMs: number;
  lastChromaMs: number;
  allowed: number[];
  seenOnAir: boolean;
}

function clampOffsetMs(ms: number): number {
  const rounded = Math.round(ms / 100) * 100;
  return Math.max(-KARAOKE_MAX_OFFSET_MS, Math.min(KARAOKE_MAX_OFFSET_MS, rounded));
}

export class KaraokeController {
  readonly layer = new KaraokeLayer();
  private snap: KaraokeSnapshot = INITIAL_KARAOKE;
  private lastVideoId: string | null = null;
  private lastOnAir: OnAir | null = null;
  private lyricsFor: string | null = null;
  private lyricRequest = 0;
  private lines: LrcLine[] = [];
  private offsetMs = 0;
  private offsetRevision = 0;
  private lyricsStatus: LyricsPlaybackStatus = 'off';
  private bakedLyricsDetected = false;
  private forceShowBaked = false;
  private plainText: string | null = null;
  private durationDiffSec: number | null = null;
  private speakerLatencyMs = 0;
  private alignTapOffsets: number[] = [];
  private turn: Turn | null = null;
  private mic: MicMonitor;
  private micState: MicState = 'unknown';
  private getChroma: ((deck: DeckId) => { db: Float32Array; sampleRate: number; fftSize: number } | null) | null = null;

  constructor(
    private readonly api: KaraokeApi,
    mic?: MicMonitor
  ) {
    this.mic = mic ?? new MicMonitor();
    this.layer.setLyricStyle(useKaraokeStore.getState().lyricStyle);
    this.speakerLatencyMs = sanitizeSpeakerLatencyMs(useKaraokeStore.getState().speakerLatencyMs);
  }

  attachAudio(getChroma: (deck: DeckId) => { db: Float32Array; sampleRate: number; fftSize: number } | null): void {
    this.getChroma = getChroma;
  }

  getMicState(): MicState {
    return this.micState;
  }

  private setMicState(state: MicState): void {
    this.micState = state;
    useKaraokeStore.getState().setMicState(state);
    const bad = state === 'none' || state === 'denied' || state === 'error';
    if (bad !== this.snap.noMic && state !== 'unknown') void this.api.setMic({ noMic: bad });
  }

  /** Settings → "Probar micrófono" and the check when scoring is switched on. */
  async checkMic(startReal: boolean): Promise<MicState> {
    if (!startReal) {
      const probed = await probeMic();
      if (probed === 'none' || probed === 'error') this.setMicState(probed);
      return this.micState;
    }
    const res = await this.mic.start(this.snap.micDeviceId);
    this.setMicState(res);
    if (!this.turn) this.mic.stop();
    return res;
  }

  setSnapshot(snap: KaraokeSnapshot): void {
    const prev = this.snap;
    this.snap = snap;
    this.layer.setSnapshot(snap);
    if (snap.flags.scoring && !prev.flags.scoring) void this.checkMic(false);
    if (snap.flags.lyrics !== prev.flags.lyrics) {
      if (!snap.flags.lyrics) {
        this.lyricsStatus = 'off';
        this.layer.setLyricTime(null);
        this.publishLyrics();
      } else if (this.lastOnAir) {
        if (this.bakedLyricsDetected && !this.forceShowBaked) {
          this.lyricsStatus = 'hidden-baked';
          this.publishLyrics();
        } else if (this.lines.length > 0) {
          this.layer.setLyrics(this.lines);
          this.lyricsStatus = 'synced';
          this.publishLyrics();
        } else {
          void this.loadLyrics(this.lastOnAir);
        }
      } else {
        this.lyricsStatus = 'idle';
        this.publishLyrics();
      }
    }
    const cur = snap.current ? snap.singers.find((s) => s.id === snap.current?.singerId) : undefined;
    if (cur && (!this.turn || this.turn.singerId !== cur.id)) this.beginTurn(cur);
    if (!cur && this.turn && this.turn.phase !== 'applause') this.endTurn();
  }

  addReaction(id: string): void {
    if (this.snap.flags.reactions) this.layer.addReaction(id);
  }

  setLyricStyle(style: KaraokeLyricStyle, persist = true): void {
    const clean = sanitizeLyricStyle(style);
    this.layer.setLyricStyle(clean);
    useKaraokeStore.getState().setLyricStyle(clean);
    if (persist && typeof window !== 'undefined') {
      void window.tubedeckAPI?.setSetting?.(KARAOKE_LYRIC_STYLE_SETTING_KEY, clean);
    }
  }

  setSpeakerLatencyMs(ms: number, persist = true): void {
    const clean = sanitizeSpeakerLatencyMs(ms);
    this.speakerLatencyMs = clean;
    useKaraokeStore.getState().setSpeakerLatencyMs(clean);
    if (persist && typeof window !== 'undefined') {
      void window.tubedeckAPI?.setSetting?.(KARAOKE_SPEAKER_LATENCY_SETTING_KEY, clean);
    }
  }

  getSpeakerLatencyMs(): number {
    return this.speakerLatencyMs;
  }

  getOnAirDeck(): DeckId | null {
    return this.lastOnAir?.deck ?? null;
  }

  setForceShowBaked(force: boolean): void {
    this.forceShowBaked = force;
    if (!this.lastOnAir) {
      this.publishLyrics();
      return;
    }
    if (!force && this.bakedLyricsDetected) {
      this.lyricRequest += 1;
      this.layer.setLyrics([]);
      this.layer.setLyricTime(null);
      this.lyricsStatus = 'hidden-baked';
      this.publishLyrics();
      return;
    }
    if (force && this.snap.flags.lyrics) {
      if (this.lines.length > 0) {
        this.layer.setLyrics(this.lines);
        this.lyricsStatus = 'synced';
        this.publishLyrics();
      } else {
        void this.loadLyrics(this.lastOnAir);
      }
    } else {
      this.publishLyrics();
    }
  }

  refreshLyrics(): void {
    if (!this.lastOnAir) return;
    if (this.bakedLyricsDetected && !this.forceShowBaked) {
      this.forceShowBaked = true;
    }
    void this.loadLyrics(this.lastOnAir, true);
  }

  private beginTurn(singer: KaraokeSinger): void {
    const mode = decideScoringMode(this.snap.flags.scoring, this.snap.noMic ? 'none' : this.micState === 'unknown' ? 'ok' : this.micState);
    this.turn = {
      singerId: singer.id,
      videoId: singer.videoId,
      mode,
      session: new ScoreSession(),
      phase: 'sing',
      endedAtMs: 0,
      applause: [],
      lastMicMs: 0,
      lastChromaMs: 0,
      allowed: [],
      seenOnAir: false
    };
    if (mode === 'mic') {
      // getUserMedia only now (karaoke on, a singer on stage); a failure switches to audience scoring
      void this.mic.start(this.snap.micDeviceId).then((state) => {
        this.setMicState(state);
        if (state !== 'ok' && this.turn?.singerId === singer.id) this.turn.mode = 'audience';
      });
    }
  }

  private endTurn(): void {
    this.turn = null;
    this.mic.stop();
  }

  /** The DJ ends the turn by hand ("Terminó"). */
  finishNow(): void {
    const t = this.turn;
    if (!t || t.phase !== 'sing') return;
    this.startEnding(t, performance.now());
  }

  private startEnding(t: Turn, nowMs: number): void {
    t.endedAtMs = nowMs;
    if (t.mode === 'mic') t.phase = 'applause';
    else this.sendResult(t, null);
  }

  private sendResult(t: Turn, score: number | null): void {
    t.phase = 'done';
    void this.api.action({ type: 'finish', id: t.singerId, score });
    this.turn = null;
    this.mic.stop();
  }

  /** Once per frame from the render loop. */
  tick(nowMs: number, onAir: OnAir | null): void {
    this.trackChange(onAir);
    this.updateLyricTime(onAir);
    const t = this.turn;
    if (!t || !this.snap.current) return;
    if (this.snap.current.countdownEndsAt > Date.now()) return;
    if (t.phase === 'sing') {
      if (onAir) {
        if (t.videoId === null) t.videoId = onAir.videoId;
        if (onAir.videoId === t.videoId) t.seenOnAir = true;
      }
      const ended =
        t.seenOnAir && (!onAir || onAir.videoId !== t.videoId || (onAir.durationSec > 0 && onAir.timeSec >= onAir.durationSec - 0.4));
      if (ended) {
        this.startEnding(t, nowMs);
        return;
      }
      if (t.mode === 'mic' && nowMs - t.lastMicMs >= MIC_STEP_MS) {
        t.lastMicMs = nowMs;
        const f = this.mic.read();
        if (f) {
          if (onAir && nowMs - t.lastChromaMs >= CHROMA_STEP_MS) {
            t.lastChromaMs = nowMs;
            const sp = this.getChroma?.(onAir.deck);
            if (sp) t.allowed = dominantClasses(chromaFromSpectrum(sp.db, sp.sampleRate, sp.fftSize));
          }
          const idx = this.lines.length > 0 && onAir ? lineIndexAt(this.lines, onAir.timeSec * 1000 + this.offsetMs) : -1;
          const inLine = this.lines.length === 0 || (idx >= 0 && this.lines[idx].text !== '');
          t.session.push({ rms: f.rms, voicePitchClass: f.voicePitchClass, inLine, allowed: t.allowed });
        }
      }
    } else if (t.phase === 'applause') {
      if (nowMs - t.lastMicMs >= MIC_STEP_MS) {
        t.lastMicMs = nowMs;
        const f = this.mic.read();
        if (f) t.applause.push(f.rms);
      }
      if (nowMs - t.endedAtMs >= APPLAUSE_WINDOW_MS) {
        t.session.setApplause(applauseLevel(t.applause));
        this.sendResult(t, t.session.result().score);
      }
    }
  }

  private trackChange(onAir: OnAir | null): void {
    this.lastOnAir = onAir;
    const id = onAir?.videoId ?? null;
    if (id === this.lastVideoId) return;
    this.lastVideoId = id;
    this.lyricRequest += 1;
    this.api.onAir(id);
    this.lines = [];
    this.layer.setLyrics([]);
    this.lyricsFor = null;
    this.offsetMs = 0;
    this.plainText = null;
    this.durationDiffSec = null;
    this.alignTapOffsets = [];
    this.forceShowBaked = false;
    this.bakedLyricsDetected = onAir ? titleHasBakedLyrics(onAir.title) : false;

    if (!this.snap.flags.lyrics) {
      this.lyricsStatus = 'off';
      this.publishLyrics();
      return;
    }
    if (!onAir) {
      this.lyricsStatus = 'idle';
      this.publishLyrics();
      return;
    }
    if (this.bakedLyricsDetected) {
      this.lyricsStatus = 'hidden-baked';
      this.publishLyrics();
      return;
    }
    void this.loadLyrics(onAir);
  }

  private async loadLyrics(a: OnAir, forceRefresh = false): Promise<void> {
    const request = ++this.lyricRequest;
    const offsetRevision = this.offsetRevision;
    this.lyricsFor = a.videoId;
    this.lyricsStatus = 'loading';
    this.plainText = null;
    this.publishLyrics();

    const res = await this.api.lyrics({
      videoId: a.videoId,
      title: a.title,
      artist: a.artist,
      durationSec: a.durationSec,
      ...(forceRefresh ? { forceRefresh: true } : {})
    });
    if (request !== this.lyricRequest || this.lyricsFor !== a.videoId) return;
    if (this.bakedLyricsDetected && !this.forceShowBaked) return;

    if (!res.success) {
      this.lyricsStatus = this.snap.flags.lyrics ? 'not-found' : 'off';
      this.publishLyrics();
      return;
    }

    if (res.data.found && res.data.synced) {
      this.lines = parseLrc(res.data.synced);
      if (offsetRevision === this.offsetRevision) this.offsetMs = clampOffsetMs(res.data.offsetMs);
      this.plainText = res.data.plainText ?? null;
      this.durationDiffSec = res.data.durationDiffSec ?? null;
      this.layer.setLyrics(this.lines);
      this.lyricsStatus = !this.snap.flags.lyrics ? 'off' : this.lines.length > 0 ? 'synced' : 'not-found';
      this.publishLyrics();
      return;
    }

    this.lines = [];
    if (offsetRevision === this.offsetRevision) this.offsetMs = clampOffsetMs(res.data.offsetMs ?? 0);
    this.durationDiffSec = res.data.durationDiffSec ?? null;
    this.layer.setLyrics([]);
    if (res.data.status === 'plain-only' && res.data.plainText) {
      this.plainText = res.data.plainText;
      this.lyricsStatus = 'plain-only';
    } else {
      this.plainText = null;
      this.lyricsStatus = 'not-found';
    }
    if (!this.snap.flags.lyrics) this.lyricsStatus = 'off';
    this.publishLyrics();
  }

  private publishLyrics(): void {
    const visibleHas =
      this.lines.length > 0 && (!this.bakedLyricsDetected || this.forceShowBaked);
    useKaraokeStore.getState().setLyricsState({
      has: visibleHas,
      offsetMs: this.offsetMs,
      lyricsStatus: this.lyricsStatus,
      bakedLyricsDetected: this.bakedLyricsDetected,
      forceShowBaked: this.forceShowBaked,
      plainText: this.plainText,
      durationDiffSec: this.durationDiffSec
    });
  }

  /** Lyrics offset of the song on air (±0.1 s steps up to ±30 s; saved in the main process). */
  getOffsetMs(): number {
    return this.offsetMs;
  }
  getOnAirTimeSec(): number | null {
    return this.lastOnAir ? this.lastOnAir.timeSec : null;
  }
  hasOnAir(): boolean {
    return this.lastOnAir !== null;
  }
  hasLyrics(): boolean {
    return this.lines.length > 0 && (!this.bakedLyricsDetected || this.forceShowBaked);
  }
  nudgeOffset(deltaMs: number, setRemote: (videoId: string, ms: number) => Promise<Result<number>>): void {
    if (!this.lastVideoId || this.lines.length === 0) return;
    this.offsetRevision += 1;
    this.alignTapOffsets = [];
    this.offsetMs = clampOffsetMs(this.offsetMs + deltaMs);
    void setRemote(this.lastVideoId, this.offsetMs);
    this.publishLyrics();
  }
  setOffsetMs(nextMs: number, setRemote: (videoId: string, ms: number) => Promise<Result<number>>): void {
    if (!this.lastVideoId || this.lines.length === 0) return;
    this.offsetRevision += 1;
    this.alignTapOffsets = [];
    this.offsetMs = clampOffsetMs(nextMs);
    void setRemote(this.lastVideoId, this.offsetMs);
    this.publishLyrics();
  }

  /** Explicitly aligns the first sung (non-empty) lyric line to the current playback time. */
  alignFirstLyricNow(
    playbackSec: number,
    setRemote: (videoId: string, ms: number) => Promise<Result<number>>
  ): number | null {
    if (!this.lastVideoId || this.lines.length === 0 || !Number.isFinite(playbackSec) || playbackSec < 0) {
      return null;
    }
    const firstNonEmpty = this.lines.find((l) => l.text.trim().length > 0);
    if (!firstNonEmpty) return null;
    this.offsetRevision += 1;
    this.alignTapOffsets = [];
    this.offsetMs = clampOffsetMs(firstNonEmpty.timeMs - playbackSec * 1000);
    void setRemote(this.lastVideoId, this.offsetMs);
    this.publishLyrics();
    return this.offsetMs;
  }

  /**
   * Aligns the current (or nearest upcoming/first) sung phrase to `playbackSec`.
   * Two consecutive taps on the same song average the last two offsets before saving.
   */
  alignToPhrase(
    playbackSec: number,
    setRemote: (videoId: string, ms: number) => Promise<Result<number>>
  ): number | null {
    if (!this.lastVideoId || this.lines.length === 0 || !Number.isFinite(playbackSec) || playbackSec < 0) {
      return null;
    }
    const nonEmpty = this.lines.filter((l) => l.text.trim().length > 0);
    if (nonEmpty.length === 0) return null;

    const currentLyricMs = playbackSec * 1000 - this.totalLatencyMs(this.lastOnAir) + this.offsetMs;
    const idx = lineIndexAt(nonEmpty, currentLyricMs);
    let targetLine = nonEmpty[0];
    if (idx >= 0) {
      const cur = nonEmpty[idx];
      const next = idx + 1 < nonEmpty.length ? nonEmpty[idx + 1] : null;
      if (next && Math.abs(next.timeMs - currentLyricMs) < Math.abs(currentLyricMs - cur.timeMs)) {
        targetLine = next;
      } else {
        targetLine = cur;
      }
    }

    const rawOffset = clampOffsetMs(targetLine.timeMs - playbackSec * 1000);
    this.alignTapOffsets = [...this.alignTapOffsets, rawOffset].slice(-2);
    const averaged =
      this.alignTapOffsets.length >= 2
        ? clampOffsetMs((this.alignTapOffsets[0] + this.alignTapOffsets[1]) / 2)
        : rawOffset;

    this.offsetRevision += 1;
    this.offsetMs = averaged;
    void setRemote(this.lastVideoId, this.offsetMs);
    this.publishLyrics();
    return this.offsetMs;
  }

  private totalLatencyMs(onAir: OnAir | null): number {
    return (
      (onAir?.outputLatencyMs ?? 0) +
      (onAir?.baseLatencyMs ?? 0) +
      (onAir?.pitchLatencyMs ?? 0) +
      this.speakerLatencyMs
    );
  }

  private updateLyricTime(onAir: OnAir | null): void {
    if (!this.snap.flags.lyrics || !onAir || !this.hasLyrics()) {
      this.layer.setLyricTime(null);
      return;
    }
    this.layer.setLyricTime(onAir.timeSec * 1000 - this.totalLatencyMs(onAir) + this.offsetMs);
  }
}

/** Mean of the louder half of the frames: claps are bursts, a quiet room stays low. */
export function applauseLevel(samples: number[]): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => b - a);
  const top = sorted.slice(0, Math.max(1, Math.floor(sorted.length / 2)));
  return top.reduce((s, v) => s + v, 0) / top.length;
}

let singleton: KaraokeController | null = null;

/** One controller per window, wired to the preload API. */
export function getKaraokeController(): KaraokeController {
  if (!singleton) {
    const api = window.tubedeckAPI;
    singleton = new KaraokeController({
      onAir: (id) => api?.karaokeOnAir?.(id),
      lyrics: (q) => api?.getKaraokeLyrics?.(q) ?? Promise.resolve({ success: false, error: 'No disponible' }),
      action: (a) => api?.karaokeAction?.(a) ?? Promise.resolve(null),
      setMic: (v) => api?.setKaraokeMic?.(v) ?? Promise.resolve(null)
    });
  }
  return singleton;
}
