import type { DeckId, HotCue, LoopState } from '../../shared/types';
import type { DualDeckMediaSync } from '../audio/DualDeckMediaSync';
import { beatPhase, phaseCorrectionSec, phaseOffsetBeats } from './BeatPhase';

const HOT_CUE_COLORS = [
  '#0EA5E9',
  '#10B981',
  '#F59E0B',
  '#E2E8F0',
  '#EF4444',
  '#CBD5E1',
  '#94A3B8',
  '#38BDF8'
];

export class CueLoopTempoController {
  readonly deckId: DeckId;
  private readonly media: DualDeckMediaSync;
  private readonly onPersist?: (videoId: string, cues: HotCue[], loop: LoopState | null) => void;

  private videoId: string | null = null;
  private hotCues: HotCue[] = [];
  private loop: LoopState | null = null;
  private loopSeekInFlight = false;
  private mainCueSec = 0;
  private cuePreviewActive = false;
  private rollSavedLoop: LoopState | null = null;
  private rollStartWallMs = 0;
  private rollStartTrackSec = 0;
  private rollRate = 1;
  private rollActive = false;
  private quantizeEnabled = false;
  private slipEnabled = false;
  private trackBpm: number | null = null;
  private beatAnchorSec = 0;
  private trackDurationSec = 0;
  private slipGhostActive = false;
  private slipGhostBaseSec = 0;
  private slipGhostStartedMs = 0;
  private slipGhostRate = 1;

  constructor(
    deckId: DeckId,
    media: DualDeckMediaSync,
    onPersist?: (videoId: string, cues: HotCue[], loop: LoopState | null) => void
  ) {
    this.deckId = deckId;
    this.media = media;
    this.onPersist = onPersist;
  }

  loadTrackState(videoId: string, cues: HotCue[], loop: LoopState | null): void {
    this.videoId = videoId;
    this.hotCues = [...cues].sort((a, b) => a.slot - b.slot);
    this.loop = loop ? { ...loop } : null;
    this.loopSeekInFlight = false;
    this.mainCueSec = 0;
    this.cuePreviewActive = false;
    this.rollSavedLoop = null;
    this.rollActive = false;
    this.slipGhostActive = false;
    this.trackBpm = null;
    this.beatAnchorSec = 0;
    this.trackDurationSec = 0;
  }

  setTrackGrid(bpm: number | null, anchorSec: number | null, durationSec?: number): void {
    this.trackBpm = bpm !== null && Number.isFinite(bpm) && bpm > 0 ? bpm : null;
    this.beatAnchorSec = anchorSec !== null && Number.isFinite(anchorSec) ? anchorSec : 0;
    if (durationSec !== undefined && Number.isFinite(durationSec) && durationSec >= 0) {
      this.trackDurationSec = durationSec;
    }
  }

  setQuantize(enabled: boolean): void {
    this.quantizeEnabled = enabled;
  }

  isQuantizeEnabled(): boolean {
    return this.quantizeEnabled;
  }

  snapToBeat(
    sec: number,
    bpmOverride?: number | null,
    anchorOverride?: number | null,
    durationOverride?: number
  ): number {
    const bpm = bpmOverride !== undefined ? bpmOverride : this.trackBpm;
    if (bpm === null || !Number.isFinite(bpm) || bpm <= 0) {
      return sec;
    }
    const safeSec = Math.max(0, sec);
    const anchor =
      anchorOverride !== undefined
        ? (anchorOverride ?? 0)
        : this.beatAnchorSec;
    const dur = durationOverride !== undefined ? durationOverride : this.trackDurationSec;
    const phase = beatPhase(safeSec, bpm, anchor);
    const offset = phaseOffsetBeats(0, phase);
    let snapped = safeSec + phaseCorrectionSec(offset, bpm);
    if (snapped < 0) snapped = 0;
    if (dur > 0 && snapped > dur) snapped = dur;
    return Number(snapped.toFixed(4));
  }

  setSlipEnabled(enabled: boolean): void {
    this.slipEnabled = enabled;
    if (!enabled) {
      this.slipGhostActive = false;
    }
  }

  isSlipEnabled(): boolean {
    return this.slipEnabled;
  }

  startSlip(currentTimeSec: number, rate = 1, nowMs = Date.now()): void {
    this.slipGhostActive = true;
    this.slipGhostBaseSec = Math.max(0, currentTimeSec);
    this.slipGhostStartedMs = nowMs;
    this.slipGhostRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
  }

  getSlipPosition(nowMs = Date.now()): number | null {
    if (!this.slipGhostActive) return null;
    const elapsedSec = Math.max(0, (nowMs - this.slipGhostStartedMs) / 1000);
    return Number((this.slipGhostBaseSec + elapsedSec * this.slipGhostRate).toFixed(3));
  }

  async endSlip(nowMs = Date.now(), durationSec?: number): Promise<number | null> {
    const pos = this.getSlipPosition(nowMs);
    if (pos === null) return null;
    this.slipGhostActive = false;
    const dur = durationSec !== undefined ? durationSec : this.trackDurationSec;
    const target = dur > 0 ? Math.min(dur, pos) : pos;
    await this.media.seek(target);
    return target;
  }

  getMainCueSec(): number {
    return this.mainCueSec;
  }

  setMainCue(timeSec: number): void {
    this.mainCueSec = Math.max(0, Number(timeSec.toFixed(3)));
  }

  async handleCueDown(
    currentTimeSec: number,
    isPlaying: boolean
  ): Promise<{ action: 'set' | 'preview' | 'return'; timeSec: number }> {
    if (isPlaying) {
      this.media.pause();
      await this.media.seek(this.mainCueSec);
      this.cuePreviewActive = false;
      return { action: 'return', timeSec: this.mainCueSec };
    }

    if (Math.abs(currentTimeSec - this.mainCueSec) > 0.15) {
      this.setMainCue(currentTimeSec);
      this.cuePreviewActive = false;
      return { action: 'set', timeSec: this.mainCueSec };
    }

    this.cuePreviewActive = true;
    await this.media.play();
    return { action: 'preview', timeSec: this.mainCueSec };
  }

  async handleCueUp(): Promise<boolean> {
    if (!this.cuePreviewActive) {
      return false;
    }
    this.cuePreviewActive = false;
    this.media.pause();
    await this.media.seek(this.mainCueSec);
    return true;
  }

  cancelCuePreview(): void {
    this.cuePreviewActive = false;
  }

  getHotCues(): HotCue[] {
    return [...this.hotCues];
  }

  getLoop(): LoopState | null {
    return this.loop ? { ...this.loop } : null;
  }

  private persist(): void {
    if (this.videoId && this.onPersist) {
      this.onPersist(this.videoId, this.getHotCues(), this.getLoop());
    }
  }

  async triggerHotCue(
    slot: number,
    currentTimeSec: number,
    bpm?: number | null,
    durationSec?: number,
    nowMs = Date.now(),
    rate = 1,
    options?: { slipTrigger?: boolean; isPaused?: boolean }
  ): Promise<HotCue> {
    if (slot < 1 || slot > 8) {
      throw new Error(`Invalid hot cue slot ${slot}`);
    }
    const existing = this.hotCues.find((c) => c.slot === slot);
    if (existing) {
      if (
        this.slipEnabled &&
        !this.slipGhostActive &&
        options?.slipTrigger === true &&
        !options?.isPaused
      ) {
        this.startSlip(currentTimeSec, rate, nowMs);
      }
      await this.media.seek(existing.timeSec);
      return existing;
    }

    const rawTime = Math.max(0, currentTimeSec);
    const snapped = this.quantizeEnabled
      ? this.snapToBeat(rawTime, bpm, undefined, durationSec)
      : rawTime;
    const created: HotCue = {
      slot,
      timeSec: Math.max(0, Number(snapped.toFixed(3))),
      label: `Cue ${slot}`,
      color: HOT_CUE_COLORS[(slot - 1) % HOT_CUE_COLORS.length]
    };
    this.hotCues = [...this.hotCues, created].sort((a, b) => a.slot - b.slot);
    this.persist();
    return created;
  }

  renameHotCue(slot: number, label: string): HotCue | null {
    const existing = this.hotCues.find((c) => c.slot === slot);
    if (!existing) return null;
    const trimmed = label.trim().slice(0, 16);
    const nextLabel = trimmed || `Cue ${slot}`;
    const updated: HotCue = { ...existing, label: nextLabel };
    this.hotCues = this.hotCues.map((c) => (c.slot === slot ? updated : c));
    this.persist();
    return updated;
  }

  clearHotCue(slot: number): void {
    const next = this.hotCues.filter((c) => c.slot !== slot);
    if (next.length !== this.hotCues.length) {
      this.hotCues = next;
      this.persist();
    }
  }

  setLoopIn(timeSec: number, bpm?: number | null, durationSec?: number): void {
    const raw = Math.max(0, timeSec);
    const inSec = this.quantizeEnabled ? this.snapToBeat(raw, bpm, undefined, durationSec) : raw;
    const outSec = this.loop && this.loop.outSec > inSec ? this.loop.outSec : inSec + 2;
    this.loop = { active: false, inSec, outSec };
    this.persist();
  }

  setLoopOut(timeSec: number, bpm?: number | null, durationSec?: number): void {
    const raw = Math.max(0.1, timeSec);
    const snapped = this.quantizeEnabled ? this.snapToBeat(raw, bpm, undefined, durationSec) : raw;
    const outSec = Math.max(0.1, snapped);
    const inSec = this.loop && this.loop.inSec < outSec ? this.loop.inSec : Math.max(0, outSec - 2);
    this.loop = { active: true, inSec, outSec };
    this.persist();
  }

  triggerAutoLoop(
    beats: 0.5 | 1 | 2 | 4 | 8 | 16,
    currentTimeSec: number,
    bpm: number | null,
    durationSec?: number
  ): LoopState | null {
    const rawIn = Math.max(0, currentTimeSec);
    const inSec = this.quantizeEnabled ? this.snapToBeat(rawIn, bpm, undefined, durationSec) : rawIn;
    const safeBpm = bpm !== null && bpm > 20 ? bpm : 120;
    const beatSec = 60 / safeBpm;
    const dur = durationSec !== undefined ? durationSec : this.trackDurationSec;
    const maxSec = dur > 0 ? dur : Number.MAX_SAFE_INTEGER;
    const outSec = Math.min(maxSec, Number((inSec + beats * beatSec).toFixed(4)));
    this.loop = { active: true, inSec, outSec, beats };
    this.persist();
    return this.getLoop();
  }

  halveLoop(durationSec?: number): LoopState | null {
    if (!this.loop) return null;
    const len = Math.max(0.05, this.loop.outSec - this.loop.inSec);
    const nextLen = Math.max(0.05, len / 2);
    const inSec = Math.max(0, this.loop.inSec);
    const dur = durationSec !== undefined ? durationSec : this.trackDurationSec;
    const maxSec = dur > 0 ? dur : Number.MAX_SAFE_INTEGER;
    const outSec = Math.min(maxSec, Number((inSec + nextLen).toFixed(4)));
    if (outSec <= inSec) return this.getLoop();
    this.loop = {
      ...this.loop,
      inSec,
      outSec,
      ...(this.loop.beats !== undefined ? { beats: Number((this.loop.beats / 2).toFixed(4)) } : {})
    };
    this.persist();
    return this.getLoop();
  }

  doubleLoop(durationSec?: number): LoopState | null {
    if (!this.loop) return null;
    const len = Math.max(0.05, this.loop.outSec - this.loop.inSec);
    const nextLen = len * 2;
    const inSec = Math.max(0, this.loop.inSec);
    const dur = durationSec !== undefined ? durationSec : this.trackDurationSec;
    const maxSec = dur > 0 ? dur : Number.MAX_SAFE_INTEGER;
    const outSec = Math.min(maxSec, Number((inSec + nextLen).toFixed(4)));
    if (outSec <= inSec) return this.getLoop();
    this.loop = {
      ...this.loop,
      inSec,
      outSec,
      ...(this.loop.beats !== undefined ? { beats: Number((this.loop.beats * 2).toFixed(4)) } : {})
    };
    this.persist();
    return this.getLoop();
  }

  async reloop(currentTimeSec?: number): Promise<LoopState | null> {
    if (!this.loop) return null;
    this.loop = { ...this.loop, active: true };
    this.persist();
    if (
      currentTimeSec !== undefined &&
      (currentTimeSec < this.loop.inSec || currentTimeSec >= this.loop.outSec)
    ) {
      await this.media.seek(this.loop.inSec);
    }
    return this.getLoop();
  }

  toggleLoopExit(): void {
    if (!this.loop) return;
    this.loop = { ...this.loop, active: !this.loop.active };
    this.persist();
  }

  async checkLoopBoundary(currentTimeSec: number): Promise<boolean> {
    if (!this.loop || !this.loop.active || this.loopSeekInFlight) {
      return false;
    }
    if (currentTimeSec >= this.loop.outSec) {
      this.loopSeekInFlight = true;
      try {
        await this.media.seek(this.loop.inSec);
        return true;
      } finally {
        this.loopSeekInFlight = false;
      }
    }
    return false;
  }

  setPitchPercent(percent: number, keyLock: boolean): void {
    const clamped = Math.min(50, Math.max(-50, percent));
    const rate = 1 + clamped / 100;
    this.media.setPlaybackRate(rate, keyLock);
  }

  async beatJump(
    beats: number,
    currentTimeSec: number,
    bpm: number,
    durationSec: number
  ): Promise<number> {
    const safeBpm = bpm > 20 ? bpm : 120;
    const beatSec = 60 / safeBpm;
    const maxSec = durationSec > 0 ? durationSec : Number.MAX_SAFE_INTEGER;
    const target = Math.min(maxSec, Math.max(0, Number((currentTimeSec + beats * beatSec).toFixed(3))));
    await this.media.seek(target);
    return target;
  }

  startLoopRoll(
    beats: 0.25 | 0.5 | 1 | 2 | 4,
    currentTimeSec: number,
    bpm: number,
    nowMs = Date.now(),
    rate = 1
  ): LoopState {
    const safeBpm = bpm > 20 ? bpm : 120;
    const beatSec = 60 / safeBpm;
    const inSec = Math.max(0, currentTimeSec);
    const outSec = Number((inSec + beats * beatSec).toFixed(4));
    this.rollSavedLoop = this.loop ? { ...this.loop } : null;
    this.rollStartWallMs = nowMs;
    this.rollActive = true;
    this.rollStartTrackSec = inSec;
    this.rollRate = Number.isFinite(rate) && rate > 0 ? rate : 1;
    this.loop = { active: true, inSec, outSec, beats };
    return this.getLoop()!;
  }

  async endLoopRoll(nowMs = Date.now(), durationSec?: number): Promise<LoopState | null> {
    // Releasing (or just hovering off) a pad that never started a roll must not move the track.
    if (!this.rollActive) return this.getLoop();
    this.rollActive = false;
    const elapsedSec = Math.max(0, ((nowMs - this.rollStartWallMs) * this.rollRate) / 1000);
    this.loop = this.rollSavedLoop ? { ...this.rollSavedLoop } : null;
    this.rollSavedLoop = null;
    const dur = durationSec !== undefined ? durationSec : this.trackDurationSec;
    const rawTarget = Number((this.rollStartTrackSec + elapsedSec).toFixed(3));
    const target = dur > 0 ? Math.min(dur, rawTarget) : rawTarget;
    await this.media.seek(target);
    return this.getLoop();
  }
}

