/** Connects the saved promos to Screen 2: picks what is active and feeds the compositor on a timer. */
import { activeCard, activeFlyer, type PromosConfig } from '../../shared/promo';
import type { OverlayCompositor } from './OverlayCompositor';
import { PromoRotation } from './promoCard';

export class PromoDriver {
  private readonly rotation = new PromoRotation();
  private readonly images = new Map<string, HTMLImageElement>();

  private image(id: string, dataUrl: string): HTMLImageElement | null {
    if (typeof Image === 'undefined') return null;
    let img = this.images.get(id);
    if (!img) {
      img = new Image();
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
    date: Date = new Date()
  ): void {
    const flyer = activeFlyer(cfg, date);
    const card = activeCard(cfg, date);
    const flyerImg = flyer ? this.image(flyer.id, flyer.dataUrl) : null;
    // a flyer that is still decoding falls back to the card for this tick
    const cue = flyer && flyerImg ? { flyer: flyerImg } : card ? { card } : null;
    const visible = this.rotation.tick(nowMs, {
      active: cfg.screenEnabled && cue !== null,
      everyMin: cfg.everyMin,
      remainingSec: ctx.remainingSec,
      transitioning: ctx.transitioning,
      busy: comp.isRequestBannerVisible(nowMs) || comp.isOsdVisible(nowMs)
    });
    comp.setPromoCue(visible ? cue : null, nowMs, flyer && flyerImg ? `f:${flyer.id}` : card ? `c:${card.title}|${card.detail}|${card.code ?? ''}` : '');
  }
}
