/** Reads the venue's promos (saved by Settings) for the phone page and the cloud info. */
import {
  activeFlyer,
  cleanPromosConfig,
  PROMOS_SETTING_KEY,
  pickCloudPromo,
  pickLocalPromo,
  type FlyerPromo,
  type PromoCard,
  type PromosConfig
} from '../../shared/promo';
import type { SettingsStore } from './SongRequestsService';

export class PromoService {
  constructor(
    private readonly settings: SettingsStore,
    private readonly now: () => Date = () => new Date()
  ) {}

  config(): PromosConfig {
    return cleanPromosConfig(this.settings.getSetting<unknown>(PROMOS_SETTING_KEY, {}));
  }

  /** `local` may carry a flyer (WiFi only); `cloud` only ever the card. */
  active(origin: 'local' | 'cloud'): FlyerPromo | PromoCard | null {
    const cfg = this.config();
    return origin === 'local' ? pickLocalPromo(cfg, this.now()) : pickCloudPromo(cfg, this.now());
  }

  /** JPEG bytes of a flyer that is enabled right now (a schedule that ended stops serving it). */
  flyerJpeg(id: string): Buffer | null {
    const cfg = this.config();
    const f = activeFlyer(cfg, this.now());
    if (!f || f.id !== id) return null;
    const m = /^data:image\/[a-z]+;base64,(.+)$/.exec(f.dataUrl);
    return m ? Buffer.from(m[1], 'base64') : null;
  }
}
