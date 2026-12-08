import { useEffect } from 'react';
import type { KaraokeLyricStyle } from '../../shared/types';
import { getKaraokeController } from './KaraokeController';
import { KARAOKE_LYRIC_STYLE_SETTING_KEY, sanitizeLyricStyle } from './lyricStyle';
import { KARAOKE_SPEAKER_LATENCY_SETTING_KEY, useKaraokeStore } from './useKaraokeStore';

/** Keeps the karaoke store and Screen 2's layer in step with the main process. */
export function useKaraokeBridge(): void {
  useEffect(() => {
    const api = window.tubedeckAPI;
    if (!api) return;
    const ctl = getKaraokeController();
    let alive = true;

    void api.getSetting?.<Partial<KaraokeLyricStyle> | null>(KARAOKE_LYRIC_STYLE_SETTING_KEY, null)?.then((res) => {
      if (alive && res?.success && res.data) {
        ctl.setLyricStyle(sanitizeLyricStyle(res.data), false);
      }
    });

    void api.getSetting?.<number>(KARAOKE_SPEAKER_LATENCY_SETTING_KEY, 0)?.then((res) => {
      if (alive && res?.success) {
        ctl.setSpeakerLatencyMs(res.data, false);
      }
    });

    if (!api.karaokeSnapshot || !api.onKaraokeEvent) return;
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
