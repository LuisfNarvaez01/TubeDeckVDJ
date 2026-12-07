import { useEffect } from 'react';
import { isMotionLevel, MOTION_SETTING_KEY, useMotionStore } from './motionLevel';

/** Apply motion preferences before sign-in, so the opening also honors the saved choice. */
export function useMotionPreference(): void {
  useEffect(() => {
    const apply = (): void => { document.documentElement.dataset.motion = useMotionStore.getState().level; };
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = (): void => useMotionStore.getState().setPrefersReduced(Boolean(mq?.matches));
    const unsub = useMotionStore.subscribe(apply);
    onMq();
    apply();
    mq?.addEventListener?.('change', onMq);
    let cancelled = false;
    void window.tubedeckAPI?.getSetting?.<unknown>(MOTION_SETTING_KEY, null).then((res) => {
      if (!cancelled && res?.success && isMotionLevel(res.data)) useMotionStore.getState().setSaved(res.data);
    });
    return () => { cancelled = true; unsub(); mq?.removeEventListener?.('change', onMq); };
  }, []);
}
