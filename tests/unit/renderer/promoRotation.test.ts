import { describe, expect, it } from 'vitest';
import { drawPromoCard, PROMO_SHOW_MS, PromoRotation, promoAlpha } from '../../../src/renderer/video/promoCard';
import { fitWithin } from '../../../src/renderer/video/flyerImage';
import { OverlayCompositor } from '../../../src/renderer/video/OverlayCompositor';

const MIN = 60_000;
const base = { active: true, everyMin: 10, remainingSec: 120, transitioning: false };

describe('PromoRotation', () => {
  it('appears after N minutes for 12 s, then waits another N minutes', () => {
    const r = new PromoRotation();
    expect(r.tick(0, base)).toBe(false);
    expect(r.tick(9 * MIN, base)).toBe(false);
    expect(r.tick(10 * MIN, base)).toBe(true);
    expect(r.tick(10 * MIN + PROMO_SHOW_MS - 1, base)).toBe(true);
    expect(r.tick(10 * MIN + PROMO_SHOW_MS, base)).toBe(false);
    expect(r.tick(19 * MIN, base)).toBe(false);
    expect(r.tick(22 * MIN + PROMO_SHOW_MS, base)).toBe(true);
  });
  it('does not start unless all 12 s fit before the last 20 s of the song', () => {
    const r = new PromoRotation();
    r.tick(0, base);
    expect(r.tick(10 * MIN, { ...base, remainingSec: 31 })).toBe(false);
    expect(r.tick(10 * MIN + 1000, { ...base, remainingSec: 33 })).toBe(true);
  });
  it('does not start during a transition and is cut by one', () => {
    const r = new PromoRotation();
    r.tick(0, base);
    expect(r.tick(10 * MIN, { ...base, transitioning: true })).toBe(false);
    expect(r.tick(10 * MIN + 500, base)).toBe(true);
    expect(r.tick(10 * MIN + 2000, { ...base, transitioning: true })).toBe(false);
  });
  it('hides when the song reaches its last 20 s', () => {
    const r = new PromoRotation();
    r.tick(0, base);
    expect(r.tick(10 * MIN, base)).toBe(true);
    expect(r.tick(10 * MIN + 1000, { ...base, remainingSec: 20 })).toBe(false);
  });
  it('never shows when there is nothing to show', () => {
    const r = new PromoRotation();
    r.tick(0, { ...base, active: false });
    expect(r.tick(11 * MIN, { ...base, active: false })).toBe(false);
  });
});

describe('promo drawing', () => {
  it('fades in and out', () => {
    expect(promoAlpha(0, 0, null)).toBe(0);
    expect(promoAlpha(1000, 0, null)).toBe(1);
    expect(promoAlpha(1000, 0, 1000)).toBe(1);
    expect(promoAlpha(2000, 0, 1000)).toBe(0);
  });
  it('the compositor keeps the promo until its fade-out ends', () => {
    const c = new OverlayCompositor(1280, 720);
    c.setPromoCue({ card: { kind: 'card', type: 'text', title: 'Hola', detail: '' } }, 0, 'a');
    expect(c.promoOpacity(1000)).toBe(1);
    c.setPromoCue(null, 1000);
    expect(c.promoOpacity(1200)).toBeGreaterThan(0);
    expect(c.promoOpacity(2000)).toBe(0);
  });
  it('draws a card without throwing', () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      { measureText: (t: string) => ({ width: t.length * 10 }), createLinearGradient: () => ({ addColorStop: () => undefined }) },
      { get: (t, k) => (k in t ? (t as never)[k] : () => calls.push(String(k))), set: () => true }
    ) as unknown as CanvasRenderingContext2D;
    drawPromoCard(ctx, { kind: 'card', type: 'coupon', title: 'Cupón de bienvenida', detail: 'Presenta este código en la caja para tu descuento.', code: 'LANTIFY10', until: '2026-12-20T04:59:59.999Z' }, 40, 360, 1, 0);
    expect(calls).toContain('fillText');
  });
});

describe('fitWithin', () => {
  it('scales the longer side down to 1080 and never up', () => {
    expect(fitWithin(2160, 1080)).toEqual({ w: 1080, h: 540 });
    expect(fitWithin(1000, 4000)).toEqual({ w: 270, h: 1080 });
    expect(fitWithin(800, 600)).toEqual({ w: 800, h: 600 });
  });
});
