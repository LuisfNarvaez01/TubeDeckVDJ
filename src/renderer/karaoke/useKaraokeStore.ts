import { create } from 'zustand';
import type { KaraokeSnapshot } from '../../shared/types';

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
  setLyricsInfo: (has: boolean, offsetMs: number) => void;
  setSnapshot: (s: KaraokeSnapshot) => void;
  setMicState: (m: KaraokeStore['micState']) => void;
}

export const useKaraokeStore = create<KaraokeStore>((set) => ({
  snapshot: INITIAL_KARAOKE,
  micState: 'unknown',
  lyrics: { has: false, offsetMs: 0 },
  setLyricsInfo: (has, offsetMs) => set({ lyrics: { has, offsetMs } }),
  setSnapshot: (snapshot) => set({ snapshot }),
  setMicState: (micState) => set({ micState })
}));
