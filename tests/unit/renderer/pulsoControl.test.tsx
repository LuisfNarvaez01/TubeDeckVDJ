import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PulsoControl } from '../../../src/renderer/components/PulsoControl';
import { usePulsoStore } from '../../../src/renderer/store/usePulsoStore';

describe('PulsoControl', () => {
  beforeEach(() => {
    usePulsoStore.setState({
      enabled: false,
      energyProfile: 'auto',
      tandaStatus: null,
      lastTransitionLabel: null,
      operatorNote: null,
      holdGenreNonce: 0,
      nextTandaNonce: 0,
      onHoldCurrentGenre: null,
      onForceNextTandaGenre: null,
      loaded: true
    });
  });
  afterEach(cleanup);

  it('toggles Modo Pulso, navigates energy profiles with keyboard, and displays tanda status', () => {
    render(<PulsoControl />);

    const toggle = screen.getByRole('switch', { name: 'Modo Pulso' });
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    const group = screen.getByRole('radiogroup', { name: 'Perfil de energía de Pulso' });
    const autoRadio = screen.getByRole('radio', { name: 'Auto' });
    autoRadio.focus();
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    const suaveRadio = screen.getByRole('radio', { name: 'Suave' });
    expect(suaveRadio.getAttribute('aria-checked')).toBe('true');
    expect(suaveRadio.getAttribute('tabindex')).toBe('0');
    expect(autoRadio.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(suaveRadio);

    fireEvent.click(screen.getByRole('radio', { name: 'Fiesta' }));
    expect(usePulsoStore.getState().energyProfile).toBe('peak');

    act(() => {
      usePulsoStore.getState().setTandaStatus({
        genre: 'salsa',
        playedInTanda: 2,
        targetInTanda: 3,
        nextGenreHint: 'merengue'
      });
      usePulsoStore.getState().setLastTransitionLabel('EQ Swap');
    });

    expect(screen.getByText(/Tanda/)).toBeTruthy();
    expect(screen.getByText('Salsa')).toBeTruthy();
    expect(screen.getByText('(2/3)')).toBeTruthy();
    expect(screen.getByText(/Mezcla EQ Swap/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Mantener género/i }));
    expect(usePulsoStore.getState().holdGenreNonce).toBe(1);
    expect(screen.getByText('(2/5)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Siguiente: Merengue/i }));
    expect(usePulsoStore.getState().nextTandaNonce).toBe(1);
  });

  it('never displays 4/3 and triggers registered shortcut handlers', () => {
    const onHold = vi.fn();
    const onNext = vi.fn();
    usePulsoStore.setState({
      enabled: true,
      tandaStatus: { genre: 'salsa', playedInTanda: 4, targetInTanda: 3, nextGenreHint: 'cumbia' },
      onHoldCurrentGenre: onHold,
      onForceNextTandaGenre: onNext
    });
    render(<PulsoControl />);
    expect(screen.queryByText('(4/3)')).toBeNull();
    expect(screen.getByText('(3/3)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Mantener género/i }));
    fireEvent.click(screen.getByRole('button', { name: /Siguiente: Cumbia/i }));
    expect(onHold).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});
