import { create } from 'zustand';
import type { KaraokeLyricStyle, KaraokeSnapshot } from '../../shared/types';
import { DEFAULT_LYRIC_STYLE, sanitizeLyricStyle, type LyricsPlaybackStatus } from './lyricStyle';

export const KARAOKE_SPEAKER_LATENCY_SETTING_KEY = 'karaoke.speakerLatencyMs';
export const MAX_SPEAKER_LATENCY_MS = 1000;

export function sanitizeSpeakerLatencyMs(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_SPEAKER_LATENCY_MS, Math.round(n)));
}

export const INITIAL_KARAOKE: KaraokeSnapshot = {
  flags: { lyrics: false, singers: false, scoring: false, duel: false, reactions: false, pitch: false, vocalRemove: false, preferKaraoke: true, recap: true },
  singers: [],
  current: null,
  duel: null,
  voting: null,
  noMic: false,
  micDeviceId: '',
  result: null,
  ranking: [],
  recap: null
};

interface KaraokeStore {
  snapshot: KaraokeSnapshot;
  /** Microphone check done in this window ('unknown' until scoring needs it). */
  micState: 'unknown' | 'ok' | 'none' | 'denied' | 'error';
  /** Lyrics of the song on air: found or not, and the saved offset (the settings card reads it). */
  lyrics: { has: boolean; offsetMs: number };
  lyricsStatus: LyricsPlaybackStatus;
  bakedLyricsDetected: boolean;
  forceShowBaked: boolean;
  lyricStyle: KaraokeLyricStyle;
  plainText: string | null;
  durationDiffSec: number | null;
  speakerLatencyMs: number;
  setLyricsInfo: (has: boolean, offsetMs: number) => void;
  setLyricsState: (patch: {
    has?: boolean;
    offsetMs?: number;
    lyricsStatus?: LyricsPlaybackStatus;
    bakedLyricsDetected?: boolean;
    forceShowBaked?: boolean;
    plainText?: string | null;
    durationDiffSec?: number | null;
  }) => void;
  setLyricStyle: (style: KaraokeLyricStyle) => void;
  setForceShowBaked: (force: boolean) => void;
  setSpeakerLatencyMs: (ms: number) => void;
  setSnapshot: (s: KaraokeSnapshot) => void;
  setMicState: (m: KaraokeStore['micState']) => void;
}

export const useKaraokeStore = create<KaraokeStore>((set) => ({
  snapshot: INITIAL_KARAOKE,
  micState: 'unknown',
  lyrics: { has: false, offsetMs: 0 },
  lyricsStatus: 'off',
  bakedLyricsDetected: false,
  forceShowBaked: false,
  lyricStyle: { ...DEFAULT_LYRIC_STYLE },
  plainText: null,
  durationDiffSec: null,
  speakerLatencyMs: 0,
  setLyricsInfo: (has, offsetMs) => set({ lyrics: { has, offsetMs } }),
  setLyricsState: (patch) =>
    set((s) => ({
      lyrics:
        patch.has !== undefined || patch.offsetMs !== undefined
          ? { has: patch.has ?? s.lyrics.has, offsetMs: patch.offsetMs ?? s.lyrics.offsetMs }
          : s.lyrics,
      lyricsStatus: patch.lyricsStatus ?? s.lyricsStatus,
      bakedLyricsDetected: patch.bakedLyricsDetected ?? s.bakedLyricsDetected,
      forceShowBaked: patch.forceShowBaked ?? s.forceShowBaked,
      plainText: patch.plainText !== undefined ? patch.plainText : s.plainText,
      durationDiffSec: patch.durationDiffSec !== undefined ? patch.durationDiffSec : s.durationDiffSec
    })),
  setLyricStyle: (lyricStyle) => set({ lyricStyle: sanitizeLyricStyle(lyricStyle) }),
  setForceShowBaked: (forceShowBaked) => set({ forceShowBaked }),
  setSpeakerLatencyMs: (ms) => set({ speakerLatencyMs: sanitizeSpeakerLatencyMs(ms) }),
  setSnapshot: (snapshot) => set({ snapshot }),
  setMicState: (micState) => set({ micState })
}));
