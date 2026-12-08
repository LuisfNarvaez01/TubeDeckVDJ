/** LRC (synchronised lyrics): parsing (standard + Enhanced LRC) and which line is on at a given time. */

export interface LrcWord {
  timeMs: number;
  text: string;
}

export interface LrcLine {
  timeMs: number;
  text: string;
  words?: LrcWord[];
  endTimeMs?: number;
}

const TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const WORD_TAG = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
const LAST_LINE_MS = 4000;

function parseStampMs(minStr: string, secStr: string, fracStr?: string): number {
  const frac = fracStr ? Number(fracStr.padEnd(3, '0').slice(0, 3)) : 0;
  return (Number(minStr) * 60 + Number(secStr)) * 1000 + frac;
}

function parseEnhancedBody(
  rawBody: string,
  baseLineMs: number,
  tagOffset: number
): { text: string; words?: LrcWord[]; endTimeMs?: number } {
  WORD_TAG.lastIndex = 0;
  const matches: Array<{ index: number; end: number; timeMs: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = WORD_TAG.exec(rawBody)) !== null) {
    matches.push({
      index: m.index,
      end: WORD_TAG.lastIndex,
      timeMs: Math.max(0, parseStampMs(m[1], m[2], m[3]) - tagOffset)
    });
  }
  if (matches.length === 0) {
    return { text: rawBody.trim() };
  }

  const words: LrcWord[] = [];
  let endTimeMs: number | undefined;
  const lead = rawBody.slice(0, matches[0].index).replace(/\s+/g, ' ').trim();
  if (lead) words.push({ timeMs: baseLineMs, text: lead });

  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].end;
    const stop = i + 1 < matches.length ? matches[i + 1].index : rawBody.length;
    const seg = rawBody.slice(start, stop).replace(/\s+/g, ' ').trim();
    if (seg) {
      words.push({ timeMs: matches[i].timeMs, text: seg });
    } else if (i === matches.length - 1) {
      endTimeMs = matches[i].timeMs;
    }
  }

  const text = words.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim();
  return {
    text,
    ...(words.length > 0 ? { words } : {}),
    ...(endTimeMs !== undefined ? { endTimeMs } : {})
  };
}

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
      stamps.push(parseStampMs(m[1], m[2], m[3]));
      last = TAG.lastIndex;
    }
    if (stamps.length === 0) continue;
    const rawBody = row.slice(last);
    const firstTimeMs = Math.max(0, stamps[0] - tagOffset);
    const parsed = parseEnhancedBody(rawBody, firstTimeMs, tagOffset);
    for (const t of stamps) {
      const lineTimeMs = Math.max(0, t - tagOffset);
      const shift = lineTimeMs - firstTimeMs;
      lines.push({
        timeMs: lineTimeMs,
        text: parsed.text,
        ...(parsed.words
          ? {
              words: parsed.words.map((w) => ({
                timeMs: Math.max(0, w.timeMs + shift),
                text: w.text
              }))
            }
          : {}),
        ...(parsed.endTimeMs !== undefined ? { endTimeMs: Math.max(0, parsed.endTimeMs + shift) } : {})
      });
    }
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

function wordProgress(cur: LrcLine, tMs: number, lineEndMs: number): number {
  const words = cur.words;
  if (!words || words.length === 0) return 0;
  if (tMs < words[0].timeMs) return 0;
  let active = 0;
  for (let i = 1; i < words.length; i += 1) {
    if (words[i].timeMs <= tMs) active = i;
    else break;
  }
  const totalChars = Math.max(1, cur.text.length);
  let prefixChars = 0;
  for (let i = 0; i < active; i += 1) {
    prefixChars += words[i].text.length + 1;
  }
  const wStart = words[active].timeMs;
  const wEnd =
    active + 1 < words.length
      ? words[active + 1].timeMs
      : cur.endTimeMs && cur.endTimeMs > wStart
        ? Math.min(lineEndMs, cur.endTimeMs)
        : Math.min(lineEndMs, wStart + Math.max(400, words[active].text.length * 320));
  const wSpan = Math.max(80, wEnd - wStart);
  const wFrac = Math.max(0, Math.min(1, (tMs - wStart) / wSpan));
  const coveredChars = Math.min(totalChars, prefixChars + words[active].text.length * wFrac);
  return Math.max(0, Math.min(1, coveredChars / totalChars));
}

/** What to draw at `tMs` (deck time + per-song offset). Empty lines are pauses. */
export function lyricWindow(lines: LrcLine[], tMs: number): LyricWindow {
  const index = lineIndexAt(lines, tMs);
  if (index < 0) {
    const firstNonEmpty = lines.find((l) => l.text.trim().length > 0);
    return { current: '', next: firstNonEmpty?.text ?? '', progress: 0, index };
  }
  const cur = lines[index];
  const nextLine = lines[index + 1];
  const end = nextLine ? nextLine.timeMs : cur.timeMs + LAST_LINE_MS;
  let progress = 0;
  if (cur.text.trim()) {
    if (cur.words && cur.words.length > 0) {
      progress = wordProgress(cur, tMs, end);
    } else {
      const intervalMs = Math.max(300, end - cur.timeMs);
      const wordCount = cur.text.trim().split(/\s+/).length;
      // Cap line-level sweep to realistic vocal speed so pauses do not drag the sweep.
      const span = Math.max(300, Math.min(intervalMs * 0.92, Math.max(1200, wordCount * 320)));
      progress = Math.max(0, Math.min(1, (tMs - cur.timeMs) / span));
    }
  }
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
