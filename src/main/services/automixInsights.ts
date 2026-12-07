import type { ExternalHistoryInsight } from '../../shared/externalHistory';
import { looseSongKey } from '../../shared/songIdentity';
import type { AutomixInsights } from '../../shared/types';
import type { DatabaseService } from './DatabaseService';
import type { TasteFeedbackService } from './TasteFeedbackService';

const EIGHT_WEEKS_MS = 56 * 24 * 60 * 60 * 1000;
const TRANSITION_GAP_MS = 12 * 60 * 1000;
const RECENT_WINDOW_MS = 2 * 60 * 60 * 1000;
const MAX_KNOWN = 5000;
const MAX_NEXT_PER_TRACK = 12;

export interface PlayRow extends Record<string, unknown> {
  video_id: string;
  title: string;
  channel: string;
  played_at: number;
}

/** True when `playedAt` fell on the same weekday as `now` and within ±1 h of its time of day. */
export function sameSlot(playedAt: number, now: number): boolean {
  const a = new Date(playedAt);
  const b = new Date(now);
  if (a.getDay() !== b.getDay()) return false;
  const diff = Math.abs(a.getHours() * 60 + a.getMinutes() - (b.getHours() * 60 + b.getMinutes()));
  return diff <= 60;
}

/** The songs played most in the weekday/hour slot of `now`, last 8 weeks. */
export function topSlotTracks(rows: PlayRow[], now: number, limit = 8): AutomixInsights['slotTracks'] {
  const byId = new Map<string, { videoId: string; title: string; channel: string; plays: number }>();
  for (const r of rows) {
    if (r.played_at > now || now - r.played_at > EIGHT_WEEKS_MS || !sameSlot(r.played_at, now)) continue;
    const e = byId.get(r.video_id);
    if (e) e.plays += 1;
    else byId.set(r.video_id, { videoId: r.video_id, title: r.title, channel: r.channel, plays: 1 });
  }
  return [...byId.values()].sort((a, b) => b.plays - a.plays).slice(0, limit);
}

/** Builds A -> B transition counts from local plays where B started <= 12 min after A. */
export function buildLocalTransitions(rows: PlayRow[]): Record<string, string[]> {
  if (rows.length < 2) return {};
  const sorted = [...rows].sort((a, b) => a.played_at - b.played_at);
  const counts = new Map<string, Map<string, number>>();

  for (let i = 0; i < sorted.length - 1; i += 1) {
    const prev = sorted[i];
    const next = sorted[i + 1];
    const gap = next.played_at - prev.played_at;
    if (gap <= 0 || gap > TRANSITION_GAP_MS) continue;
    const keyA = looseSongKey(prev.title) || prev.video_id;
    const keyB = looseSongKey(next.title) || next.video_id;
    if (!keyA || !keyB || keyA === keyB) continue;

    let mapB = counts.get(keyA);
    if (!mapB) {
      mapB = new Map<string, number>();
      counts.set(keyA, mapB);
    }
    mapB.set(keyB, (mapB.get(keyB) ?? 0) + 1);
  }

  const out: Record<string, string[]> = {};
  for (const [keyA, mapB] of counts) {
    out[keyA] = [...mapB.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_NEXT_PER_TRACK)
      .map(([k]) => k);
  }
  return out;
}

function mergeTransitions(
  local: Record<string, string[]>,
  external?: Record<string, string[]>
): Record<string, string[]> {
  if (!external) return local;
  const merged: Record<string, string[]> = {};
  for (const [k, list] of Object.entries(local)) {
    merged[k] = [...list];
  }
  for (const [k, extList] of Object.entries(external)) {
    const combined = [...(merged[k] ?? [])];
    for (const next of extList) {
      if (next && next !== k && !combined.includes(next)) {
        combined.push(next);
      }
    }
    merged[k] = combined.slice(0, MAX_NEXT_PER_TRACK);
  }
  return merged;
}

export function buildAutomixInsights(
  db: DatabaseService,
  taste: TasteFeedbackService | undefined,
  externalOrNow?: ExternalHistoryInsight | number,
  nowArg?: number
): AutomixInsights {
  const external = typeof externalOrNow === 'object' && externalOrNow !== null ? externalOrNow : undefined;
  const now = typeof externalOrNow === 'number' ? externalOrNow : (nowArg ?? Date.now());

  const rows = db.queryAll<PlayRow>(
    `SELECT video_id, title, channel, played_at FROM history_entries
     WHERE played_at >= ? ORDER BY played_at DESC LIMIT 20000`,
    [now - EIGHT_WEEKS_MS]
  );
  const normalizedRows: PlayRow[] = rows.map((r) => ({ ...r, played_at: Number(r.played_at) }));
  const known = db
    .queryAll<{ video_id: string }>(`SELECT DISTINCT video_id FROM history_entries LIMIT ?`, [MAX_KNOWN])
    .map((r) => String(r.video_id));
  const affinity: Record<string, number> = {};
  for (const [k, v] of taste?.getSnapshot(now).affinity ?? []) affinity[k] = Number(v.toFixed(2));

  const localTransitions = buildLocalTransitions(normalizedRows);
  const transitions = mergeTransitions(localTransitions, external?.nextTrackMap);

  const recentSet = new Set<string>();
  for (const r of normalizedRows) {
    if (r.played_at <= now && now - r.played_at <= RECENT_WINDOW_MS) {
      const k = looseSongKey(r.title) || r.video_id;
      if (k) recentSet.add(k);
    }
  }
  for (const k of external?.recentSongKeys ?? []) {
    if (k) recentSet.add(k);
  }

  return {
    slotTracks: topSlotTracks(normalizedRows, now),
    knownVideoIds: known,
    affinity,
    transitions,
    recentSongKeys: [...recentSet],
    slotTopKeys: external?.slotTopKeys ? [...external.slotTopKeys] : undefined,
    topArtists: external?.topArtists ? [...external.topArtists] : undefined,
    nextTrackMap: external?.nextTrackMap ? { ...external.nextTrackMap } : undefined
  };
}
