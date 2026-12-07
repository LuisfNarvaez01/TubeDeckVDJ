import { harmonicMatch } from '../../../shared/camelot';
import { genreOf, isNeighbour } from '../automix/genreOf';
import { isKaraokeTrack } from './silenceTrim';

export type PulsoTransitionStrategy = 'eq-swap' | 'filter-sweep' | 'echo-cut' | 'smooth-fade';

export interface PulsoDeckPlanInput {
  title?: string;
  channel?: string;
  artists?: string[];
  bpm: number | null;
  musicalKey?: string | null;
}

export interface PulsoTransitionPlan {
  strategy: PulsoTransitionStrategy;
  durationSec: number;
  label: string;
  reason: string;
}

export function planPulsoTransition(
  outgoing: PulsoDeckPlanInput,
  incoming: PulsoDeckPlanInput,
  isKaraoke = false
): PulsoTransitionPlan {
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

  if (
    karaoke ||
    outGenre === 'balada' ||
    inGenre === 'balada' ||
    !outgoing.bpm ||
    !incoming.bpm ||
    outgoing.bpm <= 0 ||
    incoming.bpm <= 0
  ) {
    return {
      strategy: 'smooth-fade',
      durationSec: 5,
      label: 'Fundido Suave',
      reason: karaoke ? 'karaoke' : outGenre === 'balada' || inGenre === 'balada' ? 'balada' : 'sin-bpm'
    };
  }

  const bpmDiffRatio = Math.abs(incoming.bpm - outgoing.bpm) / outgoing.bpm;
  const sameOrNeighbour = outGenre === inGenre || isNeighbour(outGenre, inGenre);

  if (!sameOrNeighbour || bpmDiffRatio > 0.12) {
    return {
      strategy: 'echo-cut',
      durationSec: 3.5,
      label: 'Eco y Corte',
      reason: !sameOrNeighbour ? 'genero-lejano' : 'bpm-lejano'
    };
  }

  if (bpmDiffRatio > 0.08) {
    return {
      strategy: 'filter-sweep',
      durationSec: 6,
      label: 'Barrido Filtro',
      reason: 'bpm-medio'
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
    reason: harmonic ?? 'bpm-cercano'
  };
}
