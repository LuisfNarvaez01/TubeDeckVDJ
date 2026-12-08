import { isNeighbour, type Genre } from '../automix/genreOf';
import { currentRun, type PlayedRef } from '../automix/scoreCandidate';
import { energyFitScore, GENRE_ENERGY, type EnergyProfile } from './energyCurve';

export const TANDA_MIN = 2;
export const TANDA_MAX = 4;

export type TandaSize = 'short' | 'standard';

export const TANDA_BOUNDS: Record<TandaSize, { min: number; max: number }> = {
  short: { min: 1, max: 2 },
  standard: { min: 2, max: 4 }
};

export interface TandaStatus {
  genre: Genre;
  playedInTanda: number;
  targetInTanda: number;
  nextGenreHint: Genre | null;
}

const ALL_GENRES = (Object.keys(GENRE_ENERGY) as Genre[]).filter((g) => g !== 'otros');

export function drawTandaTarget(
  randomOrSize: (() => number) | TandaSize = Math.random,
  sizeArg: TandaSize = 'standard'
): number {
  const random = typeof randomOrSize === 'function' ? randomOrSize : Math.random;
  const size = typeof randomOrSize === 'string' ? randomOrSize : sizeArg;
  const { min, max } = TANDA_BOUNDS[size];
  return min + Math.floor(Math.min(0.9999, Math.max(0, random())) * (max - min + 1));
}

/** Returns neighbouring genres ranked by the active energy profile and hour of day. */
export function listNeighbourGenres(
  currentGenre: Genre,
  profile: EnergyProfile,
  hourOfDay: number
): Genre[] {
  return ALL_GENRES
    .filter((g) => g !== currentGenre && isNeighbour(currentGenre, g))
    .map((g) => ({ genre: g, score: energyFitScore(g, profile, hourOfDay) }))
    .sort((a, b) => b.score - a.score)
    .map((r) => r.genre);
}

/**
 * Picks the best neighbouring genre (from `LINKS` in `genreOf.ts`) for the next tanda,
 * ranked by the active energy profile and hour of day.
 */
export function chooseNextGenreHint(
  currentGenre: Genre,
  profile: EnergyProfile,
  hourOfDay: number,
  random: () => number = Math.random
): Genre | null {
  const candidates = ALL_GENRES.filter((g) => g !== currentGenre && isNeighbour(currentGenre, g));
  if (candidates.length === 0) return null;

  const ranked = candidates
    .map((g) => ({ genre: g, score: energyFitScore(g, profile, hourOfDay) }))
    .sort((a, b) => b.score - a.score);

  const topScore = ranked[0].score;
  const close = ranked.filter((r) => topScore - r.score <= 0.05);
  const idx = Math.floor(Math.min(0.9999, Math.max(0, random())) * close.length);
  return close[idx].genre;
}

/**
 * Keeps the current genre while `run.length < tandaTarget`, unless a guest QR request
 * is waiting (requests always take immediate priority).
 */
export function shouldHoldCurrentGenre(
  recent: PlayedRef[],
  tandaTarget: number,
  hasGuestRequest: boolean
): boolean {
  if (hasGuestRequest) return false;
  const run = currentRun(recent);
  if (run.genre === 'otros' || run.length === 0) return false;
  return run.length < tandaTarget;
}

export function buildTandaStatus(
  recent: PlayedRef[],
  tandaTarget: number,
  profile: EnergyProfile,
  hourOfDay: number,
  nextGenreHint?: Genre | null,
  tandaSize: TandaSize = 'standard'
): TandaStatus {
  const run = currentRun(recent);
  const { min } = TANDA_BOUNDS[tandaSize];
  const baseMin = tandaTarget > 0 ? Math.min(min, tandaTarget) : min;
  const target = Math.max(1, baseMin, tandaTarget);
  const playedInTanda = run.length === 0 ? 0 : Math.min(run.length, target);
  return {
    genre: run.genre,
    playedInTanda,
    targetInTanda: target,
    nextGenreHint:
      nextGenreHint !== undefined
        ? nextGenreHint
        : chooseNextGenreHint(run.genre, profile, hourOfDay, () => 0)
  };
}
