import { describe, it, expect } from 'vitest';
import { DatabaseService } from '../../../src/main/services/DatabaseService';
import {
  buildAutomixInsights,
  buildLocalTransitions,
  sameSlot,
  topSlotTracks
} from '../../../src/main/services/automixInsights';

const at = (daysAgo: number, h: number, m = 0): number => {
  const d = new Date(2026, 11, 4, h, m); // a Friday
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
};
const NOW = at(0, 22, 0);

describe('same weekday and hour seeds', () => {
  it('matches the same weekday within one hour', () => {
    expect(sameSlot(at(7, 21, 15), NOW)).toBe(true);
    expect(sameSlot(at(7, 23, 0), NOW)).toBe(true);
    expect(sameSlot(at(7, 23, 30), NOW)).toBe(false);
    expect(sameSlot(at(6, 22, 0), NOW)).toBe(false);
  });
  it('ranks by plays and ignores older than 8 weeks', () => {
    const row = (video_id: string, played_at: number) => ({ video_id, title: video_id, channel: 'c', played_at });
    const rows = [
      row('aaaaaaaaaaa', at(7, 22)), row('aaaaaaaaaaa', at(14, 22)), row('bbbbbbbbbbb', at(21, 21)),
      row('ccccccccccc', at(63, 22)), row('ddddddddddd', at(1, 22))
    ];
    const top = topSlotTracks(rows, NOW);
    expect(top.map((t) => t.videoId)).toEqual(['aaaaaaaaaaa', 'bbbbbbbbbbb']);
    expect(top[0].plays).toBe(2);
  });

  it('learns A -> B transitions within 12 min and merges ExternalHistoryInsight', async () => {
    const t0 = at(0, 21, 0);
    const local = buildLocalTransitions([
      { video_id: 'a1', title: 'Marc Anthony - Vivir Mi Vida', channel: 'c', played_at: t0 },
      { video_id: 'b1', title: 'Elvis Crespo - Suavemente', channel: 'c', played_at: t0 + 4 * 60_000 },
      { video_id: 'c1', title: 'Romeo Santos - Propuesta Indecente', channel: 'c', played_at: t0 + 30 * 60_000 }
    ]);
    expect(local.vivirmivida).toEqual(['suavemente']);
    expect(local.suavemente).toBeUndefined();

    const db = new DatabaseService(':memory:');
    await db.init();
    db.run(`INSERT INTO sessions (id, title, started_at) VALUES (?, ?, ?)`, ['s1', 'Noche', t0]);
    db.run(
      `INSERT INTO history_entries (id, session_id, deck, video_id, title, channel, duration_sec, played_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['h1', 's1', 'A', 'aaaaaaaaaaa', 'Marc Anthony - Vivir Mi Vida', 'MA', 200, NOW - 30 * 60_000]
    );

    const insights = buildAutomixInsights(
      db,
      undefined,
      {
        recentSongKeys: ['otratema'],
        slotTopKeys: ['suavemente'],
        topArtists: [{ artist: 'Grupo Niche', count: 4 }],
        nextTrackMap: { vivirmivida: ['calipachanguero'] }
      },
      NOW
    );
    expect(insights.transitions?.vivirmivida).toEqual(['calipachanguero']);
    expect(insights.recentSongKeys).toEqual(expect.arrayContaining(['vivirmivida', 'otratema']));
    expect(insights.slotTopKeys).toEqual(['suavemente']);
    expect(insights.topArtists).toEqual([{ artist: 'Grupo Niche', count: 4 }]);
    db.close();
  });
});
