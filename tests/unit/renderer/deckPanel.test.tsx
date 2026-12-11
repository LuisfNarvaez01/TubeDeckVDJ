import { beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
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
      bpm: 120,
      hotCues: [{ slot: 2, timeSec: 42, label: 'Cue 2', color: '#10B981' }]
    });
    useDeckStore.getState().setDeckPatch('B', { bpm: 122 });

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

    // Accessibility attributes: aria-pressed on toggles and aria-label on reset pitch
    expect(screen.getByRole('button', { name: 'SYNC' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'PFL' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'LOOP' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Key' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Reiniciar tono Deck A' })).toBeTruthy();
  });

  it('delegates key shift without double-calling setKaraokePitch and gates slip Hot Cue to playing pointerDown', () => {
    const setKaraokePitch = vi.fn(async () => {});
    attachKaraokeEngine({
      setKaraokePitch,
      setVocalReduction: vi.fn()
    } as unknown as AudioDspEngine);
    const onKeyShiftChange = vi.fn();
    const onHotCueTrigger = vi.fn();

    useDeckStore.getState().setDeckPatch('A', {
      playing: true,
      slipEnabled: true,
      hotCues: [{ slot: 1, timeSec: 12, label: 'Cue 1', color: '#0EA5E9' }]
    });

    render(
      <DeckPanel
        deckId="A"
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onToggleCueMonitor={vi.fn()}
        onPitchChange={vi.fn()}
        onKeyShiftChange={onKeyShiftChange}
        onHotCueTrigger={onHotCueTrigger}
        onHotCueClear={vi.fn()}
        onAutoLoop={vi.fn()}
        onToggleLoopExit={vi.fn()}
        onLoopIn={vi.fn()}
        onLoopOut={vi.fn()}
        onTapBpm={vi.fn()}
        onAdjustBpmHalfDouble={vi.fn()}
        onSync={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Key Shift + Deck A' }));
    expect(onKeyShiftChange).toHaveBeenCalledTimes(1);
    expect(onKeyShiftChange).toHaveBeenCalledWith('A', 1);
    expect(setKaraokePitch).not.toHaveBeenCalled();

    // PointerDown while playing triggers slipTrigger=true; click does not
    const hc1 = screen.getByRole('button', { name: 'Hot Cue 1' });
    fireEvent.pointerDown(hc1);
    expect(onHotCueTrigger).toHaveBeenLastCalledWith('A', 1, true);
    fireEvent.click(hc1);
    expect(onHotCueTrigger).toHaveBeenCalledTimes(1);

    act(() => {
      useDeckStore.getState().setDeckPatch('A', { playing: false });
    });
    fireEvent.pointerDown(hc1);
    fireEvent.click(hc1);
    expect(onHotCueTrigger).toHaveBeenLastCalledWith('A', 1);
  });

  it('renders VirtualDJ-style compact BPM panel with always-visible Normalizar, ÷2/×2, live TAP count, and manual BPM/Reanalyze editor', () => {
    const onPitchChange = vi.fn();
    const onNormalizeTempo = vi.fn();
    const onAdjustBpmHalfDouble = vi.fn();
    const onTapBpm = vi.fn();
    const onSetManualBpm = vi.fn();
    const onReanalyzeBpm = vi.fn();

    // Neutral state: Normalizar is still rendered (disabled at 0%) and ÷2/×2 are always present
    useDeckStore.getState().setDeckPatch('A', {
      bpm: 68.5,
      pitchPercent: 0,
      synced: false
    });
    useDeckStore.getState().setDeckPatch('B', {
      bpm: 135
    });

    const { rerender } = render(
      <DeckPanel
        deckId="A"
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onToggleCueMonitor={vi.fn()}
        onPitchChange={onPitchChange}
        onNormalizeTempo={onNormalizeTempo}
        onHotCueTrigger={vi.fn()}
        onHotCueClear={vi.fn()}
        onAutoLoop={vi.fn()}
        onToggleLoopExit={vi.fn()}
        onLoopIn={vi.fn()}
        onLoopOut={vi.fn()}
        onTapBpm={onTapBpm}
        onAdjustBpmHalfDouble={onAdjustBpmHalfDouble}
        onSetManualBpm={onSetManualBpm}
        onReanalyzeBpm={onReanalyzeBpm}
        onSync={vi.fn()}
      />
    );

    const normalizeNeutral = screen.getByRole('button', { name: /Normalizar/i }) as HTMLButtonElement;
    expect(normalizeNeutral.disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '×2' }));
    expect(onAdjustBpmHalfDouble).toHaveBeenCalledWith('A', 2);

    fireEvent.click(screen.getByRole('button', { name: '÷2' }));
    expect(onAdjustBpmHalfDouble).toHaveBeenCalledWith('A', 0.5);

    const tapBtn = screen.getByRole('button', { name: 'TAP' });
    fireEvent.click(tapBtn);
    expect(onTapBpm).toHaveBeenCalledWith('A');
    expect(tapBtn.textContent).toContain('TAP·1');

    // Open BPM manual editor popover, edit to 128 and reanalyze
    fireEvent.click(screen.getByRole('button', { name: 'Editar BPM Deck A' }));
    const input = screen.getByLabelText('Valor BPM Deck A') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '128' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(onSetManualBpm).toHaveBeenCalledWith('A', 128);

    fireEvent.click(screen.getByRole('button', { name: 'Editar BPM Deck A' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reanalizar BPM automáticamente' }));
    expect(onReanalyzeBpm).toHaveBeenCalledWith('A');

    // Shifted state: shows BPM & percentage deviation and enables Normalizar
    act(() => {
      useDeckStore.getState().setDeckPatch('A', {
        bpm: 100,
        pitchPercent: 5,
        synced: true
      });
    });
    rerender(
      <DeckPanel
        deckId="A"
        onTogglePlay={vi.fn()}
        onSeek={vi.fn()}
        onToggleCueMonitor={vi.fn()}
        onPitchChange={onPitchChange}
        onNormalizeTempo={onNormalizeTempo}
        onHotCueTrigger={vi.fn()}
        onHotCueClear={vi.fn()}
        onAutoLoop={vi.fn()}
        onToggleLoopExit={vi.fn()}
        onLoopIn={vi.fn()}
        onLoopOut={vi.fn()}
        onTapBpm={onTapBpm}
        onAdjustBpmHalfDouble={onAdjustBpmHalfDouble}
        onSetManualBpm={onSetManualBpm}
        onReanalyzeBpm={onReanalyzeBpm}
        onSync={vi.fn()}
      />
    );

    expect(screen.getByText('+5.0% (+5.0 BPM)')).toBeTruthy();

    const normalizeBtn = screen.getByRole('button', { name: /Normalizar/i }) as HTMLButtonElement;
    expect(normalizeBtn.disabled).toBe(false);
    fireEvent.click(normalizeBtn);
    expect(onNormalizeTempo).toHaveBeenCalledWith('A');
  });
});
