import { harmonicMatch } from '../../../shared/camelot';
import { genreOf, isNeighbour } from '../automix/genreOf';
import { isKaraokeTrack } from './silenceTrim';

export type PulsoTransitionStrategy = 'eq-swap' | 'filter-sweep' | 'echo-cut' | 'smooth-fade';
export type PulsoTransitionPlanMode = 'smart' | 'smooth';

export interface PulsoDeckPlanInput {
  title?: string;
  channel?: string;
  artists?: string[];
  bpm: number | null;
  bpmConfidence?: number | null;
  musicalKey?: string | null;
}

export interface PulsoTransitionPlanOptions {
  isKaraoke?: boolean;
  transitionMode?: PulsoTransitionPlanMode;
}

export interface PulsoTransitionPlan {
  strategy: PulsoTransitionStrategy;
  durationSec: number;
  label: string;
  reason: string;
  operatorNote?: string | null;
}

const MIN_BPM_CONFIDENCE = 0.3;

/** Compares incoming BPM across 1x, 2x, and 0.5x so half/double-time tracks match cleanly (e.g. 70 vs 140). */
export function normalizedBpmDiffRatio(outgoingBpm: number, incomingBpm: number): number {
  if (!Number.isFinite(outgoingBpm) || !Number.isFinite(incomingBpm) || outgoingBpm <= 0 || incomingBpm <= 0) {
    return Infinity;
  }
  const candidates = [incomingBpm, incomingBpm * 2, incomingBpm / 2];
  let best = Infinity;
  for (const candidate of candidates) {
    const ratio = Math.abs(candidate - outgoingBpm) / outgoingBpm;
    if (ratio < best) best = ratio;
  }
  return best;
}

function hasReliableBpm(input: PulsoDeckPlanInput): boolean {
  if (typeof input.bpm !== 'number' || !Number.isFinite(input.bpm) || input.bpm <= 0) {
    return false;
  }
  return typeof input.bpmConfidence === 'number' && Number.isFinite(input.bpmConfidence) && input.bpmConfidence >= MIN_BPM_CONFIDENCE;
}

/** Cached tempo needs fresh evidence for the same beat or its half/double interpretation. */
export function bpmConfidenceForEstimate(bpm: number, estimate: { bpm: number; confidence: number }): number {
  return normalizedBpmDiffRatio(bpm, estimate.bpm) <= 0.08 && Number.isFinite(estimate.confidence)
    ? Math.max(0, Math.min(1, estimate.confidence))
    : 0;
}

export function planPulsoTransition(
  outgoing: PulsoDeckPlanInput,
  incoming: PulsoDeckPlanInput,
  isKaraokeOrOptions: boolean | PulsoTransitionPlanOptions = false
): PulsoTransitionPlan {
  const opts: PulsoTransitionPlanOptions =
    typeof isKaraokeOrOptions === 'boolean' ? { isKaraoke: isKaraokeOrOptions } : isKaraokeOrOptions;
  const isKaraoke = Boolean(opts.isKaraoke);
  const transitionMode: PulsoTransitionPlanMode = opts.transitionMode ?? 'smart';

  const karaoke =
    isKaraoke ||
    isKaraokeTrack(outgoing.title, outgoing.channel) ||
    isKaraokeTrack(incoming.title, incoming.channel);

  const outGenre = genreOf({
    title: outgoing.title ?? '',
    channel: outgoing.channel ?? '',
    artists: outgoing.artists
  });
  const inGenre = genreOf(
    {
      title: incoming.title ?? '',
      channel: incoming.channel ?? '',
      artists: incoming.artists
    },
    outGenre
  );

  if (karaoke) {
    return {
      strategy: 'smooth-fade',
      durationSec: 5,
      label: 'Fundido Suave',
      reason: 'karaoke',
      operatorNote: null
    };
  }

  if (outGenre === 'balada' || inGenre === 'balada') {
    return {
      strategy: 'smooth-fade',
      durationSec: 5,
      label: 'Fundido Suave',
      reason: 'balada',
      operatorNote: null
    };
  }

  if (transitionMode === 'smooth') {
    return {
      strategy: 'smooth-fade',
      durationSec: 5,
      label: 'Fundido Suave',
      reason: 'modo-suave',
      operatorNote: null
    };
  }

  if (!hasReliableBpm(outgoing) || !hasReliableBpm(incoming)) {
    return {
      strategy: 'smooth-fade',
      durationSec: 5,
      label: 'Fundido Suave',
      reason: 'sin-bpm',
      operatorNote: 'Fundido sin BPM'
    };
  }

  const bpmDiffRatio = normalizedBpmDiffRatio(outgoing.bpm!, incoming.bpm!);
  const sameOrNeighbour = outGenre === inGenre || isNeighbour(outGenre, inGenre);

  if (!sameOrNeighbour || bpmDiffRatio > 0.12) {
    return {
      strategy: 'echo-cut',
      durationSec: 3.5,
      label: 'Eco y Corte',
      reason: !sameOrNeighbour ? 'genero-lejano' : 'bpm-lejano',
      operatorNote: null
    };
  }

  if (bpmDiffRatio > 0.08) {
    return {
      strategy: 'filter-sweep',
      durationSec: 6,
      label: 'Barrido Filtro',
      reason: 'bpm-medio',
      operatorNote: null
    };
  }

  const harmonic =
    outgoing.musicalKey && incoming.musicalKey
      ? harmonicMatch(outgoing.musicalKey, incoming.musicalKey)
      : null;
  const durationSec =
    harmonic === 'same' || harmonic === 'compatible' ? 10 : outGenre === inGenre ? 9 : 8;

  return {
    strategy: 'eq-swap',
    durationSec,
    label: 'EQ Swap',
    reason: harmonic ?? 'bpm-cercano',
    operatorNote: null
  };
}
