// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NotificationsCenter } from '../../../src/renderer/components/NotificationsCenter';

describe('NotificationsCenter', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps alerts out of main layout via bell badge, floating toast, and actionable popover dialog', () => {
    const onRecheckNetwork = vi.fn();
    const onToggleAvoidSlowYouTube = vi.fn();
    const onDismissSlowNetwork = vi.fn();
    const onConnectYouTube = vi.fn();
    const onRecheckYouTube = vi.fn();
    const onDismissQualityNotice = vi.fn();
    const onClearDegradationLog = vi.fn();

    render(
      <NotificationsCenter
        networkStatus={{ online: true, checkedAtMs: 1000, offlineSinceMs: null }}
        onRecheckNetwork={onRecheckNetwork}
        slowNetwork
        avoidSlowYouTube={false}
        onToggleAvoidSlowYouTube={onToggleAvoidSlowYouTube}
        onDismissSlowNetwork={onDismissSlowNetwork}
        ytStatus={{ state: 'ok', connected: false, checkedAtMs: 1000, detail: null }}
        ytBusy={false}
        onConnectYouTube={onConnectYouTube}
        onRecheckYouTube={onRecheckYouTube}
        qualityNotice="Deck A: Video a 480p por red lenta"
        onDismissQualityNotice={onDismissQualityNotice}
        degradationLog={[
          {
            at: Date.now(),
            videoId: 'v1',
            title: 'Tema 1',
            reason: 'slow-network',
            detail: 'Deck A: reintento 2/3'
          }
        ]}
        onClearDegradationLog={onClearDegradationLog}
      />
    );

    // Bell button indicates 2 active alerts; no dialog open initially
    const bell = screen.getByRole('button', { name: /Notificaciones: 2 activas/i });
    expect(bell.textContent).toContain('2');
    expect(screen.queryByRole('dialog', { name: 'Notificaciones del sistema' })).toBeNull();

    // Floating toast summarizes newest alert cleanly
    expect(screen.getByText('Conexión lenta detectada')).toBeTruthy();

    // Opening panel shows actionable controls and event history
    fireEvent.click(bell);
    expect(screen.getByRole('dialog', { name: 'Notificaciones del sistema' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Usar solo locales ahora/i }));
    expect(onToggleAvoidSlowYouTube).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole('button', { name: /Comprobar/i }));
    expect(onRecheckNetwork).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Cerrar aviso de calidad/i }));
    expect(onDismissQualityNotice).toHaveBeenCalledTimes(1);

    expect(screen.getByText('Deck A: reintento 2/3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Limpiar historial/i }));
    expect(onClearDegradationLog).toHaveBeenCalledTimes(1);

    // Escape closes popover
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Notificaciones del sistema' })).toBeNull();
  });
});
