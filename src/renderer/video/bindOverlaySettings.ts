import { useSettingsStore } from '../store/useSettingsStore';
import type { OverlayConfig } from './OverlayCompositor';

/** Settings and live controls share one config; either surface must update Screen 2. */
export function bindOverlaySettings(target: { updateConfig(config: OverlayConfig): void }): () => void {
  target.updateConfig(useSettingsStore.getState().overlayConfig);
  return useSettingsStore.subscribe((state, previous) => {
    if (state.overlayConfig !== previous.overlayConfig) target.updateConfig(state.overlayConfig);
  });
}
