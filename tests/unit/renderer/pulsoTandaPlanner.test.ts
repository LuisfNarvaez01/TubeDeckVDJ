import { describe, expect, it, vi } from 'vitest';
import type { ExternalHistoryInsight } from '../../../src/shared/externalHistory';
import type { YouTubeTrack } from '../../../src/shared/types';
import {
  QueueAndAutomixEngine,
  type AutomixOptions
} from '../../../src/renderer/dj/QueueAndAutomixEngine';
import { isNeighbour, type Genre } from '../../../src/renderer/dj/automix/genreOf';
import { scoreCandidate, type PlayedRef } from '../../../src/renderer/dj/automix/scoreCandidate';
import {
  GENRE_ENERGY,
  energyFitScore,
  targetEnergyFor
} from '../../../src/renderer/dj/pulso/energyCurve';
import {
  buildTandaStatus,
  TANDA_MAX,
  TANDA_MIN,
  chooseNextGenreHint,
  drawTandaTarget,
  shouldHoldCurrentGenre
} from '../../../src/renderer/dj/pulso/tandaPlanner';

const ALL_GENRES: Genre[] = [
  'reggaeton',
  'pop-latino',
  'salsa',
  'merengue',
  'bachata',
  'vallenato',
  'popular',
  'balada',
  'rock-es',
  'pop-anglo',
  'electronica',
  'regional-mx',
  'champeta',
  'otros'
];

const yt = (n: number, title: string, channel: string, extra: Partial<YouTubeTrack> = {}): YouTubeTrack => ({
  videoId: `vid${String(n).padStart(8, '0')}`,
  title,
  channel,
  durationSec: 210,
  thumbnailUrl: '',
  isLive: false,
  official: true,
  ...extra
});

describe('Pulso energyCurve, tandaPlanner, ExternalHistoryInsight & 3.8 parity', () => {
  it('defines explicit base energy (1-5) for every genre in genreOf and follows hourly auto curve', () => {
    for (const g of ALL_GENRES) {
      expect(GENRE_ENERGY[g]).toBeGreaterThanOrEqual(1);
      expect(GENRE_ENERGY[g]).toBeLessThanOrEqual(5);
    }
    expect(targetEnergyFor('warmup', 22)).toBeLessThan(targetEnergyFor('peak', 22));
    expect(targetEnergyFor('auto', 18)).toBeLessThan(targetEnergyFor('auto', 23));
    expect(energyFitScore('balada', 'warmup', 18)).toBeGreaterThan(
      energyFitScore('electronica', 'warmup', 18)
    );
    expect(energyFitScore('electronica', 'peak', 23)).toBeGreaterThan(
      energyFitScore('balada', 'peak', 23)
    );
  });

  it('plans 2-4 song tandas before rotating to a LINKS neighbour and yields immediately to QR requests', () => {
    expect(drawTandaTarget(() => 0)).toBe(TANDA_MIN);
    expect(drawTandaTarget(() => 0.99)).toBe(TANDA_MAX);

    const hint = chooseNextGenreHint('salsa', 'peak', 23, () => 0);
    expect(hint).not.toBeNull();
    expect(isNeighbour('salsa', hint!)).toBe(true);

    const recent: PlayedRef[] = [
      { videoId: 'vid00000001', title: 'Salsa 1', channel: 'Marc Anthony', genre: 'salsa' },
      { videoId: 'vid00000002', title: 'Salsa 2', channel: 'Grupo Niche', genre: 'salsa' }
    ];
    expect(shouldHoldCurrentGenre(recent, 3, false)).toBe(true);
    expect(shouldHoldCurrentGenre(recent, 3, true)).toBe(false); // QR request wins immediately
    expect(shouldHoldCurrentGenre(recent, 2, false)).toBe(false);
  });

  it('preserves exact 3.8 behavior when pulsoEnabled = false (even with ExternalHistoryInsight present)', async () => {
    const engine = new QueueAndAutomixEngine();
    engine.random = () => 0.99; // 3.8 draws runTarget = 6; Pulso draws 4
    const loadDeck = vi.fn(async () => {});
    const startTransition = vi.fn(async () => {});
    const fetchSuggestedTracks = vi.fn(async () => [
      yt(10, 'Salsa Nueva', 'Grupo Niche - Topic', { viewsText: '5 M de vistas' })
    ]);
    const getAutomixInsights = vi.fn(async () => ({
      slotTracks: [],
      knownVideoIds: [],
      affinity: {},
      recentSongKeys: ['salsanueva']
    }));

    const baseOpts: AutomixOptions = {
      enabled: true,
      preloadLeadSec: 30,
      crossfadeDurationSec: 8,
      outroTriggerSec: 8,
      autoRadioEnabled: true,
      fadeType: 'smart-crossfade',
      pulsoEnabled: false
    };

    await engine.tick(
      {
        activeDeck: 'A',
        activeVideoId: 'vid00000001',
        otherDeckVideoId: null,
        elapsedSec: 10,
        remainingSec: 25,
        isActivePlaying: true,
        isActiveEnded: false,
        activeTitle: 'Vivir Mi Vida',
        activeChannel: 'Marc Anthony'
      },
      baseOpts,
      { loadDeck, startTransition, onTrackSkipped: vi.fn(), fetchSuggestedTracks, getAutomixInsights },
      1_000_000
    );

    // 3.8 ignores recentSongKeys when pulsoEnabled=false, so Salsa Nueva is accepted and preloaded
    expect(loadDeck).toHaveBeenCalledTimes(1);
    expect(engine.getPulsoStatus().enabled).toBe(false);
  });

  it('applies A->B transition bonus and 2 h anti-repeat exclusion from ExternalHistoryInsight when Pulso is active', () => {
    const external: ExternalHistoryInsight = {
      recentSongKeys: ['temaen2h'],
      slotTopKeys: ['temasiguiente'],
      topArtists: [{ artist: 'Feid', count: 5 }],
      nextTrackMap: { vivirmivida: ['temasiguiente'] }
    };

    const recent: PlayedRef[] = [
      { videoId: 'vid00000001', title: 'Marc Anthony - Vivir Mi Vida (Official)', channel: 'Marc Anthony', genre: 'salsa' }
    ];

    const blocked = scoreCandidate(
      {
        recent,
        runTarget: 3,
        lastPlayedAt: new Map(),
        insights: {
          knownVideoIds: [],
          affinity: {},
          recentSongKeys: external.recentSongKeys,
          transitions: external.nextTrackMap
        },
        now: new Date(2026, 11, 7, 23, 0).getTime(),
        pulsoEnabled: true,
        energyProfile: 'peak'
      },
      yt(2, 'Tema En 2H', 'Grupo Niche', { viewsText: '3 M de vistas' })
    );
    expect(blocked.accepted).toBe(false);
    expect(blocked.reason).toBe('reciente (2 h)');

    const boosted = scoreCandidate(
      {
        recent,
        runTarget: 3,
        lastPlayedAt: new Map(),
        insights: {
          knownVideoIds: [],
          affinity: {},
          recentSongKeys: external.recentSongKeys,
          transitions: external.nextTrackMap,
          slotTopKeys: external.slotTopKeys
        },
        now: new Date(2026, 11, 7, 23, 0).getTime(),
        pulsoEnabled: true,
        energyProfile: 'peak'
      },
      yt(3, 'Tema Siguiente', 'Grupo Niche', { viewsText: '3 M de vistas' })
    );
    const plain = scoreCandidate(
      {
        recent,
        runTarget: 3,
        lastPlayedAt: new Map(),
        insights: { knownVideoIds: [], affinity: {} },
        now: new Date(2026, 11, 7, 23, 0).getTime(),
        pulsoEnabled: true,
        energyProfile: 'peak'
      },
      yt(4, 'Tema Cualquiera', 'El Gran Combo', { viewsText: '3 M de vistas' })
    );
    expect(boosted.accepted).toBe(true);
    expect(plain.accepted).toBe(true);
    expect(boosted.score).toBeGreaterThan(plain.score);
  });

  it('gives QR requests immediate priority over Pulso tandas', async () => {
    const engine = new QueueAndAutomixEngine();
    const requestTrack = yt(50, 'Balada Pedida', 'Luis Miguel');
    const radioTrack = yt(51, 'Salsa Radio', 'Grupo Niche');
    engine.enqueue(radioTrack, 'youtube-radio');
    engine.enqueue(requestTrack, 'request', { requestId: 'r1', table: 'Mesa 3', guest: 'Ana' });

    const loadDeck = vi.fn(async () => {});
    await engine.tick(
      {
        activeDeck: 'A',
        activeVideoId: 'vid00000001',
        otherDeckVideoId: null,
        elapsedSec: 10,
        remainingSec: 25,
        isActivePlaying: true,
        isActiveEnded: false,
        activeTitle: 'Vivir Mi Vida',
        activeChannel: 'Marc Anthony'
      },
      {
        enabled: true,
        preloadLeadSec: 30,
        crossfadeDurationSec: 8,
        outroTriggerSec: 8,
        autoRadioEnabled: true,
        fadeType: 'smart-crossfade',
        pulsoEnabled: true,
        energyProfile: 'peak'
      },
      { loadDeck, startTransition: vi.fn(async () => {}), onTrackSkipped: vi.fn() }
    );

    expect(loadDeck).toHaveBeenCalledWith('B', requestTrack);
  });
});


describe('Pulso planning integration', () => {
  it('draws short tandas without forcing a two-song minimum', () => {
    expect(drawTandaTarget(() => 0, 'short')).toBe(1);
    expect(drawTandaTarget(() => 0.999, 'short')).toBe(2);
    expect(buildTandaStatus([], 1, 'auto', 20, null, 'short').targetInTanda).toBe(1);
  });
  it('starts a planned ten-second mix before a three-second trigger and applies size next tanda', async () => {
    const engine = new QueueAndAutomixEngine();
    engine.random = () => 0;
    const next = yt(70, 'Provenza', 'Karol G');
    engine.enqueue(next);
    const context = { otherDeckVideoId: null, activeDeck: 'A' as const, activeVideoId: 'active', elapsedSec: 200, remainingSec: 10, isActivePlaying: true, isActiveEnded: false, activeTitle: 'Tusa', activeChannel: 'Karol G' };
    const options: AutomixOptions = { enabled: true, pulsoEnabled: true, tandaSize: 'standard', preloadLeadSec: 30, crossfadeDurationSec: 3, outroTriggerSec: 3, autoRadioEnabled: false, fadeType: 'smart-crossfade' };
    const startTransition = vi.fn(async () => {});
    const onTransitionStarted = vi.fn();
    await engine.tick(context, options, { loadDeck: vi.fn(async () => {}), startTransition, onTrackSkipped: vi.fn(), planTransitionSec: () => 10, onTransitionStarted });
    expect(startTransition).toHaveBeenCalledWith('A', 'B', 10, 'smart-crossfade');
    expect(onTransitionStarted).toHaveBeenCalledWith('A', 'B');
    expect(engine.getPulsoStatus().tanda.targetInTanda).toBe(2);
    await engine.tick({ ...context, activeVideoId: 'active2', remainingSec: 100 }, { ...options, tandaSize: 'short' }, { loadDeck: vi.fn(async () => {}), startTransition, onTrackSkipped: vi.fn() });
    expect(engine.getPulsoStatus().tanda.targetInTanda).toBe(2);
    await engine.tick({ ...context, activeVideoId: 'active3', activeTitle: 'Cali Pachanguero', activeChannel: 'Grupo Niche', remainingSec: 100 }, { ...options, tandaSize: 'short' }, { loadDeck: vi.fn(async () => {}), startTransition, onTrackSkipped: vi.fn() });
    expect(engine.getPulsoStatus().tanda.targetInTanda).toBe(1);
  });
});
