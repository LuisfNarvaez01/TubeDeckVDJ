import type { YouTubeTrack } from './types';

export const MIN_SINGLE_SONG_SEC = 90;
export const MAX_SINGLE_SONG_SEC = 540;

const stripAccents = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export const NON_INDIVIDUAL_TITLE_RE =
  /\b(mix|megamix|minimix|dj\s*set|live\s*set|set\s+en\s+vivo|session\s+mix|non\s*-?\s*stop|enganchados?|popurri|medley|mashup|continuo|sin\s+parar|solo\s+exitos|24\s*\/\s*7|lofi|lo\s*-?\s*fi|playlist|compilation|compilacion|recopilacion|collection|coleccion|top\s+\d+|top\s+hits|best\s+of|best\s+[a-z0-9\s]{0,18}songs?|greatest\s+hits|most\s+listened|trending\s+best|viral\s+pop|pop\s+vibes|chill\s+vibes|music\s+collection|songs?\s+of\s+20\d\d|hits?\s+(?:cover|20\d\d|in\s+english)|cover\s+20\d\d|lo\s+mejor\s+de|los\s+mejores|grandes\s+exitos|exitos\s+(?:de|del|20\d\d)|las\s+mejores|musica\s+para|para\s+(?:bailar|tomar|beber|fiesta|dormir|estudiar|entrenar|trabajar)|full\s+album|album\s+completo|disco\s+completo|(?:1|2|3|4|5|6|8|10|12)\s*(?:horas?|hours?|hrs?)|30\s*min(?:utos?|utes?)?|45\s*min(?:utos?|utes?)?|60\s*min(?:utos?|utes?)?|reaccion|reaccionando|reaction|reacting|tutorial|como\s+(?:tocar|bailar|hacer|cantar)|how\s+to|vlog|unboxing|review|resena|#?shorts|trailer|podcast|entrevista|interview|gameplay|parodia|parody|8d\s+audio|sped\s*up|slowed|nightcore|karaoke\s+version\s+cover|lesson|clase\s+de)\b/i;

export const COMPILATION_CHANNEL_RE =
  /\b(playlist|top\s*hits|best\s*songs?|pop\s*mood|music\s+collection|non\s*-?\s*stop|megamix|24\s*\/\s*7|lo\s*-?\s*fi|chill\s+vibes|study\s+music|relaxing\s+music|viral\s+hits)\b/i;

export function isCompilationChannel(channel: string): boolean {
  const clean = stripAccents(channel);
  return clean.length > 0 && COMPILATION_CHANNEL_RE.test(clean);
}

/**
 * Hard guard shared between Radio, Pulso genre search, and guest requests:
 * accepts only standalone individual songs (1.5–9 min, non-live, no mixes/playlists/compilations).
 */
export function isIndividualSong(
  track: Pick<YouTubeTrack, 'title' | 'channel' | 'durationSec' | 'isLive' | 'source'>
): boolean {
  if (track.source === 'local') return true;
  if (track.isLive) return false;
  if (
    !Number.isFinite(track.durationSec) ||
    track.durationSec < MIN_SINGLE_SONG_SEC ||
    track.durationSec > MAX_SINGLE_SONG_SEC
  ) {
    return false;
  }
  const title = track.title ?? '';
  if (title.includes('||') || title.split('|').length >= 3) {
    return false;
  }
  if (NON_INDIVIDUAL_TITLE_RE.test(stripAccents(title))) {
    return false;
  }
  if (isCompilationChannel(track.channel ?? '')) {
    return false;
  }
  return true;
}
