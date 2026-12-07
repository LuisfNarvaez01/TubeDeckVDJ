import { expect, it, vi } from 'vitest';
import { bindOverlaySettings } from '../../../src/renderer/video/bindOverlaySettings';
import { useSettingsStore } from '../../../src/renderer/store/useSettingsStore';

it('applies the settings vignette toggle to the live compositor and unsubscribes cleanly', () => {
  const updateConfig = vi.fn();
  const off = bindOverlaySettings({ updateConfig });
  expect(updateConfig).toHaveBeenCalledWith(useSettingsStore.getState().overlayConfig);
  useSettingsStore.getState().setBassGlowEnabled(false);
  expect(updateConfig).toHaveBeenLastCalledWith(expect.objectContaining({ bassGlowEnabled: false }));
  const calls = updateConfig.mock.calls.length;
  useSettingsStore.getState().setShowHotkeys(true);
  expect(updateConfig).toHaveBeenCalledTimes(calls);
  off();
  useSettingsStore.getState().setBassGlowEnabled(true);
  expect(updateConfig).toHaveBeenCalledTimes(calls);
});
