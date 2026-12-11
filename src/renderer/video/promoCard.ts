/**
 * Screen 2 promo: when it shows (every N minutes for 12 s, never in the last 20 s of a song
 * or during a transition) and how the generated card is drawn on the canvas.
 */
import { PROMO_BADGE, type PromoCard } from '../../shared/promo';

export const PROMO_SHOW_MS = 12_000;
/** The promo never stays up in the last seconds of a song. */
export const PROMO_END_GUARD_SEC = 20;
const PROMO_FADE_MS = 450;

export interface PromoRotationInput {
  /** Is there something to show (an active flyer or card) and is it switched on? */
  active: boolean;
  everyMin: number;
  /** Optional custom display duration (ms); defaults to PROMO_SHOW_MS (12 s). */
  showMs?: number;
  /** Seconds left in the song on air; null when unknown (then it only waits for the timer). */
  remainingSec: number | null;
  transitioning: boolean;
  /** The request banner or the song OSD is on screen: a promo does not start over them. */
  busy?: boolean;
}

/**
 * Decides, tick by tick, whether the promo is up. The first appearance comes one interval
 * after Proyecta starts; later ones, one interval after the previous one ended. A start is
 * delayed until the whole show window fits before the last 20 s of the song, and a transition or the
 * end guard cuts it short.
 */
export class PromoRotation {
  private nextAtMs: number | null = null;
  private shownAtMs: number | null = null;

  /** Returns true while the promo should be visible. */
  tick(nowMs: number, input: PromoRotationInput): boolean {
    const intervalMs = Math.max(1, input.everyMin) * 60_000;
    const showMs = Math.max(3000, Math.min(60_000, input.showMs ?? PROMO_SHOW_MS));
    if (this.nextAtMs === null) this.nextAtMs = nowMs + intervalMs;
    if (!input.active) {
      this.shownAtMs = null;
      return false;
    }
    const guardOk =
      !input.transitioning &&
      !input.busy &&
      (input.remainingSec === null || input.remainingSec > PROMO_END_GUARD_SEC);
    if (this.shownAtMs !== null) {
      const over = nowMs - this.shownAtMs >= showMs;
      const cut = input.transitioning || (input.remainingSec !== null && input.remainingSec <= PROMO_END_GUARD_SEC);
      if (over || cut) {
        this.shownAtMs = null;
        this.nextAtMs = nowMs + intervalMs;
        return false;
      }
      return true;
    }
    const roomForAll = input.remainingSec === null || input.remainingSec > PROMO_END_GUARD_SEC + showMs / 1000;
    if (nowMs >= this.nextAtMs && guardOk && roomForAll) {
      this.shownAtMs = nowMs;
      return true;
    }
    return false;
  }
}

/** Fade (0..1) for a promo that started at `startedMs` and is shown until `endsMs` (null = still up). */
export function promoAlpha(nowMs: number, startedMs: number, endsMs: number | null): number {
  const inA = Math.min(1, Math.max(0, (nowMs - startedMs) / PROMO_FADE_MS));
  if (endsMs === null) return inA;
  return Math.min(inA, Math.max(0, 1 - (nowMs - endsMs) / PROMO_FADE_MS));
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = words[i];
      if (lines.length === maxLines) break;
    } else {
      line = test;
    }
  }
  if (lines.length < maxLines && line) lines.push(line);
  const used = lines.join(' ').split(/\s+/).length;
  if (used < words.length && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.trimEnd()}…`;
  }
  return lines;
}

function untilText(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `Hasta el ${d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}`;
}

/** Height the card needs for its content (used to centre it on the left edge). */
export function drawPromoCard(
  ctx: CanvasRenderingContext2D,
  card: PromoCard,
  x: number,
  centerY: number,
  alpha: number,
  slidePx: number,
  accentFallback = '#22E1F0'
): void {
  const w = 440;
  const pad = 26;
  const accent = card.accent ?? accentFallback;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.font = '800 30px Inter, sans-serif';
  const titleLines = wrapLines(ctx, card.title, w - pad * 2, 2);
  ctx.font = '400 18px Inter, sans-serif';
  const detailLines = card.detail ? wrapLines(ctx, card.detail, w - pad * 2, 3) : [];
  const until = untilText(card.until);

  const badgeH = 28;
  const titleLH = 36;
  const detailLH = 26;
  const codeH = card.code ? 52 : 0;
  let h = pad + badgeH + 16 + titleLines.length * titleLH;
  if (detailLines.length) h += 8 + detailLines.length * detailLH;
  if (card.code) h += 16 + codeH;
  if (until) h += 14 + 16;
  h += pad;

  const left = x - slidePx;
  const top = Math.round(centerY - h / 2);
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = 'rgba(8, 9, 12, 0.9)';
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 20);
  ctx.fill();
  ctx.shadowBlur = 0;

  // top accent line
  const grad = ctx.createLinearGradient(left, top, left + w, top);
  grad.addColorStop(0, accent);
  grad.addColorStop(1, '#FF4FA8');
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 20);
  ctx.clip();
  ctx.fillStyle = grad;
  ctx.fillRect(left, top, w, 5);
  ctx.restore();

  let y = top + pad;
  const label = PROMO_BADGE[card.type];
  ctx.font = '800 13px Inter, sans-serif';
  const badgeW = Math.ceil(ctx.measureText(label).width) + 26;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(left + pad, y, badgeW, badgeH, badgeH / 2);
  ctx.fill();
  ctx.fillStyle = '#050507';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, left + pad + 13, y + badgeH / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  y += badgeH + 16;

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '800 30px Inter, sans-serif';
  for (const line of titleLines) {
    ctx.fillText(line, left + pad, y + 28);
    y += titleLH;
  }
  if (detailLines.length) {
    y += 8;
    ctx.fillStyle = '#C9C9CF';
    ctx.font = '400 18px Inter, sans-serif';
    for (const line of detailLines) {
      ctx.fillText(line, left + pad, y + 19);
      y += detailLH;
    }
  }
  if (card.code) {
    y += 16;
    ctx.save();
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = accent;
    ctx.fillStyle = 'rgba(255,255,255,.05)';
    ctx.beginPath();
    ctx.roundRect(left + pad, y, w - pad * 2, codeH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#9C9CA6';
    ctx.font = '700 12px Inter, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('CÓDIGO', left + pad + 16, y + codeH / 2 + 1);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 24px Consolas, "Cascadia Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(card.code, left + w - pad - 16, y + codeH / 2 + 1, w - pad * 2 - 110);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    y += codeH;
  }
  if (until) {
    y += 14;
    ctx.fillStyle = '#9C9CA6';
    ctx.font = '500 14px Inter, sans-serif';
    ctx.fillText(until, left + pad, y + 13);
  }
  ctx.restore();
}

/** A flyer image fitted into a box on the left edge, vertically centred. */
export function drawPromoFlyer(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource & { width: number; height: number },
  x: number,
  centerY: number,
  maxW: number,
  maxH: number,
  alpha: number,
  slidePx: number
): void {
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const left = x - slidePx;
  const top = Math.round(centerY - h / 2);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(0,0,0,.5)';
  ctx.shadowBlur = 28;
  ctx.fillStyle = '#08090c';
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 16);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 16);
  ctx.clip();
  ctx.drawImage(img, left, top, w, h);
  ctx.restore();
}
