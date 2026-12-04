import { create } from 'zustand';
import type { DeckId } from '../../shared/types';
import type { AudioDspEngine } from '../audio/AudioDspEngine';

/** Per-deck karaoke audio controls (tone and vocal reduction) on top of the DSP engine. */
interface KaraokeAudioStore {
  pitch: Record<DeckId, number>;
  vocal: Record<DeckId, boolean>;
}

export const useKaraokeAudioStore = create<KaraokeAudioStore>(() => ({
  pitch: { A: 0, B: 0 },
  vocal: { A: false, B: false }
}));

let engine: AudioDspEngine | null = null;

export function attachKaraokeEngine(e: AudioDspEngine | null): void {
  engine = e;
}

export async function setDeckPitch(deck: DeckId, semitones: number): Promise<void> {
  const v = Math.max(-4, Math.min(4, Math.round(semitones)));
  useKaraokeAudioStore.setState((s) => ({ pitch: { ...s.pitch, [deck]: v } }));
  try {
    await engine?.setKaraokePitch(deck, v);
  } catch {
    useKaraokeAudioStore.setState((s) => ({ pitch: { ...s.pitch, [deck]: 0 } }));
  }
}

export function setDeckVocalReduction(deck: DeckId, on: boolean): void {
  useKaraokeAudioStore.setState((s) => ({ vocal: { ...s.vocal, [deck]: on } }));
  try {
    engine?.setVocalReduction(deck, on);
  } catch {
    useKaraokeAudioStore.setState((s) => ({ vocal: { ...s.vocal, [deck]: false } }));
  }
}

/** Switching a feature off in Settings puts the audio back to normal. */
export function resetKaraokeAudio(kind: 'pitch' | 'vocal'): void {
  for (const d of ['A', 'B'] as DeckId[]) {
    if (kind === 'pitch') void setDeckPitch(d, 0);
    else setDeckVocalReduction(d, false);
  }
}
