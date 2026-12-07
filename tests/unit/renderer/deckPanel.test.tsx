import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DeckPanel } from '../../../src/renderer/components/DeckPanel';
import { attachKaraokeEngine, useKaraokeAudioStore } from '../../../src/renderer/karaoke/karaokeAudio';
import { useDeckStore } from '../../../src/renderer/store/useDeckStore';
import type { AudioDspEngine } from '../../../src/renderer/audio/AudioDspEngine';

describe('DeckPanel (Full DJ Controls)', () => {
  beforeEach(() => {
    attachKaraokeEngine(null);
    useKaraokeAudioStore.setState({ pitch: { A: 0, B: 0 }, vocal: { A: false, B: false } });
    useDeckStore.getState().setDeckPatch('A', {
      track: null,
      hotCues: [],
      loop: null,
      quantizeEnabled: false,
      slipEnabled: false,
      keyShiftSemitones: 0
    });
  });

  it('renders 8 Hot Cues, Auto-Loop buttons, Sync, Tap, Key Lock, Pitch (-4..+4) and VDJ controls', () => {
    const setKaraokePitch = vi.fn(async () => {});
    const setVocalReduction = vi.fn();
    attachKaraokeEngine({
      setKaraokePitch,
      setVocalReduction
    } as unknown as AudioDspEngine);

    const onHotCueTrigger = vi.fn();
    const onHotCueRename = vi.fn();
    const onSync = vi.fn();
    const onTapBpm = vi.fn();
    const onAutoLoop = vi.fn();
    const onLoopHalve = vi.fn();
    const onLoopDouble = vi.fn();
    const onReloop = vi.fn();
    const onToggleQuantize = vi.fn();
    const onToggleSlip = vi.fn();

    useDeckStore.getState().setDeckPatch('A', {
      hotCues: [{ slot: 2, timeSec: 42, label: 'Cue 2', color: '#10B981' }]
    });

    render(
      <DeckPanel
        deckId="A"
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onToggleCueMonitor={vi.fn()}
        onPitchChange={vi.fn()}
        onHotCueTrigger={onHotCueTrigger}
        onHotCueClear={vi.fn()}
        onHotCueRename={onHotCueRename}
        onAutoLoop={onAutoLoop}
        onToggleLoopExit={vi.fn()}
        onLoopIn={vi.fn()}
        onLoopOut={vi.fn()}
        onLoopHalve={onLoopHalve}
        onLoopDouble={onLoopDouble}
        onReloop={onReloop}
        onToggleQuantize={onToggleQuantize}
        onToggleSlip={onToggleSlip}
        onTapBpm={onTapBpm}
        onAdjustBpmHalfDouble={vi.fn()}
        onSync={onSync}
      />
    );

    for (let slot = 1; slot <= 8; slot += 1) {
      expect(screen.getByRole('button', { name: `Hot Cue ${slot}` })).toBeTruthy();
    }
    for (const beats of [1, 2, 4, 8]) {
      expect(screen.getByRole('button', { name: `Loop ${beats}` })).toBeTruthy();
    }
    expect(screen.getByRole('slider', { name: 'Jog Wheel Deck A' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Hot Cue 1' }));
    expect(onHotCueTrigger).toHaveBeenCalledWith('A', 1);

    fireEvent.click(screen.getByRole('button', { name: 'SYNC' }));
    expect(onSync).toHaveBeenCalledWith('A');

    fireEvent.click(screen.getByRole('button', { name: 'TAP' }));
    expect(onTapBpm).toHaveBeenCalledWith('A');

    fireEvent.click(screen.getByRole('button', { name: 'Loop 4' }));
    expect(onAutoLoop).toHaveBeenCalledWith('A', 4);

    // Loop ÷2, ×2, Reloop, Q, SLIP
    fireEvent.click(screen.getByRole('button', { name: 'Loop ÷2' }));
    expect(onLoopHalve).toHaveBeenCalledWith('A');

    fireEvent.click(screen.getByRole('button', { name: 'Loop ×2' }));
    expect(onLoopDouble).toHaveBeenCalledWith('A');

    fireEvent.click(screen.getByRole('button', { name: 'Reloop' }));
    expect(onReloop).toHaveBeenCalledWith('A');

    fireEvent.click(screen.getByRole('button', { name: 'Q' }));
    expect(onToggleQuantize).toHaveBeenCalledWith('A');

    fireEvent.click(screen.getByRole('button', { name: 'SLIP' }));
    expect(onToggleSlip).toHaveBeenCalledWith('A');

    // Unified real pitch (-4..+4) via karaokeAudio + Sin voz
    const pitchUp = screen.getByRole('button', { name: 'Key Shift + Deck A' });
    const pitchDown = screen.getByRole('button', { name: 'Key Shift - Deck A' });
    for (let i = 0; i < 6; i += 1) {
      fireEvent.click(pitchUp);
    }
    expect(useKaraokeAudioStore.getState().pitch.A).toBe(4);
    expect(setKaraokePitch).toHaveBeenLastCalledWith('A', 4);
    expect((pitchUp as HTMLButtonElement).disabled).toBe(true);

    for (let i = 0; i < 10; i += 1) {
      fireEvent.click(pitchDown);
    }
    expect(useKaraokeAudioStore.getState().pitch.A).toBe(-4);
    expect(setKaraokePitch).toHaveBeenLastCalledWith('A', -4);
    expect((pitchDown as HTMLButtonElement).disabled).toBe(true);

    const sinVozBtn = screen.getByRole('button', { name: 'Sin voz' });
    fireEvent.click(sinVozBtn);
    expect(useKaraokeAudioStore.getState().vocal.A).toBe(true);
    expect(setVocalReduction).toHaveBeenCalledWith('A', true);

    // Hot Cue rename via discrete edit button
    fireEvent.click(screen.getByRole('button', { name: 'Renombrar Hot Cue 2' }));
    const input = screen.getByRole('textbox', { name: 'Nombre Hot Cue 2' });
    fireEvent.change(input, { target: { value: 'Coro' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(onHotCueRename).toHaveBeenCalledWith('A', 2, 'Coro');

    // Performance pad modes switch cleanly
    fireEvent.click(screen.getByRole('button', { name: 'JUMP' }));
    expect(screen.getByRole('button', { name: '+4' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'SAMPLER' }));
    expect(screen.getByRole('button', { name: 'Airhorn' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'FX' }));
    expect(screen.getByRole('button', { name: /^echo$/i })).toBeTruthy();
  });
});
