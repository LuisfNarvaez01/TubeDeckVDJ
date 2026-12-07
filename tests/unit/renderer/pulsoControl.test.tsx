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
    fireEvent.keyDown(group, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Suave' }).getAttribute('aria-checked')).toBe('true');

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
