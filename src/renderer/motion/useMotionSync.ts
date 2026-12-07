import { useEffect } from 'react';
import { getKaraokeController } from '../karaoke/KaraokeController';
import type { OverlayCompositor } from '../video/OverlayCompositor';
import { MOTION_SETTING_KEY, useMotionStore, type MotionLevel } from './motionLevel';

/** Saves the user's pick (and applies it right away). */
export function chooseMotionLevel(level: MotionLevel): void {
  useMotionStore.getState().setSaved(level);
  void window.tubedeckAPI?.setSetting?.(MOTION_SETTING_KEY, level);
}

/**
 * Loads the saved motionLevel, follows the OS "reduce motion" flag, and keeps the screen-2
 * compositor and `<html data-motion>` (read by motion.css) in step with the resolved level.
 */
export function useMotionSync(getCompositor: () => OverlayCompositor): void {
  useEffect(() => {
    const store = useMotionStore;
    const apply = (level: MotionLevel): void => {
      document.documentElement.dataset.motion = level;
      getCompositor().setMotionLevel(level);
      // karaoke follows the same resolved level (OS "reduce motion" already caps it)
      getKaraokeController().layer.setReducedMotion(level !== 'completo');
    };
    apply(store.getState().level);
    const unsub = store.subscribe((s, prev) => {
      if (s.level !== prev.level) apply(s.level);
    });

    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
