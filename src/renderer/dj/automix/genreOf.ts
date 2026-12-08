import type { YouTubeTrack } from '../../../shared/types';
import { LEXICON_KEYS, lexiconGenre, type Genre } from './genreLexicon';

export type { Genre } from './genreLexicon';

const norm = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Title words that name a genre, most specific first. */
const TITLE_WORDS: Array<[RegExp, Genre]> = [
  [/\b(reggaeton|urbano|perreo|dembow|trap latino)\b/, 'reggaeton'],
  [/\b(champeta|afrobeat|afrobeats|afro house)\b/, 'champeta'],
  [/\b(rap|hip hop|freestyle|cypher)\b/, 'rap-hiphop'],
  [/\b(cumbia|cumbion)\b/, 'cumbia'],
  [/\b(salsa|salsa brava|timba)\b/, 'salsa'],
  [/\b(merengue|merengue tipico)\b/, 'merengue'],
  [/\b(bachata)\b/, 'bachata'],
  [/\b(vallenato|vallenata|acordeon)\b/, 'vallenato'],
  [/\b(despecho|popular|guasca|carrilera|ranchera colombiana)\b/, 'popular'],
  [/\b(corrido|corridos|norteno|banda|mariachi|ranchera|regional mexicano|tumbado)\b/, 'regional-mx'],
  [/\b(balada|romantica|romantico|bolero)\b/, 'balada'],
  [/\b(rock en espanol|rock)\b/, 'rock-es'],
  [/\b(edm|house|techno|club mix|dj set|electronic|electronica|trance|dubstep)\b/, 'electronica'],
  [/\b(pop latino|latin pop)\b/, 'pop-latino']
];

const GENRE_BPM_RANGE: Partial<Record<Genre, [number, number]>> = {
  reggaeton: [80, 112],
  champeta: [88, 122],
  'rap-hiphop': [66, 112],
  salsa: [78, 118],
  merengue: [112, 165],
  bachata: [110, 148],
  cumbia: [78, 114],
  vallenato: [70, 124],
  popular: [68, 132],
  'regional-mx': [68, 145],
  balada: [56, 88],
  'rock-es': [75, 145],
  'pop-latino': [78, 132],
  'pop-anglo': [78, 138],
  electronica: [114, 155]
};

/**
 * Checks if a BPM (normalized across 1x, 2x, 0.5x) is plausible for the genre.
 * Used only as a tiebreaker/filter when an artist is not in the lexicon.
 */
export function isGenrePlausibleForBpm(genre: Genre, bpm: number | null | undefined): boolean {
  if (genre === 'otros' || typeof bpm !== 'number' || !Number.isFinite(bpm) || bpm <= 0) {
    return true;
  }
  const range = GENRE_BPM_RANGE[genre];
  if (!range) return true;
  const [min, max] = range;
  return [bpm, bpm * 2, bpm / 2].some((candidate) => candidate >= min && candidate <= max);
}

/** Genre from the artist lexicon (never contradicted by BPM), then title words, then default/inherited. */
export function genreOf(
  track: Pick<YouTubeTrack, 'title' | 'channel' | 'artists'>,
  inherited: Genre = 'otros',
  bpm?: number | null
): Genre {
  for (const a of [...(track.artists ?? []), track.channel ?? '']) {
    const g = lexiconGenre(a.replace(/\s*-\s*topic$/i, '').replace(/vevo$/i, ''));
    if (g) return g;
  }
  const hay = ` ${norm(`${track.title} ${track.channel ?? ''} ${(track.artists ?? []).join(' ')}`)} `;
  for (const [name, g] of LEXICON_KEYS) {
    if (hay.includes(` ${name} `)) return g;
  }
  const t = norm(track.title);
  for (const [re, g] of TITLE_WORDS) {
    if (re.test(t)) return isGenrePlausibleForBpm(g, bpm) ? g : 'otros';
  }
  return isGenrePlausibleForBpm(inherited, bpm) ? inherited : 'otros';
}

const LINKS: Array<[Genre, Genre]> = [
  ['reggaeton', 'pop-latino'],
  ['pop-latino', 'electronica'],
  ['reggaeton', 'electronica'],
  ['reggaeton', 'champeta'],
  ['pop-latino', 'champeta'],
  ['salsa', 'merengue'],
  ['merengue', 'bachata'],
  ['salsa', 'bachata'],
  ['pop-latino', 'bachata'],
  ['balada', 'pop-latino'],
  ['balada', 'rock-es'],
  ['pop-latino', 'rock-es'],
  ['vallenato', 'popular'],
  ['vallenato', 'pop-latino'],
  ['popular', 'balada'],
  ['popular', 'regional-mx'],
  ['pop-latino', 'pop-anglo'],
  ['pop-anglo', 'electronica'],
  ['rock-es', 'pop-anglo'],
  ['cumbia', 'salsa'],
  ['cumbia', 'vallenato'],
  ['cumbia', 'merengue'],
  ['cumbia', 'popular'],
  ['cumbia', 'regional-mx'],
  ['rap-hiphop', 'reggaeton'],
  ['rap-hiphop', 'pop-anglo'],
  ['rap-hiphop', 'rock-es'],
  ['rap-hiphop', 'pop-latino'],
];

const NEIGHBOURS = new Map<Genre, Set<Genre>>();
for (const [a, b] of LINKS) {
  (NEIGHBOURS.get(a) ?? NEIGHBOURS.set(a, new Set()).get(a)!).add(b);
  (NEIGHBOURS.get(b) ?? NEIGHBOURS.set(b, new Set()).get(b)!).add(a);
}

/** Same genre, a neighbour, or an unknown genre (`otros` fits anywhere). Reggaeton to balada is false. */
export function isNeighbour(from: Genre, to: Genre): boolean {
  if (from === to || from === 'otros' || to === 'otros') return true;
  return NEIGHBOURS.get(from)?.has(to) ?? false;
}
