import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PulsoSettings } from '../../../src/renderer/components/PulsoSettings';
import { PulsoControl } from '../../../src/renderer/components/PulsoControl';
import { usePulsoStore } from '../../../src/renderer/store/usePulsoStore';

describe('Pulso settings', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'tubedeckAPI', { configurable: true, value: { setSetting: vi.fn(async () => ({ success: true })), getSetting: vi.fn(async () => ({ success: true, data: {} })) } });
    usePulsoStore.setState({ enabled: false, smartCueInEnabled: true, maxCueInSec: 18, smartOutroEnabled: true, transitionMode: 'smart', tandaSize: 'standard', scheduleSlots: [], activeScheduleLabel: null, operatorNote: null });
  });
  afterEach(cleanup);
  it('keeps compatible defaults when loading old settings', async () => {
    await usePulsoStore.getState().load();
    expect(usePulsoStore.getState()).toMatchObject({ enabled: false, smartCueInEnabled: true, maxCueInSec: 18, smartOutroEnabled: true, transitionMode: 'smart', tandaSize: 'standard' });
  });
  it('edits and persists all five preferences with accessible controls', () => {
    render(<PulsoSettings />);
    fireEvent.change(screen.getByLabelText('Perfil de energía'), { target: { value: 'peak' } });
    fireEvent.click(screen.getByLabelText('Saltar el silencio inicial'));
    fireEvent.change(screen.getByLabelText('Máximo de silencio inicial'), { target: { value: '8' } });
    fireEvent.click(screen.getByLabelText('Adelantar la mezcla si el final queda en silencio'));
    fireEvent.change(screen.getByLabelText('Tipo de mezcla'), { target: { value: 'smooth' } });
    fireEvent.change(screen.getByLabelText('Canciones por tanda'), { target: { value: 'short' } });
    expect(usePulsoStore.getState()).toMatchObject({ energyProfile: 'peak', smartCueInEnabled: false, maxCueInSec: 8, smartOutroEnabled: false, transitionMode: 'smooth', tandaSize: 'short' });
    expect(window.tubedeckAPI.setSetting).toHaveBeenLastCalledWith('pulso.config', expect.objectContaining({ tandaSize: 'short', maxCueInSec: 8 }));
    expect(screen.getByText(/primera reproducción aprende/)).toBeTruthy();
  });
  it('announces operator status and schedule badge, and clears them when Pulso is disabled', () => {
    usePulsoStore.setState({ enabled: true, operatorNote: 'Preparando siguiente', activeScheduleLabel: 'Fiesta' });
    render(<PulsoControl />);
    expect(screen.getByText(/Preparando siguiente/)).toBeTruthy();
    expect(screen.getByText(/Horario Fiesta/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: 'Modo Pulso' }));
    expect(usePulsoStore.getState().operatorNote).toBeNull();
    expect(usePulsoStore.getState().activeScheduleLabel).toBeNull();
  });

  it('adds schedule blocks, loads bar presets, and toggles genres in PulsoSettings', () => {
    render(<PulsoSettings />);
    fireEvent.click(screen.getByRole('button', { name: 'Agregar horario' }));
    expect(usePulsoStore.getState().scheduleSlots).toHaveLength(1);

    fireEvent.change(screen.getByLabelText('Nombre del horario'), { target: { value: 'Noche Latina' } });
    fireEvent.change(screen.getByLabelText('Hora inicio'), { target: { value: '22:00' } });
    fireEvent.change(screen.getByLabelText('Hora fin'), { target: { value: '02:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Vallenato' }));

    const edited = usePulsoStore.getState().scheduleSlots[0];
    expect(edited.label).toBe('Noche Latina');
    expect(edited.startMinute).toBe(22 * 60);
    expect(edited.endMinute).toBe(2 * 60);
    expect(edited.genres).toContain('vallenato');

    fireEvent.click(screen.getByRole('button', { name: 'Cargar horarios de bar' }));
    expect(usePulsoStore.getState().scheduleSlots).toHaveLength(3);
    expect(usePulsoStore.getState().scheduleSlots.map((s) => s.label)).toEqual([
      'Tardeo',
      'Calentamiento',
      'Hora pico'
    ]);
  });
});
