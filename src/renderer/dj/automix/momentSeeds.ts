import type { AutomixInsights } from '../../../shared/types';
import { artistKey, type PlayedRef } from './scoreCandidate';

export const SEED_WEIGHTS = { current: 0.45, topArtists: 0.3, sameSlot: 0.25 } as const;

export interface WeightedSeed {
  videoId: string;
  weight: number;
  source: 'current' | 'artist' | 'slot';
}

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * Seeds for the next radio call: the song on air (0.45), the artists played most this shift
 * (0.30, one of their songs each) and what sounded most here the same weekday and hour (0.25).
 * Weights inside each group are shared by play count. Best seed first.
 */
export function buildMomentSeeds(args: {
  current: string | null;
  recent: PlayedRef[];
  slot: AutomixInsights['slotTracks'];
}): WeightedSeed[] {
  const out = new Map<string, WeightedSeed>();
  const add = (videoId: string, weight: number, source: WeightedSeed['source']): void => {
    if (!YT_ID.test(videoId) || weight <= 0) return;
    const prev = out.get(videoId);
    if (prev) prev.weight += weight;
    else out.set(videoId, { videoId, weight, source });
  };
  if (args.current) add(args.current, SEED_WEIGHTS.current, 'current');

  const byArtist = new Map<string, { count: number; videoId: string }>();
  for (const r of args.recent) {
    const k = artistKey((r.artists?.[0] ?? r.channel) || '');
    if (!k) continue;
    const e = byArtist.get(k);
    byArtist.set(k, { count: (e?.count ?? 0) + 1, videoId: r.videoId });
  }
  const top = [...byArtist.values()].sort((a, b) => b.count - a.count).slice(0, 3);
  const topTotal = top.reduce((s, e) => s + e.count, 0);
  for (const e of top) add(e.videoId, (SEED_WEIGHTS.topArtists * e.count) / topTotal, 'artist');

  const slot = args.slot.slice(0, 5);
  const slotTotal = slot.reduce((s, e) => s + e.plays, 0);
  for (const e of slot) add(e.videoId, (SEED_WEIGHTS.sameSlot * e.plays) / slotTotal, 'slot');

  return [...out.values()].sort((a, b) => b.weight - a.weight);
}

/** Weighted random choice among seeds (weights need not sum to 1). */
export function pickSeed(seeds: WeightedSeed[], random: () => number): WeightedSeed | null {
  const total = seeds.reduce((s, e) => s + e.weight, 0);
  if (seeds.length === 0 || total <= 0) return null;
  let r = random() * total;
  for (const s of seeds) {
    r -= s.weight;
    if (r <= 0) return s;
  }
  return seeds[seeds.length - 1];
}
