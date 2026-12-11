/** Connects the saved promos (local + Lantify cloud flyers) to Screen 2: picks what is active and feeds the compositor on a timer. */
import {
  cloudPromoToCard,
  isCloudPromoActive,
  type ResolvedCloudPromo
} from '../../shared/lantifyControl';
import { activeCard, activeFlyer, type PromosConfig } from '../../shared/promo';
import type { OverlayCompositor } from './OverlayCompositor';
import { PROMO_SHOW_MS, PromoRotation } from './promoCard';

type PromoCue = NonNullable<Parameters<OverlayCompositor['setPromoCue']>[0]>;

interface RotationCandidate {
  cue: PromoCue;
  key: string;
  showMs: number;
}

export class PromoDriver {
  private readonly rotation = new PromoRotation();
  private readonly images = new Map<string, HTMLImageElement>();
  private readonly brokenImages = new Set<string>();
  private cursor = 0;
  private wasVisible = false;

  private image(id: string, dataUrl: string): HTMLImageElement | null {
    if (typeof Image === 'undefined' || this.brokenImages.has(dataUrl)) return null;
    let img = this.images.get(id);
    if (!img || img.src !== dataUrl) {
      img = new Image();
      img.onerror = () => {
        this.brokenImages.add(dataUrl);
      };
      img.src = dataUrl;
      this.images.set(id, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  /** Call a few times a second. */
  update(
    comp: OverlayCompositor,
    nowMs: number,
    cfg: PromosConfig,
    ctx: { remainingSec: number | null; transitioning: boolean },
    date: Date = new Date(),
    cloudFlyers: ResolvedCloudPromo[] = []
  ): void {
    const candidates: RotationCandidate[] = [];

    if (cfg.screenEnabled) {
      const flyer = activeFlyer(cfg, date);
      const card = activeCard(cfg, date);
      const flyerImg = flyer ? this.image(flyer.id, flyer.dataUrl) : null;
      const localCue: PromoCue | null =
        flyer && flyerImg ? { flyer: flyerImg } : card ? { card } : null;
      if (localCue) {
        candidates.push({
          cue: localCue,
          key:
            flyer && flyerImg
              ? `f:${flyer.id}`
              : card
                ? `c:${card.title}|${card.detail}|${card.code ?? ''}`
                : '',
          showMs: PROMO_SHOW_MS
        });
      }
    }

    for (const f of cloudFlyers) {
      if (!isCloudPromoActive(f, date)) continue;
      const img = f.imageDataUrl ? this.image(`cloud:${f.id}`, f.imageDataUrl) : null;
      const cue: PromoCue = img ? { flyer: img } : { card: cloudPromoToCard(f) };
      candidates.push({
        cue,
        key: img ? `cf:${f.id}:img` : `cf:${f.id}:${f.title}|${f.text}`,
        showMs: Math.max(3, Math.min(60, f.seconds)) * 1000
      });
    }

    const current = candidates.length > 0 ? candidates[this.cursor % candidates.length] : null;
    const visible = this.rotation.tick(nowMs, {
      active: current !== null,
      everyMin: cfg.everyMin,
      showMs: current?.showMs,
      remainingSec: ctx.remainingSec,
      transitioning: ctx.transitioning,
      busy: comp.isRequestBannerVisible(nowMs) || comp.isOsdVisible(nowMs)
    });

    if (this.wasVisible && !visible && candidates.length > 1) {
      this.cursor = (this.cursor + 1) % candidates.length;
    }
    this.wasVisible = visible;

    comp.setPromoCue(visible && current ? current.cue : null, nowMs, current ? current.key : '');
  }
}
