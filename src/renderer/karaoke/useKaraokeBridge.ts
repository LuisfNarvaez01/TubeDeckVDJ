import { useEffect } from 'react';
import { getKaraokeController } from './KaraokeController';
import { useKaraokeStore } from './useKaraokeStore';

/** Keeps the karaoke store and Screen 2's layer in step with the main process. */
export function useKaraokeBridge(): void {
  useEffect(() => {
    const api = window.tubedeckAPI;
    if (!api?.karaokeSnapshot || !api.onKaraokeEvent) return;
    const ctl = getKaraokeController();
    let alive = true;
    const apply = (s: Parameters<typeof ctl.setSnapshot>[0]): void => {
      useKaraokeStore.getState().setSnapshot(s);
      ctl.setSnapshot(s);
    };
    void api.karaokeSnapshot().then((res) => {
      if (alive && res.success) apply(res.data);
    });
    const offSnap = api.onKaraokeEvent(apply);
    const offReact = api.onKaraokeReaction?.((ev) => ctl.addReaction(ev.id));
    return () => {
      alive = false;
      offSnap();
      offReact?.();
    };
  }, []);
}
