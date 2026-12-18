import { describe, expect, it, vi } from 'vitest';
import type { YouTubeTrack } from '../../../src/shared/types';
import { QueueAndAutomixEngine } from '../../../src/renderer/dj/QueueAndAutomixEngine';
import { pickBest, scoreCandidate } from '../../../src/renderer/dj/automix/scoreCandidate';
import {
  GENRE_SEARCH_QUERIES,
  buildGuestMomentFromSlot,
  SELECTABLE_PULSO_GENRES,
  chooseScheduledNextGenre,
  createDefaultBarSchedule,
  formatMinuteHHMM,
  getActiveScheduleSlot,
  isMinuteInRange,
  parseHHMMToMinute,
  pickGenreSearchQuery,
  sanitizeScheduleSlots,
  type PulsoScheduleSlot
} from '../../../src/renderer/dj/pulso/schedulePlanner';

function makeTrack(
  videoId: string,
  title: string,
  channel: string,
  extra: Partial<YouTubeTrack> = {}
): YouTubeTrack {
  return {
    videoId,
    title,
    channel,
    durationSec: 210,
    thumbnailUrl: '',
    isLive: false,
    official: true,
    viewsText: '20M views',
    ...extra
  };
}

describe('Pulso schedulePlanner & smart scoring', () => {
  it('handles normal, full-day, and midnight-wrapping time ranges', () => {
    expect(isMinuteInRange(18 * 60, 17 * 60, 21 * 60)).toBe(true);
    expect(isMinuteInRange(21 * 60, 17 * 60, 21 * 60)).toBe(false);
    // Crossing midnight: 22:00 -> 02:00
    expect(isMinuteInRange(23 * 60 + 30, 22 * 60, 2 * 60)).toBe(true);
    expect(isMinuteInRange(1 * 60 + 15, 22 * 60, 2 * 60)).toBe(true);
    expect(isMinuteInRange(2 * 60, 22 * 60, 2 * 60)).toBe(false);
    expect(isMinuteInRange(15 * 60, 22 * 60, 2 * 60)).toBe(false);
    // Full day when start === end
    expect(isMinuteInRange(12 * 60, 8 * 60, 8 * 60)).toBe(true);
  });

  it('selects active slot by local time and covers 23:59 in bar preset without gaps', () => {
    const bar = createDefaultBarSchedule();
    const at2359 = new Date(2026, 11, 8, 23, 59).getTime();
    const at0030 = new Date(2026, 11, 9, 0, 30).getTime();
    const at1800 = new Date(2026, 11, 8, 18, 0).getTime();
    expect(getActiveScheduleSlot(bar, at1800)?.label).toBe('Tardeo');
    expect(getActiveScheduleSlot(bar, at2359)?.label).toBe('Calentamiento');
    expect(getActiveScheduleSlot(bar, at0030)?.label).toBe('Hora pico');

    expect(formatMinuteHHMM(parseHHMMToMinute('22:05'))).toBe('22:05');
    expect(sanitizeScheduleSlots([{ genres: ['salsa', 'salsa', 'invalid'], startMinute: 2000 }])[0].genres).toEqual(['salsa']);
  });

  it('rotates among 2+ genres in a slot without repeating the current genre', () => {
    const multiSlot: PulsoScheduleSlot = {
      id: 's1',
      label: 'Mixto',
      startMinute: 20 * 60,
      endMinute: 2 * 60,
      genres: ['salsa', 'reggaeton', 'vallenato'],
      enabled: true
    };
    const next1 = chooseScheduledNextGenre(multiSlot, 'salsa', ['vallenato', 'salsa'], () => 0);
    expect(next1).toBe('reggaeton');

    const singleSlot: PulsoScheduleSlot = {
      ...multiSlot,
      genres: ['reggaeton']
    };
    expect(chooseScheduledNextGenre(singleSlot, 'reggaeton', ['reggaeton'], () => 0)).toBe('reggaeton');
  });

  it('enforces allowedGenres, allows non-neighbour scheduled jumps, and boosts Camelot + BPM fit', () => {
    const baseCtx = {
      recent: [{ videoId: 'v0', title: 'Cali Pachanguero', channel: 'Grupo Niche', genre: 'salsa' as const }],
      runTarget: 2,
      lastPlayedAt: new Map<string, number>(),
      insights: null,
      now: Date.now(),
      pulsoEnabled: true,
      allowedGenres: ['salsa', 'reggaeton'] as Array<'salsa' | 'reggaeton'>,
      activeBpm: 100,
      activeMusicalKey: '8A'
    };

    const outOfSchedule = makeTrack('v1', 'La Creciente', 'Binomio de Oro'); // vallenato
    expect(scoreCandidate(baseCtx, outOfSchedule)).toMatchObject({
      accepted: false,
      reason: 'fuera de horario'
    });

    const harmonicBpmMatch = makeTrack('v2', 'Provenza', 'Karol G', {
      bpm: 102,
      musicalKey: '9A'
    });
    const clashTrack = makeTrack('v3', 'Tusa', 'Karol G', {
      bpm: 132,
      musicalKey: '3B'
    });
    // Jump from salsa -> reggaeton (non-neighbour normally) is accepted when both are in allowedGenres
    const ctxReadyToTurn = {
      ...baseCtx,
      recent: [
        { videoId: 'v0', title: 'Cali Pachanguero', channel: 'Grupo Niche', genre: 'salsa' as const },
        { videoId: 'v0b', title: 'Llorarás', channel: 'Oscar D Leon', genre: 'salsa' as const }
      ]
    };
    const sMatch = scoreCandidate(ctxReadyToTurn, harmonicBpmMatch);
    const sClash = scoreCandidate(ctxReadyToTurn, clashTrack);
    expect(sMatch.accepted).toBe(true);
    expect(sClash.accepted).toBe(true);
    expect(sMatch.score).toBeGreaterThan(sClash.score);

    // Single-genre slot never rejects same-genre after runTarget is reached
    const singlePick = pickBest(
      {
        ...ctxReadyToTurn,
        recent: [
          { videoId: 'r1', title: 'Provenza', channel: 'Karol G', genre: 'reggaeton' },
          { videoId: 'r2', title: 'Bichota', channel: 'Karol G', genre: 'reggaeton' }
        ],
        allowedGenres: ['reggaeton']
      },
      [makeTrack('r3', 'Feliz Cumpleaños Ferxxo', 'Feid')],
      () => 0.5
    );
    expect(singlePick?.track.videoId).toBe('r3');
  });

  it('uses searchGenreTracks bridge when YouTube radio lacks tracks for the active schedule slot', async () => {
    const engine = new QueueAndAutomixEngine();
    const slotTime = new Date(2026, 11, 8, 22, 30).getTime();
    const scheduleSlots: PulsoScheduleSlot[] = [
      {
        id: 'night',
        label: 'Reggaetón y Champeta',
        startMinute: 22 * 60,
        endMinute: 2 * 60,
        genres: ['reggaeton', 'champeta'],
        enabled: true
      }
    ];

    const searchGenreTracks = vi.fn(async (_genre: string, _excludeIds: string[]) => [
      makeTrack('regYT123456', 'Provenza', 'Karol G')
    ]);
    const loadDeck = vi.fn(async () => {});

    await engine.tick(
      {
        activeDeck: 'A',
        activeVideoId: 'salYT123456',
        otherDeckVideoId: null,
        elapsedSec: 20,
        remainingSec: 25,
        isActivePlaying: true,
        isActiveEnded: false,
        activeTitle: 'Cali Pachanguero',
        activeChannel: 'Grupo Niche',
        activeBpm: 98,
        activeMusicalKey: '8A'
      },
      {
        enabled: true,
        preloadLeadSec: 30,
        crossfadeDurationSec: 6,
        outroTriggerSec: 8,
        autoRadioEnabled: true,
        fadeType: 'smart-crossfade',
        pulsoEnabled: true,
        scheduleSlots
      },
      {
        loadDeck,
        startTransition: vi.fn(async () => {}),
        onTrackSkipped: vi.fn(),
        // Radio returned only out-of-schedule salsa
        fetchSuggestedTracks: vi.fn(async () => [
          makeTrack('salYT999999', 'Idilio', 'Willie Colon')
        ]),
        getAutomixInsights: vi.fn(async () => null),
        searchGenreTracks
      },
      slotTime
    );

    expect(searchGenreTracks).toHaveBeenCalledTimes(1);
    expect(['reggaeton', 'champeta']).toContain(searchGenreTracks.mock.calls[0][0]);
    expect(loadDeck).toHaveBeenCalledWith(
      'B',
      expect.objectContaining({ videoId: 'regYT123456' })
    );
    expect(engine.getPulsoStatus(slotTime).activeScheduleSlot?.label).toBe('Reggaetón y Champeta');
  });

  it('rejects unknown-genre tracks during strict scheduled slots and queries iconic artists instead of mix/hit compilations', () => {
    const unknown = makeTrack('unk00000001', 'Cancion Sin Genero', 'Canal X');
    expect(
      scoreCandidate(
        {
          recent: [{ videoId: 'v0', title: 'Provenza', channel: 'Karol G', genre: 'reggaeton' }],
          runTarget: 3,
          lastPlayedAt: new Map(),
          insights: null,
          now: Date.now(),
          pulsoEnabled: true,
          allowedGenres: ['reggaeton']
        },
        unknown
      )
    ).toMatchObject({ accepted: false, reason: 'fuera de horario' });

    for (const genre of SELECTABLE_PULSO_GENRES) {
      const q = pickGenreSearchQuery(genre, () => 0.25);
      expect(q.length).toBeGreaterThan(4);
      expect(/\b(mix|playlist|top\s*hits|compilaci[oó]n)\b/i.test(q)).toBe(false);
      expect(/\b(mix|playlist|top\s*hits)\b/i.test(GENRE_SEARCH_QUERIES[genre])).toBe(false);
    }
  });

  it('builds a guest-facing moment only when guestNoticeEnabled is true on an enabled slot', () => {
    expect(buildGuestMomentFromSlot(null)).toBeNull();
    expect(
      buildGuestMomentFromSlot({
        id: 's1',
        label: 'Baile',
        startMinute: 21 * 60,
        endMinute: 0,
        genres: ['salsa', 'merengue'],
        enabled: true,
        guestNoticeEnabled: false,
        guestNoticeTitle: '¡Empieza el baile!'
      })
    ).toBeNull();

    expect(
      buildGuestMomentFromSlot({
        id: 's2',
        label: 'Baile',
        startMinute: 21 * 60,
        endMinute: 0,
        genres: ['salsa', 'merengue', 'bachata'],
        enabled: true,
        guestNoticeEnabled: true,
        guestNoticeTitle: '¡Empieza el baile!',
        guestNoticeBody: 'Pide tu salsa o merengue favorito.'
      })
    ).toEqual({
      title: '¡Empieza el baile!',
      body: 'Pide tu salsa o merengue favorito.',
      genres: ['Salsa', 'Merengue', 'Bachata']
    });
  });
});
