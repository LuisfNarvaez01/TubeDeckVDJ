import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { evaluateFaderStart } from '../../../src/renderer/dj/faderStart';
import { MixerCenter } from '../../../src/renderer/components/MixerCenter';
import { useMixerStore } from '../../../src/renderer/store/useMixerStore';

describe('Fader Start', () => {
  beforeEach(() => {
    useMixerStore.setState({
      faderStart: false,
      crossfader: 0.5,
      channels: {
        A: { trim: 1, eq: { low: 0, mid: 0, high: 0 }, eqKill: { low: false, mid: false, high: false }, colorFilter: 0, fader: 0 },
        B: { trim: 1, eq: { low: 0, mid: 0, high: 0 }, eqKill: { low: false, mid: false, high: false }, colorFilter: 0, fader: 1 }
      }
    });
  });

  it('triggers only when faderStartEnabled and manual interaction flag are both true', () => {
    expect(
      evaluateFaderStart({
        faderStartEnabled: true,
        manual: false,
        prevFader: 0,
        nextFader: 0.8,
        hasTrack: true,
        isPlaying: false
      })
    ).toBeNull();

    expect(
      evaluateFaderStart({
        faderStartEnabled: false,
        manual: true,
        prevFader: 0,
        nextFader: 0.8,
        hasTrack: true,
        isPlaying: false
      })
    ).toBeNull();

    expect(
      evaluateFaderStart({
        faderStartEnabled: true,
        manual: true,
        prevFader: 0,
        nextFader: 0.5,
        hasTrack: true,
        isPlaying: false
      })
    ).toBe('play');

    expect(
      evaluateFaderStart({
        faderStartEnabled: true,
        manual: true,
        prevFader: 0.5,
        nextFader: 0,
        hasTrack: true,
        isPlaying: true
      })
    ).toBe('cue-pause');

    expect(
      evaluateFaderStart({
        faderStartEnabled: true,
        manual: true,
        prevFader: 0.4,
        nextFader: 0.8,
        hasTrack: true,
        isPlaying: true
      })
    ).toBeNull();
  });

  it('toggles F.START in MixerCenter and passes manual=true only on user fader move', () => {
    const onFaderChange = vi.fn();

    render(
      <MixerCenter
        onTrimChange={vi.fn()}
        onEqChange={vi.fn()}
        onEqKillToggle={vi.fn()}
        onColorFilterChange={vi.fn()}
        onFaderChange={onFaderChange}
        onCrossfaderChange={vi.fn()}
        onMasterGainChange={vi.fn()}
        onCueMixChange={vi.fn()}
        onCueGainChange={vi.fn()}
      />
    );

    const toggle = screen.getByRole('button', { name: 'F.START' });
    expect(useMixerStore.getState().faderStart).toBe(false);
    fireEvent.click(toggle);
    expect(useMixerStore.getState().faderStart).toBe(true);

    const faderA = screen.getByRole('slider', { name: 'Fader Canal A' });
    fireEvent.change(faderA, { target: { value: '0.65' } });
    expect(onFaderChange).toHaveBeenCalledWith('A', 0.65, true);
  });
});
