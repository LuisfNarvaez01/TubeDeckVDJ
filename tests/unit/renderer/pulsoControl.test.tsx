import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PulsoControl } from '../../../src/renderer/components/PulsoControl';
import { usePulsoStore } from '../../../src/renderer/store/usePulsoStore';

describe('PulsoControl', () => {
  beforeEach(() => {
    usePulsoStore.setState({
      enabled: false,
      energyProfile: 'auto',
      tandaStatus: null,
      lastTransitionLabel: null,
      loaded: true
    });
  });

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
  });
});
