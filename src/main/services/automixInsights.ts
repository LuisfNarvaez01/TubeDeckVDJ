import type { AutomixInsights } from '../../shared/types';
import type { DatabaseService } from './DatabaseService';
import type { TasteFeedbackService } from './TasteFeedbackService';

const EIGHT_WEEKS_MS = 56 * 24 * 60 * 60 * 1000;
const MAX_KNOWN = 5000;

interface PlayRow extends Record<string, unknown> {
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

export function buildAutomixInsights(
  db: DatabaseService,
  taste: TasteFeedbackService | undefined,
  now = Date.now()
): AutomixInsights {
  const rows = db.queryAll<PlayRow>(
    `SELECT video_id, title, channel, played_at FROM history_entries
     WHERE played_at >= ? ORDER BY played_at DESC LIMIT 20000`,
    [now - EIGHT_WEEKS_MS]
  );
  const known = db
    .queryAll<{ video_id: string }>(`SELECT DISTINCT video_id FROM history_entries LIMIT ?`, [MAX_KNOWN])
    .map((r) => String(r.video_id));
  const affinity: Record<string, number> = {};
  for (const [k, v] of taste?.getSnapshot(now).affinity ?? []) affinity[k] = Number(v.toFixed(2));
  return {
    slotTracks: topSlotTracks(
      rows.map((r) => ({ ...r, played_at: Number(r.played_at) })),
      now
    ),
    knownVideoIds: known,
    affinity
  };
}
