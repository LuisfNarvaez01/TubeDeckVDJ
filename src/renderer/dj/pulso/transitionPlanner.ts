import { harmonicMatch } from '../../../shared/camelot';
import type { Genre } from '../automix/genreLexicon';
import { genreOf, isNeighbour } from '../automix/genreOf';
import { isKaraokeTrack } from './silenceTrim';

export type PulsoTransitionStrategy =
  | 'reg-bass-swap'
  | 'clean-outro'
  | 'eq-swap'
  | 'filter-sweep'
  | 'echo-cut'
  | 'smooth-fade';
export type PulsoTransitionPlanMode = 'smart' | 'smooth';

export interface PulsoDeckPlanInput {
  title?: string;
  channel?: string;
  artists?: string[];
  bpm: number | null;
  bpmConfidence?: number | null;
  beatAnchorSec?: number | null;
  hasReliableAnchor?: boolean;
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
const MIN_ANCHOR_BPM_CONFIDENCE = 0.55;

const CLEAN_OUTRO_GENRES: ReadonlySet<Genre> = new Set([
  'salsa',
  'merengue',
  'vallenato',
  'popular',
  'regional-mx',
  'cumbia',
  'rap-hiphop',
  'bachata'
]);

const BASS_SWAP_GENRES: ReadonlySet<Genre> = new Set(['reggaeton', 'champeta']);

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

function hasSufficientBeatAnchor(input: PulsoDeckPlanInput): boolean {
  if (!hasReliableBpm(input)) return false;
  if ((input.bpmConfidence ?? 0) < MIN_ANCHOR_BPM_CONFIDENCE) return false;
  if (input.hasReliableAnchor === false || input.beatAnchorSec === null) return false;
  if (input.beatAnchorSec !== undefined) {
    return Number.isFinite(input.beatAnchorSec) && input.beatAnchorSec >= 0;
  }
  return true;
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

  const outGenre = genreOf(
    {
      title: outgoing.title ?? '',
      channel: outgoing.channel ?? '',
      artists: outgoing.artists
    },
    'otros',
    outgoing.bpm
  );
  const inGenre = genreOf(
    {
      title: incoming.title ?? '',
      channel: incoming.channel ?? '',
      artists: incoming.artists
    },
    'otros',
    incoming.bpm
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

  const sameOrNeighbour = outGenre === inGenre || isNeighbour(outGenre, inGenre);
  if (!sameOrNeighbour) {
    return {
      strategy: 'echo-cut',
      durationSec: 2.2,
      label: 'Eco y Corte',
      reason: 'genero-lejano',
      operatorNote: null
    };
  }

  if (CLEAN_OUTRO_GENRES.has(outGenre) || CLEAN_OUTRO_GENRES.has(inGenre)) {
    return {
      strategy: 'clean-outro',
      durationSec: outGenre === inGenre ? 3.2 : 3.6,
      label: 'Mezcla Limpia',
      reason: 'clean-outro',
      operatorNote: null
    };
  }

  const isBassSwapPair = BASS_SWAP_GENRES.has(outGenre) && BASS_SWAP_GENRES.has(inGenre);
  const hasRawBpm =
    typeof outgoing.bpm === 'number' &&
    Number.isFinite(outgoing.bpm) &&
    outgoing.bpm > 0 &&
    typeof incoming.bpm === 'number' &&
    Number.isFinite(incoming.bpm) &&
    incoming.bpm > 0;

  if (!hasRawBpm) {
    return {
      strategy: 'smooth-fade',
      durationSec: 5,
      label: 'Fundido Suave',
      reason: 'sin-bpm',
      operatorNote: 'Fundido sin BPM'
    };
  }

  const bpmDiffRatio = normalizedBpmDiffRatio(outgoing.bpm!, incoming.bpm!);

  if (isBassSwapPair) {
    if (!hasReliableBpm(outgoing) || !hasReliableBpm(incoming)) {
      return {
        strategy: 'clean-outro',
        durationSec: 3.2,
        label: 'Mezcla Limpia',
        reason: 'sin-ancla',
        operatorNote: 'Mezcla sin ancla'
      };
    }
    if (bpmDiffRatio > 0.08) {
      return {
        strategy: 'echo-cut',
        durationSec: 2.2,
        label: 'Eco y Corte',
        reason: 'bpm-lejano',
        operatorNote: null
      };
    }
    if (bpmDiffRatio <= 0.06 && hasSufficientBeatAnchor(outgoing) && hasSufficientBeatAnchor(incoming)) {
      return {
        strategy: 'reg-bass-swap',
        durationSec: 6,
        label: 'Swap Bajos',
        reason: 'reg-bass-swap',
        operatorNote: null
      };
    }
    return {
      strategy: 'clean-outro',
      durationSec: 3.4,
      label: 'Mezcla Limpia',
      reason: bpmDiffRatio <= 0.06 ? 'sin-ancla' : 'bpm-medio',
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

  if (bpmDiffRatio > 0.08) {
    return {
      strategy: 'echo-cut',
      durationSec: 2.2,
      label: 'Eco y Corte',
      reason: 'bpm-lejano',
      operatorNote: null
    };
  }

  const harmonic =
    outgoing.musicalKey && incoming.musicalKey
      ? harmonicMatch(outgoing.musicalKey, incoming.musicalKey)
      : null;
  const isElectronica = outGenre === 'electronica' || inGenre === 'electronica';
  const durationSec = isElectronica
    ? harmonic === 'same' || harmonic === 'compatible'
      ? 10.5
      : outGenre === inGenre
        ? 9.5
        : 8.5
    : harmonic === 'same' || harmonic === 'compatible'
      ? 8
      : 6.5;

  return {
    strategy: 'eq-swap',
    durationSec,
    label: 'EQ Swap',
    reason: harmonic ?? 'bpm-cercano',
    operatorNote: null
  };
}
