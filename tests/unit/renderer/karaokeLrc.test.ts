import { createElement } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KaraokeSettings } from '../../../src/renderer/components/KaraokeSettings';
import { KaraokeController, type OnAir } from '../../../src/renderer/karaoke/KaraokeController';
import { lineIndexAt, lyricWindow, parseLrc, titleHasBakedLyrics } from '../../../src/renderer/karaoke/lrc';
import { INITIAL_KARAOKE, useKaraokeStore } from '../../../src/renderer/karaoke/useKaraokeStore';
import { useDeckStore } from '../../../src/renderer/store/useDeckStore';
import { useMixerStore } from '../../../src/renderer/store/useMixerStore';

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

  it('gives current, next (skipping pauses) and a realistic sweep that does not drag across pauses', () => {
    const lines = parseLrc('[00:10.00]Primera línea\n[00:20.00]Segunda línea\n[00:24.00]');
    const mid = lyricWindow(lines, 10600);
    expect(mid.current).toBe('Primera línea');
    expect(mid.next).toBe('Segunda línea');
    expect(mid.progress).toBeGreaterThan(0.3);
    expect(mid.progress).toBeLessThan(0.7);
    // 2-word line finishes within ~1.2 s instead of stretching across the 10 s gap
    expect(lyricWindow(lines, 15000).progress).toBe(1);
    const pause = lyricWindow(parseLrc(LRC), 21000);
    expect(pause.current).toBe('');
    expect(pause.next).toBe('Tercera');
    expect(lyricWindow(lines, 1000)).toMatchObject({ current: '', next: 'Primera línea', progress: 0 });
  });

  it('parses Enhanced LRC <mm:ss.xx> word timestamps for word-by-word progress', () => {
    const elrc = '[00:10.00]<00:10.00>Hola <00:11.00>mundo <00:12.00>vivo<00:13.00>';
    const lines = parseLrc(elrc);
    expect(lines).toHaveLength(1);
    expect(lines[0].text).toBe('Hola mundo vivo');
    expect(lines[0].words?.map((w) => w.timeMs)).toEqual([10000, 11000, 12000]);

    const p0 = lyricWindow(lines, 10000).progress;
    const p1 = lyricWindow(lines, 11000).progress;
    const p2 = lyricWindow(lines, 12500).progress;
    const pEnd = lyricWindow(lines, 13000).progress;
    expect(p0).toBe(0);
    expect(p1).toBeGreaterThan(0.25);
    expect(p1).toBeLessThan(0.45);
    expect(p2).toBeGreaterThan(0.7);
    expect(p2).toBeLessThan(1);
    expect(pEnd).toBe(1);
  });

  it('skips lyrics when the title already carries them', () => {
    expect(titleHasBakedLyrics('Bichota (Karaoke Version)')).toBe(true);
    expect(titleHasBakedLyrics('Song - Lyrics')).toBe(true);
    expect(titleHasBakedLyrics('Bichota (Official Video)')).toBe(false);
  });
});

describe('KaraokeController latency, 2-tap alignment and duration warning', () => {
  beforeEach(() => {
    useKaraokeStore.setState({
      snapshot: { ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } },
      lyrics: { has: false, offsetMs: 0 },
      lyricsStatus: 'off',
      durationDiffSec: null,
      speakerLatencyMs: 0
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('subtracts output + base + pitch + speakerLatencyMs from lyric time and averages 2 taps in alignToPhrase', async () => {
    const synced = '[00:12.00]Primera línea\n[00:20.00]Segunda línea';
    const ctl = new KaraokeController({
      onAir: vi.fn(),
      action: vi.fn(),
      setMic: vi.fn(),
      lyrics: async () => ({ success: true, data: { found: true, synced, offsetMs: 0, durationDiffSec: 5 } })
    });
    ctl.setSnapshot({ ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } });

    const song: OnAir = {
      videoId: 'vid00000001',
      title: 'Canción',
      artist: 'Artista',
      deck: 'A',
      timeSec: 12.5,
      durationSec: 180,
      outputLatencyMs: 50,
      baseLatencyMs: 20,
      pitchLatencyMs: 25
    };
    const setLyricTimeSpy = vi.spyOn(ctl.layer, 'setLyricTime');
    ctl.setSpeakerLatencyMs(200, false);
    ctl.tick(0, song);
    await vi.waitFor(() => expect(ctl.hasLyrics()).toBe(true));
    ctl.tick(100, song);
    // 12500 - (50 + 20 + 25 + 200) = 12205
    expect(setLyricTimeSpy).toHaveBeenLastCalledWith(12205);
    expect(useKaraokeStore.getState().durationDiffSec).toBe(5);

    const remote = vi.fn(async (_id: string, ms: number) => ({ success: true as const, data: ms }));
    // Tap 1 on line 1 (12000) at 11.0 s -> +1000 ms
    expect(ctl.alignToPhrase(11, remote)).toBe(1000);
    // Tap 2 on line 2 (20000) at 18.6 s -> +1400 ms; average of [1000, 1400] = 1200 ms
    expect(ctl.alignToPhrase(18.6, remote)).toBe(1200);
    expect(remote).toHaveBeenLastCalledWith(song.videoId, 1200);
  });

  it('shows duration mismatch warning (> 2 s) and "Ajustar a esta frase" in KaraokeSettings', () => {
    useDeckStore.setState((st) => ({
      decks: {
        ...st.decks,
        A: {
          ...st.decks.A,
          track: { videoId: 'v1', title: 'Tema', channel: 'Artista', durationSec: 180, thumbnailUrl: '', isLive: false },
          playing: true
        }
      }
    }));
    useMixerStore.setState({ crossfader: 0 });
    useKaraokeStore.setState({
      snapshot: { ...INITIAL_KARAOKE, flags: { ...INITIAL_KARAOKE.flags, lyrics: true } },
      lyrics: { has: true, offsetMs: 0 },
      lyricsStatus: 'synced',
      durationDiffSec: 4.5,
      speakerLatencyMs: 0
    });

    render(createElement(KaraokeSettings));
    expect(screen.getByText(/La letra puede ir corrida/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ajustar a esta frase' })).toBeTruthy();
    expect(screen.getByText('Latencia de parlantes (ms)')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Calibrar por toque' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Sumar 25 ms de latencia de parlantes' }));
    expect(useKaraokeStore.getState().speakerLatencyMs).toBe(25);
  });
});
