import { describe, it, expect, vi } from 'vitest';
import { parseViews } from '../../../src/renderer/dj/automix/parseViews';
import { isOfficial, passesQuality } from '../../../src/renderer/dj/automix/qualityFilter';
import { genreOf, isGenrePlausibleForBpm, isNeighbour } from '../../../src/renderer/dj/automix/genreOf';
import {
  pickBest,
  scoreCandidate,
  type PlayedRef,
  type ScoreContext
} from '../../../src/renderer/dj/automix/scoreCandidate';
import { buildMomentSeeds, pickSeed } from '../../../src/renderer/dj/automix/momentSeeds';
import {
  QueueAndAutomixEngine,
  type AutomixCallbacks,
  type AutomixOptions,
  type AutomixTickContext
} from '../../../src/renderer/dj/QueueAndAutomixEngine';
import type { YouTubeTrack } from '../../../src/shared/types';

const id = (n: number): string => `vid${String(n).padStart(8, '0')}`;
const yt = (n: number, title: string, channel: string, extra: Partial<YouTubeTrack> = {}): YouTubeTrack => ({
  videoId: id(n), title, channel, durationSec: 200, thumbnailUrl: '', isLive: false, ...extra
});
const ref = (n: number, title: string, channel: string, genre: PlayedRef['genre']): PlayedRef => ({
  videoId: id(n), title, channel, genre
});
const ctx = (recent: PlayedRef[], over: Partial<ScoreContext> = {}): ScoreContext => ({
  recent, runTarget: 4, lastPlayedAt: new Map(), insights: { knownVideoIds: [], affinity: {} }, now: 1_000_000_000, ...over
});

describe('parseViews', () => {
  it.each([
    ['1,2 M de vistas', 1_200_000],
    ['1.2M views', 1_200_000],
    ['345 mil vistas', 345_000],
    ['1.234.567 vistas', 1_234_567],
    ['1,234,567 views', 1_234_567],
    ['2 mil millones de vistas', 2_000_000_000],
    ['850K views', 850_000],
    ['12 vistas', 12]
  ])('%s', (text, n) => expect(parseViews(text)).toBe(n));
  it('null without a number', () => {
    expect(parseViews('Sin vistas')).toBeNull();
    expect(parseViews(undefined)).toBeNull();
  });
});

describe('quality filter', () => {
  it('accepts official channels and 1M+ views', () => {
    expect(passesQuality(yt(1, 'Vivir', 'Marc Anthony - Topic'))).toBe(true);
    expect(passesQuality(yt(2, 'X', 'KarolGVEVO'))).toBe(true);
    expect(passesQuality(yt(3, 'Bichota', 'x', { official: true }))).toBe(true);
    expect(passesQuality(yt(4, 'Karol G - Bichota (Video Oficial)', 'KAROL G'))).toBe(true);
    expect(passesQuality(yt(5, 'Cover raro', 'Fulano', { viewsText: '3,4 M de vistas' }))).toBe(true);
  });
  it('rejects unofficial video without views or under 1M', () => {
    expect(passesQuality(yt(6, 'Cover raro', 'Fulano'))).toBe(false);
    expect(passesQuality(yt(7, 'Cover raro', 'Fulano', { viewsText: '345 mil vistas' }))).toBe(false);
    expect(isOfficial(yt(8, 'Cover raro', 'Fulano'))).toBe(false);
  });
  it('rejects 1-hour videos, mixes, compilations and playlist channels even with high views, while keeping individual tracks', () => {
    expect(
      passesQuality(
        yt(9, 'TOP HITS COVER 2026 🔥 VIRAL POP VIBES 💙 BEST ENGLISH MUSIC COLLECTION', 'Cynthia Pop Acoustic and Pop Mood 2026', {
          viewsText: '5 M de vistas',
          official: true
        })
      )
    ).toBe(false);
    expect(
      passesQuality(
        yt(10, 'Trending Best Pop Songs of 2026 ✨ || Top Hits in English 🎶 || Most Listened Pop Songs ever', 'Elena Playlist', {
          viewsText: '3 M de vistas',
          official: true
        })
      )
    ).toBe(false);
    expect(
      passesQuality(
        yt(11, 'Mega Mix Reggaeton 1 Hora Sin Parar', 'DJ Fiesta', {
          durationSec: 3600,
          viewsText: '12 M de vistas',
          official: true
        })
      )
    ).toBe(false);
    expect(
      passesQuality(yt(12, 'Salsa Enganchados Live Set', 'Salsa Club', { durationSec: 1500, viewsText: '2M views' }))
    ).toBe(false);
    expect(passesQuality(yt(13, 'Stream en vivo', 'Artista', { isLive: true, official: true }))).toBe(false);
    expect(passesQuality(yt(14, 'Tema sin duracion', 'Artista - Topic', { durationSec: 0, official: true }))).toBe(false);

    // Individual tracks including legitimate Remix, "24 Horas", and long salsa tracks pass cleanly
    expect(passesQuality(yt(15, 'Karol G - Tusa (Remix) (Official Video)', 'KarolGVEVO', { durationSec: 210 }))).toBe(true);
    expect(passesQuality(yt(16, 'Ozuna - 24 Horas (Video Oficial)', 'Ozuna', { durationSec: 215, official: true }))).toBe(true);
    expect(passesQuality(yt(17, 'Rubén Blades - Pedro Navaja', 'Rubén Blades - Topic', { durationSec: 441 }))).toBe(true);
  });
});

describe('genres', () => {
  it('lexicon first, then title words, then default otros without blind inheritance', () => {
    expect(genreOf(yt(1, 'Bichota', 'Karol G'))).toBe('reggaeton');
    expect(genreOf(yt(2, 'Cali Pachanguero', 'Grupo Niche - Topic'))).toBe('salsa');
    expect(genreOf(yt(3, 'Mix de vallenato viejo', 'Canal X'))).toBe('vallenato');
    expect(genreOf(yt(4, 'Algo sin pistas', 'Canal X'))).toBe('otros');
    expect(genreOf(yt(5, 'Inseguridad', 'Nanpa Básico - Topic'))).toBe('rap-hiphop');
    expect(genreOf(yt(6, 'El Ladrón', 'Sonora Dinamita'))).toBe('cumbia');
    expect(genreOf(yt(7, 'Cómo Te Voy a Olvidar', 'Los Ángeles Azules'))).toBe('cumbia');
  });
  it('never contradicts a lexicon artist by BPM and validates BPM plausibility half/double', () => {
    expect(isGenrePlausibleForBpm('reggaeton', 180)).toBe(true); // half-time 90
    expect(isGenrePlausibleForBpm('reggaeton', 128)).toBe(false);
    expect(isGenrePlausibleForBpm('electronica', 128)).toBe(true);
    expect(genreOf(yt(8, 'Inseguridad', 'Nanpa Básico'), 'otros', 128)).toBe('rap-hiphop');
    expect(genreOf(yt(9, 'Tema sin pistas', 'Desconocido'), 'salsa', 135)).toBe('otros');
  });
  it('does not inherit salsa onto an unknown artist in Automix or scoreCandidate', async () => {
    const recentSalsa = [ref(1, 'Vivir Mi Vida', 'Marc Anthony', 'salsa')];
    const unknownCandidate = yt(10, 'Tema Sin Pistas', 'Artista Desconocido', { official: true });
    expect(scoreCandidate(ctx(recentSalsa), unknownCandidate).genre).toBe('otros');

    const engine = new QueueAndAutomixEngine();
    const cbs: AutomixCallbacks = {
      loadDeck: vi.fn(async () => {}),
      startTransition: vi.fn(async () => {}),
      onTrackSkipped: vi.fn()
    };
    const baseTick: AutomixTickContext = {
      activeDeck: 'A',
      activeVideoId: id(11),
      otherDeckVideoId: null,
      elapsedSec: 10,
      remainingSec: 100,
      isActivePlaying: true,
      isActiveEnded: false
    };
    await engine.tick(
      { ...baseTick, activeTitle: 'Cali Pachanguero', activeChannel: 'Grupo Niche' },
      { enabled: true, preloadLeadSec: 30, crossfadeDurationSec: 8, outroTriggerSec: 8, autoRadioEnabled: false, fadeType: 'smart-crossfade', pulsoEnabled: true },
      cbs
    );
    await engine.tick(
      { ...baseTick, activeVideoId: id(12), activeTitle: 'Inseguridad', activeChannel: 'Nanpa Básico' },
      { enabled: true, preloadLeadSec: 30, crossfadeDurationSec: 8, outroTriggerSec: 8, autoRadioEnabled: false, fadeType: 'smart-crossfade', pulsoEnabled: true },
      cbs
    );
    expect(engine.getPulsoStatus().tanda.genre).toBe('rap-hiphop');

    await engine.tick(
      { ...baseTick, activeVideoId: id(13), activeTitle: 'Algo Desconocido', activeChannel: 'Canal X' },
      { enabled: true, preloadLeadSec: 30, crossfadeDurationSec: 8, outroTriggerSec: 8, autoRadioEnabled: false, fadeType: 'smart-crossfade', pulsoEnabled: true },
      cbs
    );
    expect(engine.getPulsoStatus().tanda.genre).toBe('otros');
  });
  it('neighbour matrix', () => {
    expect(isNeighbour('reggaeton', 'pop-latino')).toBe(true);
    expect(isNeighbour('pop-latino', 'electronica')).toBe(true);
    expect(isNeighbour('salsa', 'merengue')).toBe(true);
    expect(isNeighbour('vallenato', 'popular')).toBe(true);
    expect(isNeighbour('reggaeton', 'balada')).toBe(false);
    expect(isNeighbour('salsa', 'reggaeton')).toBe(false);
  });
});

describe('scoreCandidate', () => {
  const reggaeton = [1, 2, 3, 4, 5].map((n) => ref(n, `Tema ${n}`, `Artista${n}`, 'reggaeton'));
  it('rejects reggaeton to balada', () => {
    const r = scoreCandidate(ctx(reggaeton), yt(20, 'Mi Verdad', 'Cristian Castro - Topic'));
    expect(r.accepted).toBe(false);
    expect(r.reason).toBe('género lejano');
  });
  it('rejects an unofficial video with no views', () => {
    expect(scoreCandidate(ctx(reggaeton), yt(21, 'Algo reggaeton', 'Fulano')).reason).toBe('calidad');
  });
  it('accepts a famous novelty of the same genre and flags it novel', () => {
    const r = scoreCandidate(ctx(reggaeton), yt(22, 'Gata Only', 'FloyyMenor', { viewsText: '250 M de vistas', official: true, artists: ['Feid'] }));
    expect(r.accepted).toBe(true);
    expect(r.novel).toBe(true);
  });
  it('does not call a known song novel', () => {
    const c = ctx(reggaeton, { insights: { knownVideoIds: [id(22)], affinity: {} } });
    expect(scoreCandidate(c, yt(22, 'Gata Only', 'x', { official: true, viewsText: '250 M', artists: ['Feid'] })).novel).toBe(false);
  });
  it('holds the genre for the run target, then allows a neighbour', () => {
    const short = ctx(reggaeton.slice(0, 2).map((r, i) => ({ ...r, artists: [`a${i}`] })), { runTarget: 4 });
    const neighbourTrack = yt(25, 'Bidi Bom Bom', 'Camilo - Topic', { official: true });
    expect(scoreCandidate(short, neighbourTrack).reason).toBe('aún no toca girar');
    expect(scoreCandidate(ctx(reggaeton), neighbourTrack).accepted).toBe(true);
  });
  it('no artist in the last 4, no song in the last 3 h', () => {
    const recent = [ref(1, 'a', 'Karol G', 'reggaeton'), ref(2, 'b', 'Feid', 'reggaeton')];
    expect(scoreCandidate(ctx(recent), yt(30, 'Otra', 'Karol G - Topic')).reason).toBe('artista reciente');
    const played = new Map([[id(31), 1_000_000_000 - 3_600_000]]);
    expect(scoreCandidate(ctx(recent, { lastPlayedAt: played }), yt(31, 'Otra', 'Ozuna - Topic')).reason).toBe('repetida');
    const old = new Map([[id(31), 1_000_000_000 - 4 * 3_600_000]]);
    expect(scoreCandidate(ctx(recent, { lastPlayedAt: old }), yt(31, 'Otra', 'Ozuna - Topic')).accepted).toBe(true);
  });
  it('skip feedback (negative affinity) rejects, likes rank higher', () => {
    const recent = [ref(1, 'a', 'Feid', 'reggaeton')];
    const bad = ctx(recent, { insights: { knownVideoIds: [], affinity: { ozuna: -3.2 } } });
    expect(scoreCandidate(bad, yt(40, 'X', 'Ozuna - Topic')).reason).toBe('el DJ lo evita');
    const liked = ctx(recent, { insights: { knownVideoIds: [], affinity: { ozuna: 3 } } });
    const neutral = ctx(recent);
    const t = yt(41, 'X', 'Ozuna - Topic');
    expect(scoreCandidate(liked, t).score).toBeGreaterThan(scoreCandidate(neutral, t).score);
  });
  it('pickBest asks for novelty about 20% of the time', () => {
    const recent = [ref(1, 'a', 'Feid', 'reggaeton')];
    const known = yt(50, 'Conocida', 'Ozuna - Topic');
    const novel = yt(51, 'Famosa nueva', 'Anuel AA', { viewsText: '900 M de vistas', official: true });
    const c = ctx(recent, { insights: { knownVideoIds: [known.videoId], affinity: { ozuna: 1 } } });
    expect(pickBest(c, [known, novel], () => 0.1)?.track.videoId).toBe(novel.videoId);
    expect(pickBest(c, [known, novel], () => 0.9)?.track.videoId).toBe(known.videoId);
  });
});

describe('moment seeds', () => {
  it('weights current 0.45, top artists 0.30, same weekday/hour 0.25', () => {
    const recent = [ref(1, 'a', 'Feid', 'reggaeton'), ref(2, 'b', 'Feid', 'reggaeton'), ref(3, 'c', 'Ozuna', 'reggaeton')];
    const seeds = buildMomentSeeds({
      current: id(3),
      recent,
      slot: [{ videoId: id(9), title: 's', channel: 'c', plays: 3 }]
    });
    const w = (v: string) => seeds.find((s) => s.videoId === v)?.weight ?? 0;
    expect(w(id(9))).toBeCloseTo(0.25);
    expect(w(id(2))).toBeCloseTo(0.3 * (2 / 3));
    expect(w(id(3))).toBeCloseTo(0.45 + 0.3 * (1 / 3));
    expect(seeds.reduce((s, e) => s + e.weight, 0)).toBeCloseTo(1);
    expect(pickSeed(seeds, () => 0.99)?.videoId).toBe(seeds[seeds.length - 1].videoId);
  });
});

describe('Automix engine with smart rules', () => {
  const OPTS: AutomixOptions = {
    enabled: true, preloadLeadSec: 30, preloadMode: 'immediate', crossfadeDurationSec: 8,
    outroTriggerSec: 8, autoRadioEnabled: true, fadeType: 'smart-crossfade'
  };
  const tick: AutomixTickContext = {
    activeDeck: 'A', activeVideoId: id(1), otherDeckVideoId: null, elapsedSec: 60, remainingSec: 120,
    isActivePlaying: true, isActiveEnded: false, activeTitle: 'Feid - Normal', activeChannel: 'Feid'
  };
  it('queues only quality, same-genre songs and tags them for skip feedback', async () => {
    const engine = new QueueAndAutomixEngine();
    const pool = [
      yt(60, 'Cristian Castro - Azul', 'Cristian Castro', { official: true }),
      yt(61, 'Cover', 'Fulano'),
      yt(62, 'Ozuna - Hola', 'Ozuna', { official: true })
    ];
    const cbs: AutomixCallbacks = {
      loadDeck: vi.fn(async () => {}), startTransition: vi.fn(async () => {}), onTrackSkipped: vi.fn(),
      fetchSuggestedTracks: async () => pool,
      getAutomixInsights: async () => ({ slotTracks: [], knownVideoIds: [], affinity: {} })
    };
    await engine.tick(tick, OPTS, cbs);
    const queued = engine.getQueue().map((q) => q.track.videoId);
    expect(queued).toEqual([id(62)]);
    expect(engine.getQueue()[0].track.recommendReason).toBeTruthy();
  });
});
