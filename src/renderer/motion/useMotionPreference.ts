import { useEffect } from 'react';
import { isMotionLevel, MOTION_SETTING_KEY, useMotionStore } from './motionLevel';

/** Apply motion preferences before sign-in, so the opening also honors the saved choice. */
export function useMotionPreference(): void {
  useEffect(() => {
    let ready = false;
    const apply = (): void => { document.documentElement.dataset.motion = ready ? useMotionStore.getState().level : 'apagado'; };
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMq = (): void => useMotionStore.getState().setPrefersReduced(Boolean(mq?.matches));
    const unsub = useMotionStore.subscribe(apply);
    onMq();
    apply();
    mq?.addEventListener?.('change', onMq);
    let cancelled = false;
    void Promise.resolve(window.tubedeckAPI?.getSetting?.<unknown>(MOTION_SETTING_KEY, null)).then((res) => {
      if (!cancelled && res?.success && isMotionLevel(res.data)) useMotionStore.getState().setSaved(res.data);
    }).catch(() => { /* Keep the system preference if settings could not be read. */ }).finally(() => {
      if (!cancelled) { ready = true; apply(); }
    });
    return () => { cancelled = true; unsub(); mq?.removeEventListener?.('change', onMq); };
  }, []);
}
