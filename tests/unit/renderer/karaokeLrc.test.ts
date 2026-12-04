import { describe, expect, it } from 'vitest';
import { lineIndexAt, lyricWindow, parseLrc, titleHasBakedLyrics } from '../../../src/renderer/karaoke/lrc';

const LRC = `[ar:Artista]
[00:10.00]Primera línea
[00:14.50]Segunda línea
[00:20.00]
[00:24.000]Tercera
[00:30][00:40.5]Estribillo`;

describe('LRC', () => {
  it('parses stamps, ignores tags and expands repeated stamps in order', () => {
    const lines = parseLrc(LRC);
    expect(lines.map((l) => l.timeMs)).toEqual([10000, 14500, 20000, 24000, 30000, 40500]);
    expect(lines[0].text).toBe('Primera línea');
    expect(lines[4].text).toBe('Estribillo');
    expect(lines[5].text).toBe('Estribillo');
  });

  it('applies the [offset:] tag and clamps at zero', () => {
    expect(parseLrc('[offset:500]\n[00:01.00]a')[0].timeMs).toBe(500);
    expect(parseLrc('[offset:5000]\n[00:01.00]a')[0].timeMs).toBe(0);
  });

  it('finds the current line by time', () => {
    const lines = parseLrc(LRC);
    expect(lineIndexAt(lines, 5000)).toBe(-1);
    expect(lineIndexAt(lines, 10000)).toBe(0);
    expect(lineIndexAt(lines, 14499)).toBe(0);
    expect(lineIndexAt(lines, 14500)).toBe(1);
    expect(lineIndexAt(lines, 999999)).toBe(5);
  });

  it('gives current, next (skipping pauses) and a 0-1 sweep', () => {
    const lines = parseLrc(LRC);
    const w = lyricWindow(lines, 12000);
    expect(w.current).toBe('Primera línea');
    expect(w.next).toBe('Segunda línea');
    expect(w.progress).toBeGreaterThan(0.3);
    expect(w.progress).toBeLessThan(0.6);
    const pause = lyricWindow(lines, 21000);
    expect(pause.current).toBe('');
    expect(pause.next).toBe('Tercera');
    expect(lyricWindow(lines, 1000)).toMatchObject({ current: '', next: 'Primera línea', progress: 0 });
    expect(lyricWindow(lines, 14500 - 1).progress).toBeLessThanOrEqual(1);
  });

  it('skips lyrics when the title already carries them', () => {
    expect(titleHasBakedLyrics('Bichota (Karaoke Version)')).toBe(true);
    expect(titleHasBakedLyrics('Song - Lyrics')).toBe(true);
    expect(titleHasBakedLyrics('Bichota (Official Video)')).toBe(false);
  });
});
