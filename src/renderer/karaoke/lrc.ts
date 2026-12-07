/** LRC (synchronised lyrics): parsing and which line is on at a given time. */

export interface LrcLine {
  timeMs: number;
  text: string;
}

const TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LAST_LINE_MS = 4000;

export function parseLrc(raw: string): LrcLine[] {
  const lines: LrcLine[] = [];
  let tagOffset = 0;
  for (const row of raw.split(/\r?\n/)) {
    const off = /^\s*\[offset:\s*(-?\d+)\s*\]/i.exec(row);
    if (off) {
      tagOffset = Number(off[1]);
      continue;
    }
    const stamps: number[] = [];
    let last = 0;
    TAG.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TAG.exec(row)) !== null) {
      const frac = m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0;
      stamps.push((Number(m[1]) * 60 + Number(m[2])) * 1000 + frac);
      last = TAG.lastIndex;
    }
    if (stamps.length === 0) continue;
    const text = row.slice(last).trim();
    for (const t of stamps) lines.push({ timeMs: Math.max(0, t - tagOffset), text });
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/** Index of the line on at `tMs` (-1 before the first). */
export function lineIndexAt(lines: LrcLine[], tMs: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].timeMs <= tMs) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

export interface LyricWindow {
  current: string;
  next: string;
  /** 0..1 sweep across the current line. */
  progress: number;
  index: number;
}

/** What to draw at `tMs` (deck time + per-song offset). Empty lines are pauses. */
export function lyricWindow(lines: LrcLine[], tMs: number): LyricWindow {
  const index = lineIndexAt(lines, tMs);
  if (index < 0) return { current: '', next: lines[0]?.text ?? '', progress: 0, index };
  const cur = lines[index];
  const nextLine = lines[index + 1];
  const end = nextLine ? nextLine.timeMs : cur.timeMs + LAST_LINE_MS;
  // the sweep finishes a little before the next line so the last words are fully lit
  const span = Math.max(300, Math.min(end - cur.timeMs, 8000) * 0.92);
  const progress = Math.max(0, Math.min(1, (tMs - cur.timeMs) / span));
  let nextText = '';
  for (let i = index + 1; i < lines.length; i += 1) {
    if (lines[i].text) {
      nextText = lines[i].text;
      break;
    }
  }
  return { current: cur.text, next: nextText, progress, index };
}

/** Karaoke / lyric videos already show the words: nothing is drawn over them by default. */
export function titleHasBakedLyrics(title: string): boolean {
  return /\b(karaoke|lyrics?|letra|canta\s+conmigo|lyric\s+video|con\s+letra)\b/i.test(title);
}
