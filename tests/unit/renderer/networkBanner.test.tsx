// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { NetworkBanner } from '../../../src/renderer/components/NetworkStatus';
import { useSettingsStore } from '../../../src/renderer/store/useSettingsStore';

describe('NetworkBanner & slow network settings', () => {
  beforeEach(() => {
    useSettingsStore.setState({
      avoidSlowYouTube: false,
      slowNetworkDetected: false,
      syncDegradationLog: []
    });
  });

  it('shows slow-network banner with 1-click switch to local and back to YouTube', () => {
    const onRecheck = vi.fn();
    const onToggle = vi.fn();

    const { rerender } = render(
      <NetworkBanner
        status={{ online: true, checkedAtMs: 1000, offlineSinceMs: null }}
        onRecheck={onRecheck}
        slowNetwork={true}
        avoidSlowYouTube={false}
        onToggleAvoidSlowYouTube={onToggle}
      />
    );

    expect(screen.getByText('Conexión lenta detectada')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Usar solo locales ahora/i }));
    expect(onToggle).toHaveBeenCalledWith(true);

    rerender(
      <NetworkBanner
        status={{ online: true, checkedAtMs: 1000, offlineSinceMs: null }}
        onRecheck={onRecheck}
        slowNetwork={true}
        avoidSlowYouTube={true}
        onToggleAvoidSlowYouTube={onToggle}
      />
    );

    expect(screen.getByText('Automix en modo local')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Volver a usar YouTube/i }));
    expect(onToggle).toHaveBeenCalledWith(false);
  });

  it('caps syncDegradationLog at 20 entries in useSettingsStore', () => {
    const store = useSettingsStore.getState();
    for (let i = 0; i < 25; i += 1) {
      store.addSyncDegradation({
        at: 1000 + i,
        videoId: `vid${i}`,
        title: `Track ${i}`,
        reason: 'slow-network',
        detail: `Detail ${i}`
      });
    }
    const log = useSettingsStore.getState().syncDegradationLog;
    expect(log).toHaveLength(20);
    expect(log[0].videoId).toBe('vid24');
  });
});
