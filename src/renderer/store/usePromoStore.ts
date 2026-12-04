import { create } from 'zustand';
import { cleanPromosConfig, defaultPromosConfig, PROMOS_SETTING_KEY, type PromosConfig } from '../../shared/promo';

interface PromoStore {
  config: PromosConfig;
  loaded: boolean;
  load: () => Promise<void>;
  /** Replaces the config and saves it (the phone page and the cloud read it from there). */
  save: (config: PromosConfig) => Promise<void>;
}

let pending: ReturnType<typeof setTimeout> | null = null;

export const usePromoStore = create<PromoStore>((set) => ({
  config: defaultPromosConfig(),
  loaded: false,
  load: async () => {
    const r = await window.tubedeckAPI?.getSetting?.<unknown>(PROMOS_SETTING_KEY, {});
    set({ config: cleanPromosConfig(r && r.success ? r.data : {}), loaded: true });
  },
  save: async (config) => {
    set({ config });
    if (pending) clearTimeout(pending);
    // typing fires many changes; flyers are big, so write once the hand stops
    await new Promise<void>((resolve) => {
      pending = setTimeout(() => {
        pending = null;
        void window.tubedeckAPI?.setSetting?.(PROMOS_SETTING_KEY, config).then(() => resolve());
      }, 400);
    });
  }
}));
