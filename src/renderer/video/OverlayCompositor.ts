import type { MotionLevel } from '../motion/motionLevel';
import {
  breathe,
  cardEnvelope,
  easeOutCubic,
  glowAlpha,
  smoothBass,
  stepPresence,
  sweepProgress,
  sweepX
} from './motionMath';
import type { PromoCard } from '../../shared/promo';
import { drawPromoCard, drawPromoFlyer, promoAlpha } from './promoCard';

export type OverlayCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export type VideoFramePreset =
  | 'none'
  | 'minimal-studio'
  | 'karaoke-stage'
  | 'gala-gold'
  | 'club-led'
  | 'custom';

export interface AudioVisualizerState {
  active: boolean;
  bands: { low: number; mid: number; high: number };
  spectrum?: Uint8Array | null;
  accentColor?: string;
  title?: string;
  channel?: string;
}

const TITLE_NOISE_PATTERNS: RegExp[] = [
  /[\[(]\s*(?:official\s*(?:music\s*)?(?:video|audio|visualizer|hd|4k)|video\s*oficial|audio\s*oficial|lyric(?:s)?\s*video|letra(?:\s*oficial)?|lyrics|letra|hd|full\s*hd|hq|4k(?:\s*remastered)?|8k|1080p|60\s*fps)\s*[\])]/gi,
  /\s*\|\s*(?:official\s*(?:video|audio|music\s*video)|video\s*oficial|lyrics|letra|hd|4k).*$/gi,
  /\s+(?:official\s*(?:music\s*)?(?:video|audio)|4k\s*remastered|4k|8k|1080p|60\s*fps)\s*$/gi
];

/** Strips common YouTube upload tags while keeping mix/version identifiers intact. */
export function cleanTrackTitleForOsd(rawTitle: string): string {
  let cleaned = rawTitle.trim();
  if (!cleaned) return '';
  for (const re of TITLE_NOISE_PATTERNS) {
    cleaned = cleaned.replace(re, ' ');
  }
  cleaned = cleaned
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s\-|/]+$/g, '')
    .trim();
  return cleaned || rawTitle.trim();
}

export interface OverlayConfig {
  frame: {
    enabled: boolean;
    preset: VideoFramePreset;
    customDataUrl: string | null;
    insetPercent: number;
    accentColor: string;
    titleText: string;
  };
  logo: {
    enabled: boolean;
    dataUrl: string | null;
    corner: OverlayCorner;
    scale: number;
    opacity: number;
  };
  marquee: {
    enabled: boolean;
    text: string;
    speedPxPerSec: number;
    color: string;
    bgOpacity: number;
    position: 'top' | 'bottom';
  };
  osd: {
    enabled: boolean;
    durationMs: number;
  };
  webcam: {
    enabled: boolean;
    deviceId: string;
    corner: OverlayCorner;
    scale: number;
    opacity: number;
  };
  bassGlowEnabled?: boolean;
}

export function createDefaultOverlayConfig(): OverlayConfig {
  return {
    frame: {
      enabled: false,
      preset: 'minimal-studio',
      customDataUrl: null,
      insetPercent: 8,
      accentColor: '#0EA5E9',
      titleText: ''
    },
    logo: {
      enabled: false,
      dataUrl: null,
      corner: 'top-right',
      scale: 0.14,
      opacity: 0.9
    },
    marquee: {
      enabled: false,
      text: 'Proyecta — En Vivo',
      speedPxPerSec: 110,
      color: '#F1F5F9',
      bgOpacity: 0.72,
      position: 'bottom'
    },
    osd: {
      enabled: true,
      durationMs: 6000
    },
    webcam: {
      enabled: false,
      deviceId: '',
      corner: 'bottom-right',
      scale: 0.22,
      opacity: 0.95
    },
    bassGlowEnabled: true
  };
}

function cornerCoords(
  corner: OverlayCorner,
  canvasW: number,
  canvasH: number,
  boxW: number,
  boxH: number,
  margin = 24
): { x: number; y: number } {
  const x = corner.endsWith('right') ? canvasW - boxW - margin : margin;
  const y = corner.startsWith('bottom') ? canvasH - boxH - margin : margin;
  return { x, y };
}

const UP_NEXT_FADE_IN_MS = 700;
const UP_NEXT_FADE_OUT_MS = 500;

/** Cuts `text` to `maxW` pixels with an ellipsis (canvas `maxWidth` squeezes instead). */
function fitText(ctx2d: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx2d.measureText(text).width <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx2d.measureText(`${text.slice(0, mid).trimEnd()}…`).width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}

export class OverlayCompositor {
  private readonly width: number;
  private readonly height: number;
  private canvas: HTMLCanvasElement | null = null;
  private config: OverlayConfig = createDefaultOverlayConfig();
  private logoImg: HTMLImageElement | null = null;
  private loadedLogoDataUrl: string | null = null;
  private customFrameImg: HTMLImageElement | null = null;
  private loadedFrameDataUrl: string | null = null;

  private osdTitle = '';
  private osdChannel = '';
  private osdTriggeredAtMs = -Infinity;
  /** "Pedida por la mesa 7" (Lantify request), shown for the first seconds of the song. */
  private requestBannerText = '';
  /** Second line of the banner ("Mesa 7" when the guest also gave the table). */
  private requestBannerDetail = '';
  private requestBannerAtMs = -Infinity;
  private requestBannerDurationMs = 10_000;
  /** Proyecta's own song-request QR (stand-alone mode), drawn in a free corner. */
  private requestQr: CanvasImageSource | null = null;
  private requestQrCaption = '';
  private requestQrVenue = '';
  private requestQrLogo: CanvasImageSource | null = null;

  /** "A continuación: título · artista", shown near the end of each song. */
  private upNextTitle = '';
  private upNextArtist = '';
  private upNextVisible = false;
  private upNextChangedAtMs = -Infinity;
  /** Venue promo (flyer or generated card) on the left edge, driven by `PromoRotation`. */
  private promo: { card: PromoCard } | { flyer: HTMLImageElement } | null = null;
  private promoKey = '';
  private promoStartedMs = 0;
  private promoEndedMs: number | null = null;
  /** "Reducir movimiento" (OS setting): fades only, no slide or moving bars. */
  private reducedMotion = false;

  /** Extra cards drawn last (karaoke: lyrics, singers, reactions); returns true when it drew. */
  private extraLayer:
    | ((
        ctx: CanvasRenderingContext2D,
        nowMs: number,
        w: number,
        h: number,
        safeCtx?: { promoVisible: boolean; qrVisible: boolean }
      ) => boolean)
    | null = null;

  private marqueeOffsetPx = 0;
  private lastMarqueeTickMs: number | null = null;

  /** Motion setting (see motion/motionLevel.ts): "completo" animates, "suave" only fades, "apagado" nothing. */
  private motionLevel: MotionLevel = 'completo';
  /** Smoothed low band of the audio on air, drives the edge glow. */
  private bassSmooth = 0;
  private bassInput = 0;
  private idleScreen = false;
  private lastRenderMs: number | null = null;
  /** 0..1 presence of the QR card, so it eases in and out instead of popping. */
  private qrPresence = 0;
  private qrExit: { image: CanvasImageSource; caption: string; venue: string; logo: CanvasImageSource | null } | null = null;

  constructor(width = 1280, height = 720) {
    this.width = width;
    this.height = height;
  }

  setExtraLayer(
    layer:
      | ((
          ctx: CanvasRenderingContext2D,
          nowMs: number,
          w: number,
          h: number,
          safeCtx?: { promoVisible: boolean; qrVisible: boolean }
        ) => boolean)
      | null
  ): void {
    this.extraLayer = layer;
  }

  getCanvas(): HTMLCanvasElement {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = this.width;
      this.canvas.height = this.height;
    }
    return this.canvas;
  }

  updateConfig(config: OverlayConfig): void {
    this.config = config;
    if (
      config.logo.dataUrl &&
      config.logo.dataUrl !== this.loadedLogoDataUrl &&
      typeof Image !== 'undefined'
    ) {
      this.loadedLogoDataUrl = config.logo.dataUrl;
      const img = new Image();
      img.src = config.logo.dataUrl;
      this.logoImg = img;
    } else if (!config.logo.dataUrl) {
      this.loadedLogoDataUrl = null;
      this.logoImg = null;
    }

    if (
      config.frame?.customDataUrl &&
      config.frame.customDataUrl !== this.loadedFrameDataUrl &&
      typeof Image !== 'undefined'
    ) {
      this.loadedFrameDataUrl = config.frame.customDataUrl;
      const frameImg = new Image();
      frameImg.src = config.frame.customDataUrl;
      this.customFrameImg = frameImg;
    } else if (!config.frame?.customDataUrl) {
      this.loadedFrameDataUrl = null;
      this.customFrameImg = null;
    }
  }

  getVideoInsetRect(): { x: number; y: number; w: number; h: number } {
    const frame = this.config.frame;
    if (!frame || !frame.enabled || frame.preset === 'none') {
      return { x: 0, y: 0, w: 1, h: 1 };
    }
    const pad = Math.min(0.22, Math.max(0.02, (frame.insetPercent || 8) / 100));
    return {
      x: Number(pad.toFixed(4)),
      y: Number(pad.toFixed(4)),
      w: Number((1 - pad * 2).toFixed(4)),
      h: Number((1 - pad * 2).toFixed(4))
    };
  }

  private renderVideoFrame(ctx2d: CanvasRenderingContext2D): boolean {
    const frame = this.config.frame;
    if (!frame || !frame.enabled || frame.preset === 'none') {
      return false;
    }

    const rect = this.getVideoInsetRect();
    const ix = Math.round(rect.x * this.width);
    const iy = Math.round(rect.y * this.height);
    const iw = Math.round(rect.w * this.width);
    const ih = Math.round(rect.h * this.height);

    if (
      frame.preset === 'custom' &&
      this.customFrameImg &&
      this.customFrameImg.complete &&
      this.customFrameImg.naturalWidth > 0
    ) {
      ctx2d.save();
      ctx2d.drawImage(this.customFrameImg, 0, 0, this.width, this.height);
      ctx2d.restore();
      return true;
    }

    const matteColors: Record<Exclude<VideoFramePreset, 'none' | 'custom'>, string> = {
      'minimal-studio': '#0B0D11',
      'karaoke-stage': '#0D121D',
      'gala-gold': '#0E0C0A',
      'club-led': '#07090F'
    };
    const presetKey =
      frame.preset === 'custom' ? 'minimal-studio' : (frame.preset as keyof typeof matteColors);
    const matte = matteColors[presetKey];
    const strokeCol = presetKey === 'gala-gold' ? '#D4AF37' : frame.accentColor || '#0EA5E9';

    ctx2d.save();
    // Draw 4 outer border panels leaving center window transparent so video shows inside
    ctx2d.fillStyle = matte;
    ctx2d.fillRect(0, 0, this.width, iy); // top
    ctx2d.fillRect(0, iy + ih, this.width, this.height - (iy + ih)); // bottom
    ctx2d.fillRect(0, iy, ix, ih); // left
    ctx2d.fillRect(ix + iw, iy, this.width - (ix + iw), ih); // right

    // Inner aperture border + subtle outer bevel
    ctx2d.strokeStyle = strokeCol;
    ctx2d.lineWidth = presetKey === 'minimal-studio' ? 2 : 3;
    ctx2d.strokeRect?.(ix - 1, iy - 1, iw + 2, ih + 2);

    if (presetKey === 'karaoke-stage' || presetKey === 'gala-gold') {
      ctx2d.strokeStyle = presetKey === 'gala-gold' ? 'rgba(212,175,55,0.45)' : 'rgba(248,250,252,0.22)';
      ctx2d.lineWidth = 1.5;
      ctx2d.strokeRect?.(ix - 8, iy - 8, iw + 16, ih + 16);
    } else if (presetKey === 'club-led') {
      const segs = 16;
      const segW = (iw + 12) / segs;
      for (let i = 0; i < segs; i += 1) {
        ctx2d.fillStyle = i % 2 === 0 ? strokeCol : '#F59E0B';
        ctx2d.fillRect(ix - 6 + i * segW + 2, iy - 10, Math.max(4, segW - 6), 3);
        ctx2d.fillRect(ix - 6 + i * segW + 2, iy + ih + 7, Math.max(4, segW - 6), 3);
      }
    }

    if (frame.titleText.trim() && iy >= 26) {
      ctx2d.fillStyle = '#F8FAFC';
      ctx2d.font = '700 20px Inter, sans-serif';
      ctx2d.textBaseline = 'top';
      const label = frame.titleText.trim().slice(0, 64);
      const tw = ctx2d.measureText(label).width;
      ctx2d.fillText(label, Math.max(16, (this.width - tw) / 2), Math.max(6, Math.round((iy - 22) / 2)));
    }
    ctx2d.restore();
    return true;
  }

  triggerTrackOsd(title: string, channel: string, nowMs = Date.now(), useRawTitle = false): void {
    this.osdTitle = useRawTitle ? title.trim() : cleanTrackTitleForOsd(title);
    this.osdChannel = channel;
    this.osdTriggeredAtMs = nowMs;
  }

  hideTrackOsd(): void {
    this.osdTriggeredAtMs = -Infinity;
  }

  /**
   * "Pedida por Ana": the guest's name when they gave one, otherwise the table
   * ("la mesa 7"). `detail` is a quieter second line (the table, next to a name).
   */
  triggerRequestBanner(who: string, nowMs: number, durationMs = 10_000, detail = ''): void {
    this.requestBannerText = who.trim().slice(0, 40);
    this.requestBannerDetail = detail.trim().slice(0, 30);
    this.requestBannerAtMs = nowMs;
    this.requestBannerDurationMs = durationMs;
  }

  /**
   * Shows (or hides with null) the "pide tu canción" QR card in a corner of Screen 2: the
   * venue's logo (or its name) on top, the QR, the call to action and a small
   * "Proyecta · Lantify" signature.
   */
  setRequestQr(
    image: CanvasImageSource | null,
    caption = 'Pide tu canción',
    venue: { name?: string; logo?: CanvasImageSource | null } = {}
  ): void {
    if (!image && this.requestQr) {
      this.qrExit = {
        image: this.requestQr,
        caption: this.requestQrCaption,
        venue: this.requestQrVenue,
        logo: this.requestQrLogo
      };
    } else if (image) {
      this.qrExit = null;
    }
    this.requestQr = image;
    this.requestQrCaption = caption.trim().slice(0, 32);
    this.requestQrVenue = (venue.name ?? '').trim().slice(0, 40);
    this.requestQrLogo = venue.logo ?? null;
  }

  hasRequestQr(): boolean {
    return this.requestQr !== null;
  }

  /** First corner not taken by the logo or the webcam (bottom-right preferred). */
  requestQrCorner(): OverlayCorner {
    const taken = new Set<OverlayCorner>();
    if (this.config.logo.enabled && this.config.logo.dataUrl) taken.add(this.config.logo.corner);
    if (this.config.webcam.enabled) taken.add(this.config.webcam.corner);
    const order: OverlayCorner[] = ['bottom-right', 'top-right', 'top-left'];
    return order.find((c) => !taken.has(c)) ?? 'top-left';
  }

  /** Shows a promo (null hides it with a fade). A different `key` restarts the fade-in. */
  setPromoCue(promo: { card: PromoCard } | { flyer: HTMLImageElement } | null, nowMs: number, key = ''): void {
    if (promo) {
      if (!this.promo || this.promoEndedMs !== null || key !== this.promoKey) {
        this.promo = promo;
        this.promoKey = key;
        this.promoStartedMs = nowMs;
        this.promoEndedMs = null;
      }
    } else if (this.promo && this.promoEndedMs === null) {
      this.promoEndedMs = nowMs;
    }
  }

  /** Opacity of the promo right now (0 = not drawn). */
  promoOpacity(nowMs: number): number {
    if (!this.promo) return 0;
    const a = promoAlpha(nowMs, this.promoStartedMs, this.promoEndedMs);
    if (a <= 0 && this.promoEndedMs !== null) this.promo = null;
    return a;
  }

  setReducedMotion(reduce: boolean): void {
    this.reducedMotion = reduce;
  }

  setMotionLevel(level: MotionLevel): void {
    this.motionLevel = level;
  }

  getMotionLevel(): MotionLevel {
    return this.motionLevel;
  }

  /** Per-frame inputs for the motion layer: low band (0..1) of the audio on air and whether both decks are empty. */
  setMotionInput(bass: number, idle: boolean): void {
    this.bassInput = Number.isFinite(bass) ? Math.min(1, Math.max(0, bass)) : 0;
    this.idleScreen = idle;
  }

  /**
   * Shows (or, with null, hides) the "A continuación" cue. The caller decides when (the
   * last seconds of the song); a new title while it is up only swaps the text.
   */
  setUpNextCue(next: { title: string; artist: string } | null, nowMs: number): void {
    if (next) {
      this.upNextTitle = cleanTrackTitleForOsd(next.title).slice(0, 80);
      this.upNextArtist = next.artist.trim().slice(0, 60);
      if (!this.upNextVisible) {
        this.upNextVisible = true;
        this.upNextChangedAtMs = nowMs;
      }
    } else if (this.upNextVisible) {
      this.upNextVisible = false;
      this.upNextChangedAtMs = nowMs;
    }
  }

  /** Opacity of the "A continuación" cue right now (0 = not drawn). */
  upNextOpacity(nowMs: number): number {
    if (!this.upNextTitle) return 0;
    const t = Math.max(0, nowMs - this.upNextChangedAtMs);
    if (this.upNextVisible) return Math.min(1, t / UP_NEXT_FADE_IN_MS);
    return Math.max(0, 1 - t / UP_NEXT_FADE_OUT_MS);
  }

  hideRequestBanner(): void {
    this.requestBannerAtMs = -Infinity;
  }

  /** True while the request banner is on screen (used by tests and to keep frames drawing). */
  isRequestBannerVisible(nowMs: number): boolean {
    const t = nowMs - this.requestBannerAtMs;
    return Boolean(this.requestBannerText) && t >= 0 && t <= this.requestBannerDurationMs;
  }

  /** True while the song-title OSD card is up (the promo waits for it). */
  isOsdVisible(nowMs: number): boolean {
    const t = nowMs - this.osdTriggeredAtMs;
    return this.config.osd.enabled && Boolean(this.osdTitle) && t >= 0 && t <= this.config.osd.durationMs;
  }

  /** Sober neutral perimeter vignette that breathes gently with the bass (capped at <= 0.10 alpha). */
  private renderBassGlow(ctx2d: CanvasRenderingContext2D): boolean {
    if (this.motionLevel !== 'completo' || this.reducedMotion) return false;
    if (this.config.bassGlowEnabled === false) return false;
    const alpha = glowAlpha(this.bassSmooth, 0.1);
    if (alpha < 0.008) return false;
    const hasRadial = typeof ctx2d.createRadialGradient === 'function';
    const hasLinear = typeof ctx2d.createLinearGradient === 'function';
    if (!hasRadial && !hasLinear) return false;

    ctx2d.save();
    ctx2d.globalAlpha = alpha;
    if (hasRadial) {
      const cx = this.width * 0.5;
      const cy = this.height * 0.5;
      const innerR = Math.min(this.width, this.height) * 0.36;
      const outerR = Math.hypot(cx, cy);
      const vignette = ctx2d.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(0.72, 'rgba(0, 0, 0, 0.45)');
      vignette.addColorStop(0.92, 'rgba(245, 245, 246, 0.35)');
      vignette.addColorStop(1, 'rgba(0, 0, 0, 0.85)');
      ctx2d.fillStyle = vignette;
      ctx2d.fillRect(0, 0, this.width, this.height);
    } else if (hasLinear) {
      const depth = Math.round(this.height * (0.08 + this.bassSmooth * 0.08));
      const bottom = ctx2d.createLinearGradient(0, this.height, 0, this.height - depth);
      bottom.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
      bottom.addColorStop(0.35, 'rgba(245, 245, 246, 0.35)');
      bottom.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx2d.fillStyle = bottom;
      ctx2d.fillRect(0, this.height - depth, this.width, depth);

      const top = ctx2d.createLinearGradient(0, 0, 0, depth * 0.75);
      top.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
      top.addColorStop(0.35, 'rgba(245, 245, 246, 0.35)');
      top.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx2d.fillStyle = top;
      ctx2d.fillRect(0, 0, this.width, depth * 0.75);
    }
    ctx2d.restore();
    return true;
  }

  /** A narrow diagonal band of light crossing a card once, a moment after it appears. */
  private renderCardSweep(
    ctx2d: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
    elapsedMs: number
  ): void {
    const p = sweepProgress(elapsedMs);
    if (p < 0 || typeof ctx2d.createLinearGradient !== 'function') return;
    const bandW = Math.round(h * 1.4);
    const cx = x + sweepX(p, w, bandW);
    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.roundRect(x, y, w, h, radius);
    ctx2d.clip();
    const g = ctx2d.createLinearGradient(cx - bandW / 2, y, cx + bandW / 2, y + h * 0.4);
    g.addColorStop(0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.5, 'rgba(255, 255, 255, 0.2)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx2d.fillStyle = g;
    ctx2d.fillRect(cx - bandW / 2, y, bandW, h);
    ctx2d.restore();
  }

  /** Waiting screen: the venue logo (or the Proyecta mark) centred, breathing slowly. */
  private renderIdleScreen(ctx2d: CanvasRenderingContext2D, nowMs: number): boolean {
    const cx = this.width / 2;
    const cy = this.height / 2;
    const b = this.motionLevel === 'completo' ? breathe(nowMs) : 0.5;
    const scale = 1 + 0.04 * b;
    ctx2d.save();
    ctx2d.globalAlpha = 0.5 + 0.38 * b;
    if (this.logoImg && this.logoImg.complete && this.logoImg.naturalWidth > 0) {
      const boxW = Math.round(this.width * 0.22 * scale);
      const boxH = Math.round(boxW * (this.logoImg.naturalHeight / this.logoImg.naturalWidth));
      ctx2d.drawImage(this.logoImg, cx - boxW / 2, cy - boxH / 2, boxW, boxH);
    } else {
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillStyle = '#F8FAFC';
      ctx2d.font = `800 ${Math.round(64 * scale)}px Inter, sans-serif`;
      ctx2d.fillText('Proyecta', cx, cy);
      ctx2d.fillStyle = '#FF4FA8';
      ctx2d.beginPath();
      ctx2d.arc(cx - 14, cy + 52, 5, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.fillStyle = '#22E1F0';
      ctx2d.beginPath();
      ctx2d.arc(cx + 2, cy + 52, 5, 0, Math.PI * 2);
      ctx2d.fill();
    }
    ctx2d.restore();
    return true;
  }

  private renderAudioVisualizer(
    ctx2d: CanvasRenderingContext2D,
    nowMs: number,
    vis: AudioVisualizerState
  ): void {
    const rect = this.getVideoInsetRect();
    const ix = Math.round(rect.x * this.width);
    const iy = Math.round(rect.y * this.height);
    const iw = Math.round(rect.w * this.width);
    const ih = Math.round(rect.h * this.height);
    const accent = vis.accentColor || '#0EA5E9';

    ctx2d.save();
    ctx2d.beginPath();
    ctx2d.roundRect(ix, iy, iw, ih, 0);
    ctx2d.clip();

    // Deep obsidian stage fill
    ctx2d.fillStyle = '#08090C';
    ctx2d.fillRect(ix, iy, iw, ih);

    // Bass-reactive radial backdrop glow when CanvasGradient is available
    if (typeof ctx2d.createRadialGradient === 'function') {
      const cx = ix + iw * 0.5;
      const cy = iy + ih * 0.52;
      const pulseR = Math.max(120, iw * (0.28 + vis.bands.low * 0.24));
      const grad = ctx2d.createRadialGradient(cx, cy, 8, cx, cy, pulseR);
      grad.addColorStop(0, `${accent}33`);
      grad.addColorStop(0.55, 'rgba(15, 17, 23, 0.35)');
      grad.addColorStop(1, 'rgba(8, 9, 12, 0)');
      ctx2d.fillStyle = grad;
      ctx2d.fillRect(ix, iy, iw, ih);
    }

    // Center horizon hairline
    const centerY = iy + Math.round(ih * 0.54);
    ctx2d.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx2d.fillRect(ix + 48, centerY, iw - 96, 1);

    // 48 mirrored reactive spectrum bars
    const barCount = 48;
    const usableW = Math.max(200, iw - 120);
    const gap = 4;
    const barW = Math.max(4, (usableW - gap * (barCount - 1)) / barCount);
    const startX = ix + Math.round((iw - (barCount * barW + (barCount - 1) * gap)) / 2);
    const maxBarH = Math.round(ih * 0.26);
    const spectrum = vis.spectrum;

    for (let i = 0; i < barCount; i += 1) {
      const binIdx = spectrum && spectrum.length > 0
        ? Math.min(spectrum.length - 1, Math.floor((i / barCount) * Math.min(180, spectrum.length)))
        : 0;
      const specVal = spectrum && spectrum.length > 0 ? spectrum[binIdx] / 255 : 0;
      const waveFallback =
        0.12 +
        Math.abs(Math.sin(nowMs * 0.004 + i * 0.28)) *
          (0.25 + vis.bands.low * 0.45 + vis.bands.mid * 0.3);
      const energy = Math.min(1, Math.max(0.06, specVal > 0.01 ? specVal : waveFallback));
      const bh = Math.max(4, Math.round(energy * maxBarH));
      const bx = startX + i * (barW + gap);

      ctx2d.fillStyle = i % 3 === 0 ? accent : 'rgba(226, 232, 240, 0.78)';
      ctx2d.fillRect(bx, centerY - bh, barW, bh);
      ctx2d.fillStyle = i % 3 === 0 ? `${accent}55` : 'rgba(148, 163, 184, 0.28)';
      ctx2d.fillRect(bx, centerY + 2, barW, Math.max(2, Math.round(bh * 0.55)));
    }

    // Track caption above center line
    const caption = cleanTrackTitleForOsd(vis.title || '');
    if (caption) {
      ctx2d.fillStyle = '#F8FAFC';
      ctx2d.font = '700 22px Inter, sans-serif';
      ctx2d.textBaseline = 'bottom';
      const sliced = caption.slice(0, 62);
      const tw = ctx2d.measureText(sliced).width;
      ctx2d.fillText(sliced, ix + Math.max(24, (iw - tw) / 2), iy + Math.round(ih * 0.22));
    }
    if (vis.channel) {
      ctx2d.fillStyle = '#94A3B8';
      ctx2d.font = '500 14px Inter, sans-serif';
      ctx2d.textBaseline = 'top';
      const cw = ctx2d.measureText(vis.channel).width;
      ctx2d.fillText(vis.channel, ix + Math.max(24, (iw - cw) / 2), iy + Math.round(ih * 0.23) + 6);
    }

    ctx2d.restore();
  }

  render(
    ctx2d: CanvasRenderingContext2D,
    nowMs: number,
    webcamVideo?: HTMLVideoElement | null,
    audioVisualizer?: AudioVisualizerState | null
  ): boolean {
    ctx2d.clearRect(0, 0, this.width, this.height);
    let drewAnything = false;
    const level = this.motionLevel;
    const dtMs = this.lastRenderMs === null ? 16 : nowMs - this.lastRenderMs;
    this.lastRenderMs = nowMs;
    this.bassSmooth = smoothBass(this.bassSmooth, this.bassInput, dtMs);
    this.qrPresence = level === 'apagado'
      ? (this.requestQr ? 1 : 0)
      : stepPresence(this.qrPresence, this.requestQr !== null, dtMs);

    if (audioVisualizer?.active) {
      this.renderAudioVisualizer(ctx2d, nowMs, audioVisualizer);
      drewAnything = true;
    }
    if (this.renderVideoFrame(ctx2d)) {
      drewAnything = true;
    }
    if (this.idleScreen && !audioVisualizer?.active && this.renderIdleScreen(ctx2d, nowMs)) {
      drewAnything = true;
    }
    if (level === 'completo' && this.renderBassGlow(ctx2d)) {
      drewAnything = true;
    }

    // 1. Webcam PiP
    if (
      this.config.webcam.enabled &&
      webcamVideo &&
      webcamVideo.readyState >= 2 &&
      webcamVideo.videoWidth > 0
    ) {
      const boxW = Math.round(this.width * this.config.webcam.scale);
      const boxH = Math.round(boxW * (webcamVideo.videoHeight / webcamVideo.videoWidth));
      const { x, y } = cornerCoords(this.config.webcam.corner, this.width, this.height, boxW, boxH);
      ctx2d.save();
      ctx2d.globalAlpha = this.config.webcam.opacity;
      ctx2d.beginPath();
      ctx2d.roundRect(x, y, boxW, boxH, 12);
      ctx2d.clip();
      ctx2d.drawImage(webcamVideo, x, y, boxW, boxH);
      ctx2d.restore();
      drewAnything = true;
    }

    // 2. Logo overlay
    if (this.config.logo.enabled && this.logoImg && this.logoImg.complete && this.logoImg.naturalWidth > 0) {
      const boxW = Math.round(this.width * this.config.logo.scale);
      const boxH = Math.round(boxW * (this.logoImg.naturalHeight / this.logoImg.naturalWidth));
      const { x, y } = cornerCoords(this.config.logo.corner, this.width, this.height, boxW, boxH);
      ctx2d.save();
      ctx2d.globalAlpha = this.config.logo.opacity;
      ctx2d.drawImage(this.logoImg, x, y, boxW, boxH);
      ctx2d.restore();
      drewAnything = true;
    }

    // 3. Marquee ticker
    if (this.config.marquee.enabled && this.config.marquee.text.trim().length > 0) {
      if (this.lastMarqueeTickMs === null) {
        this.marqueeOffsetPx = this.width;
      } else {
        const dtSec = Math.max(0, (nowMs - this.lastMarqueeTickMs) / 1000);
        this.marqueeOffsetPx -= this.config.marquee.speedPxPerSec * dtSec;
      }
      this.lastMarqueeTickMs = nowMs;

      const barH = 44;
      const barY = this.config.marquee.position === 'top' ? 0 : this.height - barH;
      ctx2d.save();
      ctx2d.fillStyle = `rgba(11, 14, 20, ${this.config.marquee.bgOpacity})`;
      ctx2d.fillRect(0, barY, this.width, barH);
      ctx2d.font = '600 22px Inter, sans-serif';
      ctx2d.textBaseline = 'top';
      ctx2d.fillStyle = this.config.marquee.color;

      const textWidth = ctx2d.measureText(this.config.marquee.text).width;
      if (this.marqueeOffsetPx < -textWidth) {
        this.marqueeOffsetPx = this.width;
      }
      ctx2d.fillText(this.config.marquee.text, this.marqueeOffsetPx, barY + 10);
      ctx2d.restore();
      drewAnything = true;
    } else {
      this.lastMarqueeTickMs = null;
    }

    // 4. Track OSD banner
    const elapsedOsd = nowMs - this.osdTriggeredAtMs;
    if (this.config.osd.enabled && elapsedOsd >= 0 && elapsedOsd <= this.config.osd.durationMs && this.osdTitle) {
      const env = cardEnvelope(elapsedOsd, this.config.osd.durationMs, level, 420, 450);
      const alpha = env.alpha;

      ctx2d.save();
      ctx2d.globalAlpha = alpha;
      const boxW = Math.min(this.width - 80, 620);
      const boxH = 74;
      const x = 32;
      const y = this.height - boxH - 58 + env.rise * 16;
      ctx2d.fillStyle = 'rgba(8, 9, 12, 0.88)';
      ctx2d.beginPath();
      ctx2d.roundRect(x, y, boxW, boxH, 10);
      ctx2d.fill();

      ctx2d.fillStyle = '#0EA5E9';
      ctx2d.font = '700 13px Inter, sans-serif';
      ctx2d.textBaseline = 'top';
      ctx2d.fillText('AHORA SUENA', x + 16, y + 12);

      ctx2d.fillStyle = '#F8FAFC';
      ctx2d.font = '600 18px Inter, sans-serif';
      ctx2d.fillText(this.osdTitle.slice(0, 56), x + 16, y + 30);

      ctx2d.fillStyle = '#94A3B8';
      ctx2d.font = '400 13px Inter, sans-serif';
      ctx2d.fillText(this.osdChannel, x + 16, y + 52);
      if (level === 'completo') this.renderCardSweep(ctx2d, x, y, boxW, boxH, 10, elapsedOsd);
      ctx2d.restore();
      drewAnything = true;
    }

    // 4b. "A continuación": a quiet card in the OSD slot (above the OSD if both are up)
    const upNextAlpha = this.upNextOpacity(nowMs);
    if (upNextAlpha > 0) {
      const osdUp =
        this.config.osd.enabled && elapsedOsd >= 0 && elapsedOsd <= this.config.osd.durationMs && Boolean(this.osdTitle);
      const t = Math.max(0, nowMs - this.upNextChangedAtMs);
      const ease = this.upNextVisible ? 1 - Math.pow(1 - Math.min(1, t / UP_NEXT_FADE_IN_MS), 3) : 1;
      const slide = this.reducedMotion || level !== 'completo' ? 0 : (1 - ease) * 28;
      const boxH = 62;
      const maxBoxW = Math.min(this.width - 64, 560);
      const textX = 22;
      ctx2d.save();
      ctx2d.globalAlpha = upNextAlpha * 0.96;
      ctx2d.textBaseline = 'alphabetic';
      ctx2d.font = '600 19px Inter, sans-serif';
      const line = this.upNextArtist && !this.upNextTitle.toLowerCase().includes(this.upNextArtist.toLowerCase())
        ? `${this.upNextTitle} · ${this.upNextArtist}`
        : this.upNextTitle;
      const fitted = fitText(ctx2d, line, maxBoxW - textX - 18);
      const boxW = Math.max(220, Math.min(maxBoxW, ctx2d.measureText(fitted).width + textX + 20));
      const x = 32 - slide;
      let y = this.height - boxH - 58;
      if (osdUp) y -= 74 + 12;
      ctx2d.fillStyle = 'rgba(8, 9, 12, 0.82)';
      ctx2d.beginPath();
      ctx2d.roundRect(x, y, boxW, boxH, 12);
      ctx2d.fill();
      const edge = ctx2d.createLinearGradient(x, y, x, y + boxH);
      edge.addColorStop(0, '#22E1F0');
      edge.addColorStop(1, '#FF4FA8');
      ctx2d.fillStyle = edge;
      ctx2d.beginPath();
      ctx2d.roundRect(x, y, 4, boxH, [12, 0, 0, 12]);
      ctx2d.fill();
      ctx2d.fillStyle = '#22E1F0';
      ctx2d.font = '700 12px Inter, sans-serif';
      ctx2d.fillText('A CONTINUACIÓN', x + textX, y + 23);
      ctx2d.fillStyle = '#F8FAFC';
      ctx2d.font = '600 19px Inter, sans-serif';
      ctx2d.fillText(fitted, x + textX, y + 47);
      ctx2d.restore();
      drewAnything = true;
    }

    // 4c. Venue promo: left edge, vertically centred (clear of the QR corners, the OSD and the marquee)
    let promoA = this.promoOpacity(nowMs);
    // motion off: the promo appears and leaves without a fade
    if (level === 'apagado' && this.promo) promoA = this.promoEndedMs === null || nowMs < this.promoEndedMs ? 1 : 0;
    const promoVisible = Boolean(this.promo && promoA > 0);
    if (promoVisible && this.promo) {
      const t = Math.max(0, nowMs - this.promoStartedMs);
      const ease = 1 - Math.pow(1 - Math.min(1, t / 450), 3);
      const slide = this.reducedMotion || level !== 'completo' ? 0 : (1 - ease) * 36;
      const cy = this.height / 2;
      if ('card' in this.promo) drawPromoCard(ctx2d, this.promo.card, 40, cy, promoA, slide);
      else drawPromoFlyer(ctx2d, this.promo.flyer, 40, cy, this.width * 0.3, this.height * 0.5, promoA, slide);
      drewAnything = true;
    }

    // 5. Song-request QR card: venue logo (or name), the QR, the call to action and a small
    //    "Proyecta · Lantify" signature, in a free corner
    const qrImage = this.requestQr ?? this.qrExit?.image ?? null;
    const qrVisible = Boolean(qrImage && this.qrPresence > 0.003);
    if (qrVisible && qrImage) {
      const qrCaption = this.requestQr ? this.requestQrCaption : this.qrExit?.caption ?? '';
      const qrVenue = this.requestQr ? this.requestQrVenue : this.qrExit?.venue ?? '';
      const qrLogo = this.requestQr ? this.requestQrLogo : this.qrExit?.logo ?? null;
      const qrEase = easeOutCubic(this.qrPresence);
      const size = Math.round(Math.min(this.width, this.height) * 0.2);
      const pad = 10;
      const boxW = size + pad * 2;
      const logo = qrLogo;
      const venue = qrVenue;
      const headH = logo ? Math.round(size * 0.26) + 8 : venue ? 26 : 0;
      const captionH = qrCaption ? 24 : 0;
      const footH = 16;
      const boxH = pad + headH + size + captionH + footH + 6;
      const corner = this.requestQrCorner();
      let { x, y } = cornerCoords(corner, this.width, this.height, boxW, boxH);
      if (corner.startsWith('bottom') && this.config.marquee.enabled && this.config.marquee.position === 'bottom') {
        y -= 48;
      }
      if (corner.startsWith('top') && this.config.marquee.enabled && this.config.marquee.position === 'top') {
        y += 48;
      }
      if (level === 'completo') y += (corner.startsWith('bottom') ? 1 : -1) * (1 - qrEase) * 18;
      ctx2d.save();
      ctx2d.globalAlpha = qrEase;
      ctx2d.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx2d.shadowBlur = 18;
      ctx2d.fillStyle = '#FFFFFF';
      ctx2d.beginPath();
      ctx2d.roundRect(x, y, boxW, boxH, 14);
      ctx2d.fill();
      ctx2d.shadowBlur = 0;
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      let cy = y + pad;
      // Order, top to bottom: call to action, the QR, venue logo (or name), signature.
      if (qrCaption) {
        ctx2d.fillStyle = '#0B0B0D';
        ctx2d.font = '700 15px Inter, sans-serif';
        ctx2d.fillText(qrCaption, x + boxW / 2, cy + captionH / 2 + 2, boxW - 12);
        cy += captionH;
      }
      ctx2d.imageSmoothingEnabled = false;
      ctx2d.drawImage(qrImage, x + pad, cy, size, size);
      cy += size;
      if (logo) {
        // Logo fitted inside the footer band, keeping its proportions
        const lw = (logo as { width?: number }).width || 1;
        const lh = (logo as { height?: number }).height || 1;
        const maxW = boxW - pad * 2;
        const maxH = headH - 8;
        const scale = Math.min(maxW / lw, maxH / lh);
        const dw = lw * scale;
        const dh = lh * scale;
        ctx2d.imageSmoothingEnabled = true;
        ctx2d.drawImage(logo, x + (boxW - dw) / 2, cy + 8 + (maxH - dh) / 2, dw, dh);
        cy += headH;
      } else if (venue) {
        ctx2d.fillStyle = '#0B0B0D';
        ctx2d.font = '800 16px Inter, sans-serif';
        ctx2d.fillText(venue, x + boxW / 2, cy + 16, boxW - pad * 2);
        cy += headH;
      }
      // Signature: tiny, grey, with the brand dots (pink record, cyan screen)
      ctx2d.font = '600 9.5px Inter, sans-serif';
      const sig = 'Proyecta · by Lantify';
      const sw = ctx2d.measureText(sig).width;
      const sx = x + boxW / 2 - sw / 2;
      const sy = cy + footH / 2;
      ctx2d.fillStyle = '#FF4FA8';
      ctx2d.beginPath();
      ctx2d.arc(sx - 10, sy, 2.5, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.fillStyle = '#22E1F0';
      ctx2d.beginPath();
      ctx2d.arc(sx - 4, sy, 2.5, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.fillStyle = '#6B6B76';
      ctx2d.fillText(sig, x + boxW / 2 + 3, sy, boxW - 24);
      ctx2d.restore();
      drewAnything = true;
    }

    // 6. Song request banner, above the OSD slot (bottom-left): a dark glass card with a
    //    cyan→pink edge, a small live equaliser, "PEDIDA POR" and the guest's name
    if (this.isRequestBannerVisible(nowMs)) {
      const t = nowMs - this.requestBannerAtMs;
      const env = cardEnvelope(t, this.requestBannerDurationMs, level, 420, 450);
      const ease = 1 - env.rise;
      const alpha = env.alpha;
      ctx2d.save();
      ctx2d.globalAlpha = alpha;
      ctx2d.textBaseline = 'alphabetic';
      ctx2d.font = '800 26px Inter, sans-serif';
      const nameW = ctx2d.measureText(this.requestBannerText).width;
      ctx2d.font = '700 12px Inter, sans-serif';
      const label = this.requestBannerDetail ? `PEDIDA POR  ·  ${this.requestBannerDetail.toUpperCase()}` : 'PEDIDA POR';
      const labelW = ctx2d.measureText(label).width;
      const boxH = 68;
      const iconW = 56;
      const boxW = Math.min(this.width - 64, Math.max(nameW, labelW) + iconW + 36);
      const x = 32 - (1 - ease) * (level === 'completo' ? 40 : 0);
      const y = this.height - 74 - 58 - boxH - 14;
      // Card
      ctx2d.fillStyle = 'rgba(8, 9, 12, 0.9)';
      ctx2d.beginPath();
      ctx2d.roundRect(x, y, boxW, boxH, 16);
      ctx2d.fill();
      // Brand edge
      const edge = ctx2d.createLinearGradient(x, y, x, y + boxH);
      edge.addColorStop(0, '#22E1F0');
      edge.addColorStop(1, '#FF4FA8');
      ctx2d.fillStyle = edge;
      ctx2d.beginPath();
      ctx2d.roundRect(x, y, 5, boxH, [16, 0, 0, 16]);
      ctx2d.fill();
      // Live equaliser in a round badge
      const cx = x + 18 + 18;
      const cyc = y + boxH / 2;
      ctx2d.fillStyle = 'rgba(255, 79, 168, 0.16)';
      ctx2d.beginPath();
      ctx2d.arc(cx, cyc, 18, 0, Math.PI * 2);
      ctx2d.fill();
      ctx2d.fillStyle = '#FF4FA8';
      for (let i = 0; i < 4; i += 1) {
        const h = 6 + Math.abs(Math.sin(nowMs / 170 + i * 1.3)) * 12;
        ctx2d.beginPath();
        ctx2d.roundRect(cx - 9 + i * 5, cyc - h / 2, 3, h, 1.5);
        ctx2d.fill();
      }
      // Text
      const tx = x + iconW + 8;
      ctx2d.fillStyle = '#22E1F0';
      ctx2d.font = '700 12px Inter, sans-serif';
      ctx2d.fillText(label, tx, y + 26, boxW - iconW - 24);
      ctx2d.fillStyle = '#F8FAFC';
      ctx2d.font = '800 26px Inter, sans-serif';
      ctx2d.fillText(this.requestBannerText, tx, y + 54, boxW - iconW - 24);
      ctx2d.restore();
      drewAnything = true;
    }

    if (this.extraLayer && this.extraLayer(ctx2d, nowMs, this.width, this.height, { promoVisible, qrVisible })) {
      drewAnything = true;
    }
    return drewAnything;
  }
}

