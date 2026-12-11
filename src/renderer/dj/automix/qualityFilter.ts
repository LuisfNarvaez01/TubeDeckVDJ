import { isCompilationChannel, isIndividualSong } from '../../../shared/songQuality';
import type { YouTubeTrack } from '../../../shared/types';
import { parseViews } from './parseViews';

export const MIN_VIEWS = 1_000_000;

const norm = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Official: Topic/VEVO channel, YouTube Music song, verified artist, or channel = artist in the title. */
export function isOfficial(track: YouTubeTrack): boolean {
  const channel = track.channel ?? '';
  if (isCompilationChannel(channel) || !isIndividualSong(track)) return false;
  if (track.official) return true;
  if (/-\s*topic$/i.test(channel) || /vevo/i.test(channel)) return true;
  const ch = norm(channel.replace(/\s*(official|oficial)$/i, ''));
  if (ch.length < 2) return false;
  const artist = norm(track.title.split(/\s[-–—]\s/)[0] ?? '');
  const artistHit = track.title.includes(' - ') || /\s[–—]\s/.test(track.title);
  if (artistHit && artist && (artist === ch || artist.includes(ch) || ch.includes(artist))) return true;
  return (track.artists ?? []).some((a) => norm(a) === ch);
}

/** Automix quality rule: standalone individual song (90–540 s, no mixes/compilations) that is official or 1M+ views. */
export function passesQuality(track: YouTubeTrack): boolean {
  if (track.source === 'local') return true;
  if (!isIndividualSong(track)) return false;
  if (isOfficial(track)) return true;
  return (parseViews(track.viewsText) ?? 0) >= MIN_VIEWS;
}
