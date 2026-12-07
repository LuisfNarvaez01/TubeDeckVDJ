import { describe, it, expect, vi } from 'vitest';
import {
  OverlayCompositor,
  cleanTrackTitleForOsd,
  createDefaultOverlayConfig
} from '../../../src/renderer/video/OverlayCompositor';

function createMockCtx2d(): CanvasRenderingContext2D {
  return {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    strokeRect: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: 'top'
  } as unknown as CanvasRenderingContext2D;
}

describe('OverlayCompositor', () => {
  it('displays track OSD for 6000ms and hides it afterward', () => {
    const compositor = new OverlayCompositor(1280, 720);
    const ctx = createMockCtx2d();

    compositor.triggerTrackOsd('Track 1', 'Artist', 1000);
    const drawnDuring = compositor.render(ctx, 3000);
    expect(drawnDuring).toBe(true);
    expect(ctx.fillText).toHaveBeenCalled();

    const clearCallsBefore = (ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.length;
    const drawnAfter = compositor.render(ctx, 8000);
    expect(drawnAfter).toBe(false);
    expect((ctx.fillText as ReturnType<typeof vi.fn>).mock.calls.length).toBe(clearCallsBefore);
  });

  it('advances marquee scroll position proportionally to speedPxPerSec * deltaSec', () => {
    const compositor = new OverlayCompositor(1280, 720);
    const ctx = createMockCtx2d();
    const cfg = createDefaultOverlayConfig();
    cfg.marquee = {
      enabled: true,
      text: 'FIESTA EN VIVO',
      speedPxPerSec: 120,
      color: '#00D4FF',
      bgOpacity: 0.7,
      position: 'bottom'
    };
    compositor.updateConfig(cfg);

    compositor.render(ctx, 1000);
    compositor.render(ctx, 2000);

    const calls = (ctx.fillText as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls.length).toBeGreaterThanOrEqual(2);
    const firstX = calls[0][1] as number;
    const secondX = calls[1][1] as number;
    expect(firstX - secondX).toBeCloseTo(120, 1);
  });

  it('computes inner video rect and draws outer frame borders when frame preset is enabled', () => {
    const compositor = new OverlayCompositor(1280, 720);
    const ctx = createMockCtx2d();

    expect(compositor.getVideoInsetRect()).toEqual({ x: 0, y: 0, w: 1, h: 1 });

    const cfg = createDefaultOverlayConfig();
    cfg.frame = {
      enabled: true,
      preset: 'karaoke-stage',
      customDataUrl: null,
      insetPercent: 10,
      accentColor: '#0EA5E9',
      titleText: 'Viernes Karaoke'
    };
    compositor.updateConfig(cfg);

    expect(compositor.getVideoInsetRect()).toEqual({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
    const drew = compositor.render(ctx, 1000);
    expect(drew).toBe(true);
    expect(ctx.fillRect).toHaveBeenCalledTimes(4);
    expect(ctx.strokeRect).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith('Viernes Karaoke', expect.any(Number), expect.any(Number));
  });

  it('strips YouTube boilerplate tags from OSD titles while rendering audio-only reactive visualizer', () => {
    expect(cleanTrackTitleForOsd('Karol G - Provenza (Official Video) [4K]')).toBe(
      'Karol G - Provenza'
    );
    expect(cleanTrackTitleForOsd('Queen - Don\'t Stop Me Now (Club Remix) [Official Audio]')).toBe(
      'Queen - Don\'t Stop Me Now (Club Remix)'
    );

    const compositor = new OverlayCompositor(1280, 720);
    const ctx = createMockCtx2d();
    const drew = compositor.render(ctx, 2000, null, {
      active: true,
      bands: { low: 0.8, mid: 0.5, high: 0.3 },
      spectrum: new Uint8Array([200, 160, 120, 80]),
      accentColor: '#0EA5E9',
      title: 'Daft Punk - Instant Crush (Lyrics) [HD]',
      channel: 'Daft Punk'
    });
    expect(drew).toBe(true);
    expect(ctx.clip).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith(
      'Daft Punk - Instant Crush',
      expect.any(Number),
      expect.any(Number)
    );
  });

  it('draws the request QR card top to bottom: call to action, QR, venue name, signature', () => {
    const compositor = new OverlayCompositor(1280, 720);
    const ctx = createMockCtx2d();
    (ctx as unknown as { arc: () => void }).arc = vi.fn();
    const order: string[] = [];
    const qr = { width: 100, height: 100 } as unknown as CanvasImageSource;
    (ctx.fillText as ReturnType<typeof vi.fn>).mockImplementation((t: string) => order.push(`text:${t}`));
    (ctx.drawImage as ReturnType<typeof vi.fn>).mockImplementation((img: unknown) => {
      if (img === qr) order.push('qr');
    });
    compositor.setRequestQr(qr, 'Pide tu canción', { name: 'Bar Luna' });
    compositor.render(ctx, 1000);
    expect(order).toEqual([
      'text:Pide tu canción',
      'qr',
      'text:Bar Luna',
      'text:Proyecta · by Lantify'
    ]);
  });

  it('draws a sober neutral vignette on bass without cyan/pink and respects bassGlowEnabled and motionLevel', () => {
    const colorStops: string[] = [];
    const alphas: number[] = [];

    const makeCtx = () => {
      const ctx = createMockCtx2d() as CanvasRenderingContext2D & {
        createRadialGradient: () => { addColorStop: (offset: number, color: string) => void };
        createLinearGradient: () => { addColorStop: (offset: number, color: string) => void };
      };
      let currentAlpha = 1;
      Object.defineProperty(ctx, 'globalAlpha', {
        get: () => currentAlpha,
        set: (v: number) => {
          currentAlpha = v;
          alphas.push(v);
        }
      });
      const gradMock = {
        addColorStop: vi.fn((_offset: number, color: string) => {
          colorStops.push(color);
        })
      };
      ctx.createRadialGradient = vi.fn(() => gradMock);
      ctx.createLinearGradient = vi.fn(() => gradMock);
      return ctx;
    };

    const compositor = new OverlayCompositor(1280, 720);
    const ctx = makeCtx();
    compositor.setMotionInput(1, false);
    compositor.render(ctx, 1000);
    compositor.render(ctx, 1080);
    const drew = compositor.render(ctx, 1160);
    expect(drew).toBe(true);

    const forbidden = ['#22E1F0', '#FF4FA8', '34, 225, 240', '255, 79, 168'];
    for (const stop of colorStops) {
      for (const f of forbidden) {
        expect(stop.toLowerCase()).not.toContain(f.toLowerCase());
      }
    }
    expect(colorStops.some((c) => c.includes('245, 245, 246'))).toBe(true);
    expect(alphas.length).toBeGreaterThan(0);
    expect(Math.max(...alphas)).toBeLessThanOrEqual(0.1);

    // motionLevel: suave and apagado must not draw the reactive vignette
    compositor.setMotionLevel('suave');
    expect(compositor.render(ctx, 1240)).toBe(false);
    compositor.setMotionLevel('apagado');
    expect(compositor.render(ctx, 1320)).toBe(false);

    // bassGlowEnabled = false disables it even in completo
    compositor.setMotionLevel('completo');
    const cfg = createDefaultOverlayConfig();
    cfg.bassGlowEnabled = false;
    compositor.updateConfig(cfg);
    expect(compositor.render(ctx, 1400)).toBe(false);
  });
});

