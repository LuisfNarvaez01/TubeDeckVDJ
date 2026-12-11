import { create } from 'zustand';
import type { ResolvedCloudPromo } from '../../shared/lantifyControl';
import { cleanPromosConfig, defaultPromosConfig, PROMOS_SETTING_KEY, type PromosConfig } from '../../shared/promo';

interface PromoStore {
  config: PromosConfig;
  cloudFlyers: ResolvedCloudPromo[];
  loaded: boolean;
  load: () => Promise<void>;
  setCloudFlyers: (items: ResolvedCloudPromo[]) => void;
  /** Replaces the config (or derives it from the latest one) and saves it (the phone page and the cloud read it from there). */
  save: (next: PromosConfig | ((current: PromosConfig) => PromosConfig)) => Promise<void>;
}

let pending: ReturnType<typeof setTimeout> | null = null;
let waiting: Array<() => void> = [];

/** Writes the latest config now and releases every caller waiting on the debounce. */
export function flushPromoSave(): void {
  if (pending) clearTimeout(pending);
  pending = null;
  const resolvers = waiting;
  waiting = [];
  if (resolvers.length === 0) return;
  const write = window.tubedeckAPI?.setSetting?.(PROMOS_SETTING_KEY, usePromoStore.getState().config);
  void Promise.resolve(write).finally(() => resolvers.forEach((r) => r()));
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', flushPromoSave);

export const usePromoStore = create<PromoStore>((set, get) => ({
  config: defaultPromosConfig(),
  cloudFlyers: [],
  loaded: false,
  load: async () => {
    const r = await window.tubedeckAPI?.getSetting?.<unknown>(PROMOS_SETTING_KEY, {});
    const flyersRes = await window.tubedeckAPI?.getCloudFlyers?.();
    set({
      config: cleanPromosConfig(r && r.success ? r.data : {}),
      cloudFlyers: flyersRes && flyersRes.success ? flyersRes.data : get().cloudFlyers,
      loaded: true
    });
  },
  setCloudFlyers: (cloudFlyers) => set({ cloudFlyers }),
  save: (next) => {
    // the updater sees the latest state, so overlapping edits never overwrite each other
    set({ config: typeof next === 'function' ? next(get().config) : next });
    if (pending) clearTimeout(pending);
    // typing fires many changes; flyers are big, so write once the hand stops
    return new Promise<void>((resolve) => {
      waiting.push(resolve);
      pending = setTimeout(flushPromoSave, 400);
    });
  }
}));
