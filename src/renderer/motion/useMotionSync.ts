import { useEffect } from 'react';
import { getKaraokeController } from '../karaoke/KaraokeController';
import type { OverlayCompositor } from '../video/OverlayCompositor';
import { isMotionLevel, MOTION_SETTING_KEY, useMotionStore, type MotionLevel } from './motionLevel';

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

    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const onMq = (): void => store.getState().setPrefersReduced(Boolean(mq?.matches));
    onMq();
    mq?.addEventListener?.('change', onMq);

    let cancelled = false;
    void window.tubedeckAPI?.getSetting?.<string | null>(MOTION_SETTING_KEY, null).then((res) => {
      if (cancelled || !res?.success) return;
      if (isMotionLevel(res.data)) store.getState().setSaved(res.data);
    });

    return () => {
      cancelled = true;
      unsub();
      mq?.removeEventListener?.('change', onMq);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
