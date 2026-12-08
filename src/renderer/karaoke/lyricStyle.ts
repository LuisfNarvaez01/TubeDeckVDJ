import type {
  KaraokeLyricAccent,
  KaraokeLyricBackdrop,
  KaraokeLyricMode,
  KaraokeLyricPosition,
  KaraokeLyricSize,
  KaraokeLyricStyle
} from '../../shared/types';

export type LyricsPlaybackStatus =
  | 'idle'
  | 'loading'
  | 'synced'
  | 'plain-only'
  | 'not-found'
  | 'hidden-baked'
  | 'off';

export const KARAOKE_LYRIC_STYLE_SETTING_KEY = 'karaoke.lyricStyle';

export const DEFAULT_LYRIC_STYLE: KaraokeLyricStyle = {
  mode: 'clasico',
  size: 'md',
  position: 'bottom',
  backdrop: 'soft',
  accent: 'white'
};

const MODES: readonly KaraokeLyricMode[] = ['clasico', 'cine', 'escenario', 'compacto'];
const SIZES: readonly KaraokeLyricSize[] = ['sm', 'md', 'lg'];
const POSITIONS: readonly KaraokeLyricPosition[] = ['bottom', 'center', 'top'];
const BACKDROPS: readonly KaraokeLyricBackdrop[] = ['soft', 'solid', 'outline'];
const ACCENTS: readonly KaraokeLyricAccent[] = ['white', 'gold', 'cyan'];

function pick<T extends string>(val: unknown, list: readonly T[], fallback: T): T {
  return typeof val === 'string' && (list as readonly string[]).includes(val) ? (val as T) : fallback;
}

export function sanitizeLyricStyle(raw: unknown): KaraokeLyricStyle {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LYRIC_STYLE };
  const obj = raw as Partial<Record<keyof KaraokeLyricStyle, unknown>>;
  return {
    mode: pick(obj.mode, MODES, DEFAULT_LYRIC_STYLE.mode),
    size: pick(obj.size, SIZES, DEFAULT_LYRIC_STYLE.size),
    position: pick(obj.position, POSITIONS, DEFAULT_LYRIC_STYLE.position),
    backdrop: pick(obj.backdrop, BACKDROPS, DEFAULT_LYRIC_STYLE.backdrop),
    accent: pick(obj.accent, ACCENTS, DEFAULT_LYRIC_STYLE.accent)
  };
}

export const LYRIC_MODE_OPTIONS: ReadonlyArray<{ id: KaraokeLyricMode; label: string; hint: string }> = [
  { id: 'clasico', label: 'Clásico', hint: 'Barrido palabra por palabra' },
  { id: 'cine', label: 'Cine', hint: 'Subtítulo limpio y legible' },
  { id: 'escenario', label: 'Escenario', hint: 'Tarjeta destacada en vivo' },
  { id: 'compacto', label: 'Compacto', hint: 'Barra discreta sobre el video' }
];

export const LYRIC_SIZE_OPTIONS: ReadonlyArray<{ id: KaraokeLyricSize; label: string }> = [
  { id: 'sm', label: 'Pequeña' },
  { id: 'md', label: 'Mediana' },
  { id: 'lg', label: 'Grande' }
];

export const LYRIC_POSITION_OPTIONS: ReadonlyArray<{ id: KaraokeLyricPosition; label: string }> = [
  { id: 'bottom', label: 'Abajo' },
  { id: 'center', label: 'Centro' },
  { id: 'top', label: 'Arriba' }
];

export const LYRIC_BACKDROP_OPTIONS: ReadonlyArray<{ id: KaraokeLyricBackdrop; label: string }> = [
  { id: 'soft', label: 'Suave' },
  { id: 'solid', label: 'Sólido' },
  { id: 'outline', label: 'Contorno' }
];

export const LYRIC_ACCENT_OPTIONS: ReadonlyArray<{ id: KaraokeLyricAccent; label: string }> = [
  { id: 'white', label: 'Blanco' },
  { id: 'gold', label: 'Dorado' },
  { id: 'cyan', label: 'Cian' }
];

export const LYRIC_ACCENT_HEX: Record<KaraokeLyricAccent, string> = {
  white: '#F8FAFC',
  gold: '#FACC15',
  cyan: '#22E1F0'
};

export const LYRIC_STATUS_LABELS: Record<LyricsPlaybackStatus, string> = {
  idle: 'Esperando canción',
  loading: 'Buscando letra…',
  synced: 'Con letra',
  'plain-only': 'Letra sin tiempos',
  'not-found': 'Sin letra encontrada',
  'hidden-baked': 'Oculta porque el video ya trae letra',
  off: 'Letra apagada'
};

export function formatLyricOffsetSec(offsetMs: number): string {
  const sec = offsetMs / 1000;
  const sign = sec > 0 ? '+' : '';
  return `${sign}${sec.toFixed(1).replace('.', ',')} s`;
}

export interface LyricSafeBox {
  safeLeft: number;
  safeRight: number;
  safeTop: number;
  safeBottom: number;
  maxBoxW: number;
}

export interface LyricSafeBoxOptions {
  promoVisible?: boolean;
  qrVisible?: boolean;
}

/**
 * Safe zone inside Screen 2: symmetrical (`cx === w / 2`) when no promo is visible,
 * reserving the left promo lane only while `promoVisible === true`, and clearing the
 * bottom QR card when `qrVisible !== false`.
 */
export function computeLyricSafeBox(
  w: number,
  h: number,
  opts?: LyricSafeBoxOptions
): LyricSafeBox {
  const promoVisible = opts?.promoVisible === true;
  const qrVisible = opts?.qrVisible !== false;
  const symMargin = Math.round(Math.max(64, w * 0.08));
  const safeLeft = promoVisible ? Math.max(504, w * 0.3 + 64) : symMargin;
  const safeRight = promoVisible
    ? w - (qrVisible ? Math.min(w, h) * 0.2 + 64 : symMargin)
    : w - symMargin;
  const safeBottom = qrVisible
    ? Math.max(240, Math.round(Math.min(w, h) * 0.26 + 88))
    : Math.max(112, Math.round(h * 0.14));
  return {
    safeLeft,
    safeRight,
    safeTop: Math.max(112, h * 0.15),
    safeBottom,
    maxBoxW: Math.max(0, safeRight - safeLeft)
  };
}

function truncateToWidth(text: string, maxW: number, measure: (s: string) => number): string {
  if (measure(text) <= maxW) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(`${text.slice(0, mid).trimEnd()}…`) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}…` : '…';
}

/** Splits a long lyric into at most `maxLines` lines, truncating overflow with an ellipsis. */
export function wrapLyricLines(
  text: string,
  maxW: number,
  measure: (s: string) => number,
  maxLines = 2
): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (measure(trimmed) <= maxW || maxLines <= 1) {
    return [truncateToWidth(trimmed, maxW, measure)];
  }
  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxW) {
      current = candidate;
      continue;
    }
    if (lines.length < maxLines - 1) {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(truncateToWidth(word, maxW, measure));
        current = '';
      }
    } else {
      const rest = current ? `${current} ${words.slice(i).join(' ')}` : words.slice(i).join(' ');
      lines.push(truncateToWidth(rest, maxW, measure));
      current = '';
      break;
    }
  }
  if (current) {
    if (lines.length < maxLines) lines.push(truncateToWidth(current, maxW, measure));
    else lines[lines.length - 1] = truncateToWidth(`${lines[lines.length - 1]} ${current}`, maxW, measure);
  }
  return lines.slice(0, maxLines);
}

/** Arrow keys mirror native option groups while retaining ordinary button tab stops. */
export function handleLyricOptionKey(e: { key: string; preventDefault(): void; currentTarget: HTMLElement; target: EventTarget | null }): void {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
  const index = buttons.indexOf(e.target as HTMLButtonElement);
  if (index < 0 || buttons.length === 0) return;
  e.preventDefault();
  const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
  const next = buttons[(index + step + buttons.length) % buttons.length];
  next.focus();
  next.click();
}
