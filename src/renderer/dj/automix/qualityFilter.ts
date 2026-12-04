import type { YouTubeTrack } from '../../../shared/types';
import { parseViews } from './parseViews';

export const MIN_VIEWS = 1_000_000;

const norm = (s: string): string =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Official: Topic/VEVO channel, YouTube Music song, verified artist, or channel = artist in the title. */
export function isOfficial(track: YouTubeTrack): boolean {
  if (track.official) return true;
  const channel = track.channel ?? '';
  if (/-\s*topic$/i.test(channel) || /vevo/i.test(channel)) return true;
  const ch = norm(channel.replace(/\s*(official|oficial)$/i, ''));
  if (ch.length < 2) return false;
  const artist = norm(track.title.split(/\s[-–—]\s/)[0] ?? '');
  const artistHit = track.title.includes(' - ') || /\s[–—]\s/.test(track.title);
  if (artistHit && artist && (artist === ch || artist.includes(ch) || ch.includes(artist))) return true;
  return (track.artists ?? []).some((a) => norm(a) === ch);
}

/** Automix quality rule: official, or at least 1M views. No views and not official: rejected. */
export function passesQuality(track: YouTubeTrack): boolean {
  if (track.source === 'local') return true;
  if (isOfficial(track)) return true;
  return (parseViews(track.viewsText) ?? 0) >= MIN_VIEWS;
}
