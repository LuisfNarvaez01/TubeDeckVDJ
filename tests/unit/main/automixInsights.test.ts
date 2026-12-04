import { describe, it, expect } from 'vitest';
import { sameSlot, topSlotTracks } from '../../../src/main/services/automixInsights';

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
});
