import type { YouTubeTrack } from '../../../shared/types';
import { LEXICON_KEYS, lexiconGenre, type Genre } from './genreLexicon';

export type { Genre } from './genreLexicon';

const norm = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Title words that name a genre, most specific first. */
const TITLE_WORDS: Array<[RegExp, Genre]> = [
  [/\b(reggaeton|urbano|perreo|dembow|trap latino)\b/, 'reggaeton'],
  [/\b(champeta|afrobeat|afrobeats|afro house)\b/, 'champeta'],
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

/** Genre from the artist lexicon, then the title words, then the genre inherited from the seed. */
export function genreOf(
  track: Pick<YouTubeTrack, 'title' | 'channel' | 'artists'>,
  inherited: Genre = 'otros'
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
  for (const [re, g] of TITLE_WORDS) if (re.test(t)) return g;
  return inherited;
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
