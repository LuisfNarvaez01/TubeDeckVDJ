import {
  KARAOKE_REACTION_IDS,
  type KaraokeLyricStyle,
  type KaraokeReactionId,
  type KaraokeSnapshot
} from '../../shared/types';
import { lyricWindow, type LrcLine } from './lrc';
import {
  computeLyricSafeBox,
  DEFAULT_LYRIC_STYLE,
  LYRIC_ACCENT_HEX,
  sanitizeLyricStyle,
  wrapLyricLines
} from './lyricStyle';

/** Emoji of each reaction id (the list is closed: free text never reaches the screen). */
export const REACTION_EMOJI: Record<KaraokeReactionId, string> = {
  clap: '\u{1F44F}',
  fire: '\u{1F525}',
  heart: '❤️',
  mic: '\u{1F3A4}',
  hands: '\u{1F64C}',
  star: '⭐',
  party: '\u{1F389}',
  love: '\u{1F60D}'
};

export const MAX_FLOATING_REACTIONS = 12;
const REACTION_LIFE_MS = 3600;
const RESULT_SHOW_MS = 12_000;
const RECAP_SHOW_MS = 20_000;
const ACCENT = '#22E1F0';
const ACCENT_2 = '#FF4FA8';

import { sampleReactionFrame } from './reactionAnimation';

interface Floating {
  id: KaraokeReactionId;
  startMs: number;
  x: number;
  drift: number;
  seed: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
function easeOut(t: number): number {
  return 1 - Math.pow(1 - clamp01(t), 3);
}

/** Karaoke cards on Screen 2: lyrics, singer, vote, score, duel, recap and floating reactions. */
export class KaraokeLayer {
  private reduced = false;
  private lines: LrcLine[] = [];
  private lyricMs: number | null = null;
  private lyricStyle: KaraokeLyricStyle = { ...DEFAULT_LYRIC_STYLE };
  private snap: KaraokeSnapshot | null = null;
  private floating: Floating[] = [];
  private resultKey = '';
  private resultSeenMs = -Infinity;
  private recapKey = '';
  private recapSeenMs = -Infinity;
  private currentKey = '';
  private currentSeenMs = -Infinity;
  private lastMs = 0;

  setReducedMotion(reduce: boolean): void {
    this.reduced = reduce;
  }

  setLyricStyle(style: KaraokeLyricStyle): void {
    this.lyricStyle = sanitizeLyricStyle(style);
  }

  getLyricStyle(): KaraokeLyricStyle {
    return this.lyricStyle;
  }

  setLyrics(lines: LrcLine[]): void {
    this.lines = lines;
    if (lines.length === 0) this.lyricMs = null;
  }

  /** Time inside the song (ms, offset included) while lyrics should show; null hides them. */
  setLyricTime(ms: number | null): void {
    this.lyricMs = this.lines.length > 0 ? ms : null;
  }

  setSnapshot(snap: KaraokeSnapshot): void {
    this.snap = snap;
  }

  /** A reaction from a phone. Only ids on the list; at most 12 on screen (the oldest goes). */
  addReaction(id: string): void {
    if (!(KARAOKE_REACTION_IDS as readonly string[]).includes(id)) return;
    this.floating.push({
      id: id as KaraokeReactionId,
      startMs: -1,
      x: 0.08 + Math.random() * 0.84,
      drift: (Math.random() - 0.5) * 60,
      seed: Math.random()
    });
    while (this.floating.length > MAX_FLOATING_REACTIONS) this.floating.shift();
  }

  floatingCount(): number {
    return this.floating.length;
  }

  draw(
    ctx: CanvasRenderingContext2D,
    nowMs: number,
    w: number,
    h: number,
    safeCtx?: { promoVisible?: boolean; qrVisible?: boolean }
  ): boolean {
    this.lastMs = nowMs;
    let drew = false;
    const snap = this.snap;
    if (snap?.flags.lyrics && this.lyricMs !== null) drew = this.drawLyrics(ctx, w, h, safeCtx) || drew;
    if (snap) {
      drew = this.drawSinger(ctx, nowMs, w, h, snap) || drew;
      drew = this.drawVoting(ctx, w, h, snap) || drew;
      drew = this.drawResult(ctx, nowMs, w, h, snap) || drew;
      drew = this.drawRecap(ctx, nowMs, w, h, snap) || drew;
    }
    drew = this.drawReactions(ctx, nowMs, w, h) || drew;
    return drew;
  }

  // ---------------------------------------------------------------- pieces

  private pill(ctx: CanvasRenderingContext2D, x: number, y: number, bw: number, bh: number, r: number, alpha = 0.78): void {
    ctx.fillStyle = `rgba(8, 9, 12, ${alpha})`;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, bh, r);
    ctx.fill();
  }

  private drawLyrics(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    safeCtx?: { promoVisible?: boolean; qrVisible?: boolean }
  ): boolean {
    const tMs = this.lyricMs ?? 0;
    const win = lyricWindow(this.lines, tMs);
    if (!win.current && !win.next) return false;

    const firstNonEmpty = this.lines.find((l) => l.text.trim().length > 0);
    const leadMs = firstNonEmpty ? firstNonEmpty.timeMs - tMs : -1;
    const showIntroDots = Boolean(
      firstNonEmpty && firstNonEmpty.timeMs > 4000 && tMs >= 0 && leadMs > 0 && !win.current
    );

    const style = this.lyricStyle;
    const safe = computeLyricSafeBox(w, h, safeCtx);
    if (safe.maxBoxW < 160 || h - safe.safeTop - safe.safeBottom < 190) return false;
    const scale = style.size === 'sm' ? 0.82 : style.size === 'lg' ? 1.16 : 1;
    const modeScale = style.mode === 'compacto' ? 0.82 : style.mode === 'cine' ? 0.92 : 1;
    const curFontPx = Math.max(18, Math.round(40 * scale * modeScale));
    const nextFontPx = Math.max(14, Math.round(24 * scale * modeScale));
    const curWeight = style.mode === 'cine' ? '700' : '800';
    const curFont = `${curWeight} ${curFontPx}px "Figtree Variable", Inter, sans-serif`;
    const nextFont = `600 ${nextFontPx}px "Figtree Variable", Inter, sans-serif`;

    const padX = style.mode === 'compacto' ? 20 : 28;
    const padY = style.mode === 'compacto' ? 14 : 18;
    const maxTextW = Math.max(120, safe.maxBoxW - padX * 2);
    const measure = (text: string): number => ctx.measureText(text).width;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = curFont;
    const maxCurLines = style.mode === 'compacto' ? 1 : 2;
    const curLines = win.current ? wrapLyricLines(win.current, maxTextW, measure, maxCurLines) : [];
    const curWidths = curLines.map((l) => Math.min(maxTextW, measure(l)));

    ctx.font = nextFont;
    const nextLines = win.next ? wrapLyricLines(win.next, maxTextW, measure, 1) : [];
    const nextW = nextLines.length > 0 ? Math.min(maxTextW, measure(nextLines[0])) : 0;

    const lineGap = Math.round(curFontPx * 1.18);
    const nextGap = curLines.length > 0 && nextLines.length > 0 ? Math.round(nextFontPx * 1.25) : 0;
    const introDotsH = showIntroDots ? 24 : 0;
    const contentH =
      curLines.length * lineGap +
      (nextLines.length > 0 ? nextGap + Math.round(nextFontPx * 0.4) : 0) +
      introDotsH;
    const minBoxH = showIntroDots ? 88 : 76;
    const boxH = Math.min(h - safe.safeTop - safe.safeBottom, Math.max(minBoxH, padY * 2 + contentH + 20));

    const widestText = Math.max(nextW, ...curWidths, 180);
    const boxW =
      style.mode === 'compacto'
        ? Math.min(safe.maxBoxW, widestText + padX * 2)
        : style.mode === 'cine'
          ? Math.min(safe.maxBoxW, Math.max(Math.round(safe.maxBoxW * 0.68), widestText + padX * 2))
          : safe.maxBoxW;

    const cx = (safe.safeLeft + safe.safeRight) / 2;
    const boxX = Math.max(safe.safeLeft, Math.min(safe.safeRight - boxW, cx - boxW / 2));
    let boxY = h - safe.safeBottom - boxH;
    if (style.position === 'top') boxY = safe.safeTop;
    else if (style.position === 'center') boxY = Math.round((h - boxH) / 2);
    boxY = Math.max(safe.safeTop, Math.min(h - safe.safeBottom - boxH, boxY));

    ctx.beginPath();
    ctx.rect(boxX, boxY, boxW, boxH);
    ctx.clip();

    // Backdrop card
    const radius = style.mode === 'compacto' ? 14 : style.mode === 'escenario' ? 20 : 18;
    if (style.backdrop !== 'outline') {
      const alpha =
        style.backdrop === 'solid'
          ? style.mode === 'escenario'
            ? 0.9
            : 0.86
          : style.mode === 'cine'
            ? 0.46
            : 0.56;
      this.pill(ctx, boxX, boxY, boxW, boxH, radius, alpha);
      if (style.backdrop === 'solid' || style.mode === 'escenario') {
        ctx.strokeStyle = style.mode === 'escenario' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, radius);
        ctx.stroke();
      }
    }

    const accentHex = LYRIC_ACCENT_HEX[style.accent];
    if (style.mode === 'escenario') {
      const edge = ctx.createLinearGradient(boxX + 20, boxY, boxX + boxW - 20, boxY);
      edge.addColorStop(0, accentHex);
      edge.addColorStop(1, ACCENT_2);
      ctx.fillStyle = edge;
      ctx.fillRect(boxX + 22, boxY + 6, Math.max(40, boxW - 44), 3);
    }

    // Draw current lines (with sweep in clasico/escenario, clean full highlight in cine/compacto)
    let cursorY = boxY + padY + lineGap * 0.5;
    const totalChars = Math.max(1, curLines.reduce((acc, l) => acc + l.length, 0));
    let consumedChars = 0;

    for (let i = 0; i < curLines.length; i += 1) {
      const line = curLines[i];
      const lw = curWidths[i];
      ctx.font = curFont;

      if (style.backdrop === 'outline') {
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)';
        ctx.lineWidth = Math.max(4, Math.round(curFontPx * 0.16));
        ctx.strokeText(line, cx, cursorY, maxTextW);
      }

      const useSweep = !this.reduced && style.mode === 'clasico';
      if (useSweep) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.36)';
        ctx.fillText(line, cx, cursorY, maxTextW);

        const segStart = consumedChars / totalChars;
        const segSpan = Math.max(0.05, line.length / totalChars);
        const lineProgress = clamp01((win.progress - segStart) / segSpan);
        consumedChars += line.length;

        if (lineProgress > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(cx - lw / 2 - 2, cursorY - lineGap * 0.55, (lw + 4) * lineProgress, lineGap * 1.1);
          ctx.clip();
          ctx.fillStyle = accentHex;
          ctx.shadowColor = accentHex;
          ctx.shadowBlur = this.reduced ? 0 : style.mode === 'escenario' ? 16 : 12;
          ctx.fillText(line, cx, cursorY, maxTextW);
          ctx.restore();
        }
      } else {
        ctx.fillStyle = accentHex;
        if (!this.reduced && style.backdrop === 'outline') {
          ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
          ctx.shadowBlur = 8;
        }
        ctx.fillText(line, cx, cursorY, maxTextW);
      }
      cursorY += lineGap;
    }

    if (showIntroDots) {
      const totalDots = 4;
      const litDots = leadMs > 4000 ? totalDots : Math.max(1, Math.min(totalDots, Math.ceil(leadMs / 1000)));
      const dotsY = boxY + padY + 8;
      const spacing = 16;
      for (let d = 0; d < totalDots; d += 1) {
        const dotX = cx + (d - (totalDots - 1) / 2) * spacing;
        const active = d < litDots;
        ctx.fillStyle = active ? accentHex : 'rgba(248, 250, 252, 0.25)';
        ctx.beginPath();
        ctx.arc(dotX, dotsY, active ? 4 : 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (nextLines.length > 0) {
      const nextY =
        curLines.length > 0
          ? cursorY + Math.round(nextFontPx * 0.12)
          : showIntroDots
            ? boxY + padY + 34
            : boxY + boxH / 2;
      ctx.font = nextFont;
      if (style.backdrop === 'outline') {
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.88)';
        ctx.lineWidth = Math.max(3, Math.round(nextFontPx * 0.16));
        ctx.strokeText(nextLines[0], cx, nextY, maxTextW);
      }
      ctx.fillStyle = 'rgba(248, 250, 252, 0.52)';
      ctx.fillText(nextLines[0], cx, nextY, maxTextW);
    }

    ctx.font = '600 12px "Figtree Variable", sans-serif';
    ctx.fillStyle = 'rgba(248, 250, 252, 0.65)';
    ctx.fillText('Proyecta · by Lantify', cx, boxY + boxH - 12, maxTextW);
    ctx.restore();
    return true;
  }

  private drawSinger(ctx: CanvasRenderingContext2D, nowMs: number, w: number, h: number, snap: KaraokeSnapshot): boolean {
    const cur = snap.current ? snap.singers.find((s) => s.id === snap.current?.singerId) : undefined;
    if (!snap.current || !cur) {
      this.currentKey = '';
      return false;
    }
    if (this.currentKey !== cur.id) {
      this.currentKey = cur.id;
      this.currentSeenMs = nowMs;
    }
    const who = cur.table ? `${cur.name} · ${/^\d+$/.test(cur.table) ? `Mesa ${cur.table}` : cur.table}` : cur.name;
    const remainingMs = snap.current.countdownEndsAt - Date.now();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (remainingMs > 0) {
      const t = easeOut((nowMs - this.currentSeenMs) / 450);
      const scale = this.reduced ? 1 : 0.86 + 0.14 * t;
      ctx.globalAlpha = t;
      ctx.translate(w / 2, h / 2);
      ctx.scale(scale, scale);
      const bw = Math.min(w - 120, 760);
      this.pill(ctx, -bw / 2, -130, bw, 260, 28, 0.88);
      const edge = ctx.createLinearGradient(-bw / 2, -130, bw / 2, -130);
      edge.addColorStop(0, ACCENT);
      edge.addColorStop(1, ACCENT_2);
      ctx.fillStyle = edge;
      ctx.fillRect(-bw / 2 + 28, -118, bw - 56, 4);
      ctx.fillStyle = ACCENT;
      ctx.font = '700 22px Inter, sans-serif';
      ctx.fillText('PREPÁRATE', 0, -80);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '800 50px Inter, sans-serif';
      ctx.fillText(who, 0, -20, bw - 60);
      ctx.fillStyle = ACCENT_2;
      ctx.font = '800 84px Inter, sans-serif';
      ctx.fillText(String(Math.ceil(remainingMs / 1000)), 0, 76);
      ctx.restore();
      return true;
    }
    // on stage: a quiet banner on top, with who is next
    const next = snap.singers.find((s) => s.state === 'accepted' || s.state === 'waiting');
    const line1 = `Ahora canta: ${cur.name}`;
    ctx.font = '800 26px Inter, sans-serif';
    const bw = Math.min(w - 160, Math.max(320, ctx.measureText(line1).width + 60));
    const bh = next ? 74 : 48;
    this.pill(ctx, w / 2 - bw / 2, 24, bw, bh, 16, 0.82);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText(line1, w / 2, 24 + 24, bw - 30);
    if (next) {
      ctx.font = '600 18px Inter, sans-serif';
      ctx.fillStyle = ACCENT;
      ctx.fillText(`Sigue: ${next.name}`, w / 2, 24 + 54, bw - 30);
    }
    ctx.restore();
    return true;
  }

  private drawVoting(ctx: CanvasRenderingContext2D, w: number, _h: number, snap: KaraokeSnapshot): boolean {
    const v = snap.voting;
    if (!v) return false;
    const left = Math.max(0, Math.ceil((v.endsAt - Date.now()) / 1000));
    const text = v.kind === 'duel' ? `Duelo: ${v.a ?? 'A'} vs ${v.b ?? 'B'} · vota desde tu celular · ${left} s` : `¡Puntúa de 1 a 5 desde tu celular! · ${left} s`;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 26px Inter, sans-serif';
    const bw = Math.min(w - 120, ctx.measureText(text).width + 70);
    this.pill(ctx, w / 2 - bw / 2, 24, bw, 54, 18, 0.9);
    ctx.fillStyle = ACCENT_2;
    ctx.fillText(text, w / 2, 51, bw - 30);
    ctx.restore();
    return true;
  }

  private drawResult(ctx: CanvasRenderingContext2D, nowMs: number, w: number, h: number, snap: KaraokeSnapshot): boolean {
    const r = snap.result;
    if (!r) {
      this.resultKey = '';
      return false;
    }
    if (this.resultKey !== r.id) {
      this.resultKey = r.id;
      this.resultSeenMs = nowMs;
    }
    const age = nowMs - this.resultSeenMs;
    if (age > RESULT_SHOW_MS) return false;
    const fadeOut = age > RESULT_SHOW_MS - 600 ? clamp01((RESULT_SHOW_MS - age) / 600) : 1;
    const t = easeOut(age / 500);
    ctx.save();
    ctx.globalAlpha = t * fadeOut;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.translate(w / 2, h / 2 - 20);
    const s = this.reduced ? 1 : 0.88 + 0.12 * t;
    ctx.scale(s, s);
    const bw = Math.min(w - 120, 720);
    this.pill(ctx, -bw / 2, -170, bw, 340, 30, 0.92);
    if (r.kind === 'score') {
      ctx.fillStyle = ACCENT;
      ctx.font = '700 22px Inter, sans-serif';
      ctx.fillText(r.source === 'audience' ? 'PUNTAJE DEL PÚBLICO' : 'PUNTAJE DEL SHOW', 0, -122);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '800 40px Inter, sans-serif';
      ctx.fillText(r.singer || 'Cantante', 0, -76, bw - 60);
      if (r.score === null || r.score === undefined) {
        ctx.fillStyle = '#94A3B8';
        ctx.font = '700 36px Inter, sans-serif';
        ctx.fillText('Sin votos esta vez', 0, 20);
      } else {
        const shown = this.reduced ? r.score : Math.round(r.score * easeOut(age / 1500));
        ctx.fillStyle = ACCENT_2;
        ctx.font = '900 150px Inter, sans-serif';
        ctx.fillText(String(shown), 0, 30);
        ctx.fillStyle = '#94A3B8';
        ctx.font = '600 20px Inter, sans-serif';
        ctx.fillText('de 100 · es un juego, ¡a disfrutar!', 0, 120);
        const star = snap.ranking[0];
        if (star) {
          ctx.fillStyle = '#F8FAFC';
          ctx.font = '700 20px Inter, sans-serif';
          ctx.fillText(`⭐ Estrella de la noche: ${star.name} (${star.score})`, 0, 148, bw - 60);
        }
      }
    } else {
      ctx.fillStyle = ACCENT;
      ctx.font = '700 22px Inter, sans-serif';
      ctx.fillText('RESULTADO DEL DUELO', 0, -122);
      const total = Math.max(1, (r.votesA ?? 0) + (r.votesB ?? 0));
      const rows: Array<[string, number, boolean]> = [
        [r.a ?? 'A', r.votesA ?? 0, r.winner === 'a'],
        [r.b ?? 'B', r.votesB ?? 0, r.winner === 'b']
      ];
      rows.forEach(([name, votes, win], i) => {
        const y = -50 + i * 80;
        ctx.textAlign = 'left';
        ctx.fillStyle = win ? '#F8FAFC' : '#94A3B8';
        ctx.font = '800 30px Inter, sans-serif';
        ctx.fillText(name, -bw / 2 + 40, y, 220);
        const barW = (bw - 360) * (votes / total) * easeOut(age / 900 || 1);
        ctx.fillStyle = win ? ACCENT : 'rgba(148, 163, 184, 0.5)';
        ctx.beginPath();
        ctx.roundRect(-bw / 2 + 270, y - 14, Math.max(8, this.reduced ? (bw - 360) * (votes / total) : barW), 28, 14);
        ctx.fill();
        ctx.fillStyle = '#F8FAFC';
        ctx.font = '700 24px Inter, sans-serif';
        ctx.fillText(String(votes), bw / 2 - 70, y);
      });
      ctx.textAlign = 'center';
      ctx.fillStyle = ACCENT_2;
      ctx.font = '900 40px Inter, sans-serif';
      ctx.fillText(r.winner === 'tie' ? '¡Empate!' : `¡Gana ${r.winner === 'a' ? r.a : r.b}!`, 0, 128, bw - 60);
    }
    ctx.restore();
    return true;
  }

  private drawRecap(ctx: CanvasRenderingContext2D, nowMs: number, w: number, h: number, snap: KaraokeSnapshot): boolean {
    const r = snap.recap;
    if (!r) {
      this.recapKey = '';
      return false;
    }
    const key = String(r.at);
    if (this.recapKey !== key) {
      this.recapKey = key;
      this.recapSeenMs = nowMs;
    }
    const age = nowMs - this.recapSeenMs;
    if (age > RECAP_SHOW_MS) return false;
    ctx.save();
    ctx.globalAlpha = easeOut(age / 500) * (age > RECAP_SHOW_MS - 600 ? clamp01((RECAP_SHOW_MS - age) / 600) : 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const bw = Math.min(w - 120, 760);
    const bh = 120 + r.top.length * 52 + (r.songs.length > 0 ? 60 + r.songs.length * 30 : 0);
    const y0 = Math.max(30, (h - bh) / 2);
    this.pill(ctx, w / 2 - bw / 2, y0, bw, bh, 28, 0.92);
    ctx.fillStyle = ACCENT;
    ctx.font = '700 22px Inter, sans-serif';
    ctx.fillText('RESUMEN DE LA NOCHE', w / 2, y0 + 40);
    let y = y0 + 92;
    r.top.forEach((t, i) => {
      ctx.fillStyle = i === 0 ? ACCENT_2 : '#F8FAFC';
      ctx.font = '800 32px Inter, sans-serif';
      ctx.fillText(`${i + 1}. ${t.name} · ${t.score}`, w / 2, y, bw - 60);
      y += 52;
    });
    if (r.songs.length > 0) {
      y += 10;
      ctx.fillStyle = '#94A3B8';
      ctx.font = '700 18px Inter, sans-serif';
      ctx.fillText('LO MÁS PEDIDO', w / 2, y);
      y += 32;
      ctx.fillStyle = '#F8FAFC';
      ctx.font = '600 22px Inter, sans-serif';
      for (const s of r.songs) {
        ctx.fillText(`${s.title} (${s.count})`, w / 2, y, bw - 60);
        y += 30;
      }
    }
    ctx.restore();
    return true;
  }

  private drawReactions(ctx: CanvasRenderingContext2D, nowMs: number, w: number, h: number): boolean {
    if (this.floating.length === 0) return false;
    this.floating = this.floating.filter((f) => f.startMs < 0 || nowMs - f.startMs < REACTION_LIFE_MS);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '56px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    for (const f of this.floating) {
      if (f.startMs < 0) f.startMs = nowMs;
      const t = (nowMs - f.startMs) / REACTION_LIFE_MS;
      const frame = sampleReactionFrame(f.id, t, f.seed, this.reduced);
      if (frame.alpha <= 0.01) continue;

      const px = this.reduced ? w - 60 : f.x * w + frame.offsetX + f.drift * t;
      const py = this.reduced ? h * (0.25 + 0.5 * f.x) : h - 42 - frame.offsetYFactor * (h - 130);

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(frame.rotationRad);
      ctx.scale(frame.scaleX, frame.scaleY);
      ctx.globalAlpha = frame.alpha;
      ctx.shadowColor = frame.glowColor;
      ctx.shadowBlur = frame.shadowBlur;
      ctx.fillText(REACTION_EMOJI[f.id], 0, 0);

      if (frame.sparkleAlpha > 0.05) {
        ctx.shadowBlur = 0;
        ctx.globalAlpha = frame.alpha * frame.sparkleAlpha;
        ctx.fillStyle = f.id === 'star' ? '#FFE57F' : '#FF7CE5';
        const s = frame.sparkleSpread;
        for (let i = 0; i < 4; i += 1) {
          const ang = f.seed * 6.28 + i * (Math.PI / 2) + t * 2.5;
          const sx = Math.cos(ang) * s;
          const sy = Math.sin(ang) * s;
          ctx.beginPath();
          ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    ctx.restore();
    return true;
  }
}
