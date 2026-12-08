import { harmonicMatch } from '../../../shared/camelot';
import { looseSongKey } from '../../../shared/songIdentity';
import type { AutomixInsights, YouTubeTrack } from '../../../shared/types';
import { energyFitScore, type EnergyProfile } from '../pulso/energyCurve';
import { normalizedBpmDiffRatio } from '../pulso/transitionPlanner';
import { genreOf, isNeighbour, type Genre } from './genreOf';
import { MIN_VIEWS, isOfficial, passesQuality } from './qualityFilter';
import { parseViews } from './parseViews';

export const FAMOUS_VIEWS = 10_000_000;
export const NOVELTY_RATE = 0.2;
export const SONG_REPEAT_MS = 3 * 60 * 60 * 1000;
export const ARTIST_REPEAT_MS = 45 * 60 * 1000;
export const ARTIST_GAP = 4;

export interface PlayedRef {
  videoId: string;
  title: string;
  channel: string;
  artists?: string[];
  genre: Genre;
  playedAtMs?: number;
}

export interface ScoreContext {
  /** Songs on air so far, newest last. */
  recent: PlayedRef[];
  /** Songs in a row of the current genre needed before turning to a neighbour (4 to 6). */
  runTarget: number;
  /** When each song last played, by video id (this session). */
  lastPlayedAt: Map<string, number>;
  /** When each artist last played, by normalized artist key (this session). */
  lastArtistAt?: Map<string, number>;
  insights: Pick<
    AutomixInsights,
    | 'knownVideoIds'
    | 'affinity'
    | 'transitions'
    | 'recentSongKeys'
    | 'slotTopKeys'
    | 'topArtists'
    | 'nextTrackMap'
  > | null;
  now: number;
  /** True after the pool came back empty once: the run length rule is waived. */
  relaxRun?: boolean;
  /** True only after genre-bridge search also yielded zero scheduled matches. */
  relaxSchedule?: boolean;
  /** After a full cycle of radio seeds found nothing: the "same artist lately" rule is waived (quality and neighbour genre are not). */
  relaxArtist?: boolean;
  /** When true, enables Pulso energy curve, A->B transition bonus and 2 h anti-repeat. False = exact 3.8 parity. */
  pulsoEnabled?: boolean;
  energyProfile?: EnergyProfile;
  targetNextGenre?: Genre | null;
  /** Optional schedule-enforced genre allowlist for the active Pulso time slot. */
  allowedGenres?: Genre[] | null;
  /** Active on-air deck BPM and Camelot key for smooth Pulso progression. */
  activeBpm?: number | null;
  activeMusicalKey?: string | null;
}

export interface Scored {
  accepted: boolean;
  score: number;
  reason: string;
  genre: Genre;
  novel: boolean;
}

export const artistKey = (name: string): string =>
  name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s*-\s*topic$/, '')
    .replace(/vevo$/, '')
    .replace(/\s*(official|oficial)$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const artistsOf = (t: Pick<YouTubeTrack, 'channel' | 'artists'>): string[] =>
  (t.artists?.length ? t.artists : (t.channel ?? '').split(/\s*(?:,|&| x | y | feat\.? | ft\.? )\s*/i))
    .map(artistKey)
    .filter((k) => k.length >= 2);

/** Genre of the current run and how long it has lasted. */
export function currentRun(recent: PlayedRef[]): { genre: Genre; length: number } {
  const last = recent[recent.length - 1];
  if (!last) return { genre: 'otros', length: 0 };
  let length = 0;
  for (let i = recent.length - 1; i >= 0 && recent[i].genre === last.genre; i--) length++;
  return { genre: last.genre, length };
}

export function affinityOf(track: YouTubeTrack, affinity: Record<string, number> | undefined): number {
  if (!affinity) return 0;
  return artistsOf(track).reduce((sum, k) => sum + (affinity[k] ?? 0), 0);
}

export function isKnown(track: YouTubeTrack, ctx: Pick<ScoreContext, 'insights' | 'recent'>): boolean {
  return (
    ctx.recent.some((r) => r.videoId === track.videoId) ||
    (ctx.insights?.knownVideoIds.includes(track.videoId) ?? false)
  );
}

/** Pure decision for one automix candidate: accepted or not, with a score to rank the accepted ones. */
export function scoreCandidate(ctx: ScoreContext, track: YouTubeTrack): Scored {
  const run = currentRun(ctx.recent);
  const genre = genreOf(track, 'otros');
  const no = (reason: string): Scored => ({ accepted: false, score: -Infinity, reason, genre, novel: false });

  if (!passesQuality(track)) return no('calidad');

  const playedAt = ctx.lastPlayedAt.get(track.videoId);
  if (playedAt !== undefined && ctx.now - playedAt < SONG_REPEAT_MS) return no('repetida');

  const usePulso =
    ctx.pulsoEnabled ??
    Boolean(
      ctx.energyProfile ||
        ctx.insights?.transitions ||
        ctx.insights?.nextTrackMap ||
        ctx.insights?.recentSongKeys
    );
  const candKey = looseSongKey(track.title);
  if (usePulso && ctx.insights?.recentSongKeys?.length) {
    if ((candKey && ctx.insights.recentSongKeys.includes(candKey)) || ctx.insights.recentSongKeys.includes(track.videoId)) {
      return no('reciente (2 h)');
    }
  }

  const mine = new Set(artistsOf(track));
  for (const r of ctx.recent.slice(-ARTIST_GAP)) {
    if (r.videoId === track.videoId || (!ctx.relaxArtist && artistsOf(r).some((k) => mine.has(k)))) return no('artista reciente');
  }
  if (usePulso && !ctx.relaxArtist) {
    for (const k of mine) {
      const artistAt = ctx.lastArtistAt?.get(k);
      if (artistAt !== undefined && ctx.now - artistAt < ARTIST_REPEAT_MS) {
        return no('artista reciente (45 min)');
      }
    }
    for (const r of ctx.recent) {
      if (r.playedAtMs !== undefined && ctx.now - r.playedAtMs < ARTIST_REPEAT_MS) {
        if (artistsOf(r).some((k) => mine.has(k))) return no('artista reciente (45 min)');
      }
    }
  }

  const allowedSet =
    usePulso && !ctx.relaxSchedule && ctx.allowedGenres && ctx.allowedGenres.length > 0
      ? new Set(ctx.allowedGenres)
      : null;

  if (allowedSet && genre !== 'otros' && !allowedSet.has(genre)) {
    return no('fuera de horario');
  }

  if (ctx.recent.length > 0) {
    const scheduleAllowsJump = Boolean(allowedSet && allowedSet.has(genre));
    if (!scheduleAllowsJump && !isNeighbour(run.genre, genre)) return no('género lejano');
    const holdingAllowedRun = !allowedSet || allowedSet.has(run.genre);
    if (
      holdingAllowedRun &&
      genre !== run.genre &&
      run.genre !== 'otros' &&
      genre !== 'otros' &&
      !ctx.relaxRun &&
      run.length < ctx.runTarget
    ) {
      return no('aún no toca girar');
    }
    const singleScheduledGenre = Boolean(allowedSet && allowedSet.size === 1 && allowedSet.has(genre));
    if (
      usePulso &&
      !ctx.relaxRun &&
      !singleScheduledGenre &&
      run.genre !== 'otros' &&
      run.length >= ctx.runTarget &&
      genre === run.genre
    ) {
      return no('toca girar de género');
    }
  }

  const aff = affinityOf(track, ctx.insights?.affinity);
  if (aff <= -3) return no('el DJ lo evita');

  const views = parseViews(track.viewsText) ?? 0;
  const official = isOfficial(track);
  const novel =
    !isKnown(track, ctx) && (views >= FAMOUS_VIEWS || (official && views >= MIN_VIEWS));
  let score = 0.5;
  if (genre === run.genre) score += 0.15;
  if (official) score += 0.1;
  score += Math.min(0.15, Math.max(0, Math.log10(Math.max(views, 1) / MIN_VIEWS)) * 0.05);
  score += Math.max(-0.3, Math.min(0.3, aff / 10));

  if (usePulso) {
    const last = ctx.recent[ctx.recent.length - 1];
    if (last) {
      const lastKey = looseSongKey(last.title);
      const nextList = [
        ...(lastKey ? (ctx.insights?.transitions?.[lastKey] ?? []) : []),
        ...(ctx.insights?.transitions?.[last.videoId] ?? []),
        ...(lastKey ? (ctx.insights?.nextTrackMap?.[lastKey] ?? []) : [])
      ];
      if ((candKey && nextList.includes(candKey)) || nextList.includes(track.videoId)) {
        score += 0.25;
      }
    }
    if (candKey && ctx.insights?.slotTopKeys?.includes(candKey)) {
      score += 0.1;
    }
    if (ctx.insights?.topArtists?.length) {
      for (const a of ctx.insights.topArtists) {
        if (mine.has(artistKey(a.artist))) {
          score += Math.min(0.1, a.count * 0.02);
          break;
        }
      }
    }
    score += energyFitScore(genre, ctx.energyProfile ?? 'auto', new Date(ctx.now).getHours());
    if (allowedSet) {
      if (allowedSet.has(genre)) score += 0.25;
      if (ctx.targetNextGenre && genre === ctx.targetNextGenre) score += 0.15;
    } else if (ctx.recent.length > 0 && run.length >= ctx.runTarget && ctx.targetNextGenre && genre === ctx.targetNextGenre) {
      score += 0.15;
    }
    if (ctx.activeMusicalKey && track.musicalKey) {
      const hm = harmonicMatch(ctx.activeMusicalKey, track.musicalKey);
      if (hm === 'same' || hm === 'compatible') score += 0.1;
      else if (hm === 'energy') score += 0.05;
      else if (hm === 'clash') score -= 0.05;
    }
    if (ctx.activeBpm && track.bpm) {
      const diff = normalizedBpmDiffRatio(ctx.activeBpm, track.bpm);
      if (diff <= 0.08) score += 0.08;
      else if (diff > 0.22 && genre === run.genre) score -= 0.08;
    }
  }

  return { accepted: true, score, reason: 'ok', genre, novel };
}

/**
 * Picks the next song of the pool: about 20 % of the time a famous song that never played
 * here, otherwise the best scored. Null when nothing is accepted.
 */
export function pickBest(
  ctx: ScoreContext,
  pool: YouTubeTrack[],
  random: () => number
): { track: YouTubeTrack; scored: Scored } | null {
  const ranked = pool
    .map((track) => ({ track, scored: scoreCandidate(ctx, track) }))
    .filter((r) => r.scored.accepted)
    .sort((a, b) => b.scored.score - a.scored.score);
  if (ranked.length === 0) return null;
  const wantNovel = random() < NOVELTY_RATE;
  const preferred = ranked.filter((r) => r.scored.novel === wantNovel);
  return (preferred.length > 0 ? preferred : ranked)[0];
}
