import { describe, expect, it } from 'vitest';
import { KaraokeService, STARS_VOTE_MS, type KaraokeDeps } from '../../../src/main/services/karaoke/KaraokeService';
import { ReactionGate, REACTION_COOLDOWN_MS } from '../../../src/main/services/karaoke/reactions';
import { VoteSession } from '../../../src/main/services/karaoke/VoteSession';
import { MemorySettings } from './songRequestsTestKit';

function setup(extra: Partial<KaraokeDeps> = {}) {
  let t = 1_000_000;
  const timers: Array<{ fn: () => void; at: number; id: number }> = [];
  const reactions: string[] = [];
  const svc = new KaraokeService({
    settings: new MemorySettings(),
    now: () => t,
    setTimer: (fn, ms) => {
      timers.push({ fn, at: t + ms, id: timers.length });
      return timers.length - 1;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((x) => x.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    onReaction: (e) => reactions.push(e.id),
    ...extra
  });
  return {
    svc,
    reactions,
    advance(ms: number) {
      t += ms;
      for (const x of timers.filter((y) => y.at <= t)) {
        timers.splice(timers.indexOf(x), 1);
        x.fn();
      }
    }
  };
}

describe('reactions: whitelist and rate limit', () => {
  it('accepts only the eight ids, never text', () => {
    let t = 0;
    const g = new ReactionGate(() => t);
    for (const id of ['clap', 'fire', 'heart', 'mic', 'hands', 'star', 'party', 'love']) {
      t += REACTION_COOLDOWN_MS;
      expect(g.accept('a', id)).toBe('ok');
    }
    expect(g.accept('b', 'hola!')).toBe('invalid');
    expect(g.accept('b', '<script>')).toBe('invalid');
    expect(g.accept('b', 42)).toBe('invalid');
    expect(g.accept('b', 'FIRE')).toBe('invalid');
  });

  it('allows 1 per 2 s per device, independent between devices', () => {
    let t = 10_000;
    const g = new ReactionGate(() => t);
    expect(g.accept('a', 'fire')).toBe('ok');
    t += 1999;
    expect(g.accept('a', 'fire')).toBe('rate');
    expect(g.accept('b', 'fire')).toBe('ok');
    t += 1;
    expect(g.accept('a', 'clap')).toBe('ok');
  });

  it('service answers 400 / 409 / 429 like the cloud and forwards only valid ones', () => {
    const { svc, reactions, advance } = setup();
    expect(svc.react('a', 'fire').status).toBe(409); // switched off
    svc.setFlags({ reactions: true });
    expect(svc.react('a', 'nope').status).toBe(400);
    expect(svc.react('a', 'fire').status).toBe(200);
    expect(svc.react('a', 'fire').status).toBe(429);
    advance(2000);
    expect(svc.react('a', 'party').status).toBe(200);
    expect(reactions).toEqual(['fire', 'party']);
  });
});

describe('votes: one per device', () => {
  it('dedupes by device and rejects bad values', () => {
    const v = new VoteSession('stars', Date.now() + 10_000);
    expect(v.cast('a', 5)).toBe('ok');
    expect(v.cast('a', 1)).toBe('duplicate');
    expect(v.cast('b', 6)).toBe('invalid');
    expect(v.cast('b', '3')).toBe('invalid');
    expect(v.cast('b', 3)).toBe('ok');
    expect(v.average()).toBe(4);
    const d = new VoteSession('duel', Date.now() + 10_000);
    expect(d.cast('a', 'a')).toBe('ok');
    expect(d.cast('a', 'b')).toBe('duplicate');
    expect(d.cast('c', 'x')).toBe('invalid');
    expect(d.count('a')).toBe(1);
  });

  it('closed votes accept nothing', () => {
    let t = 0;
    const v = new VoteSession('duel', 1000, () => t);
    t = 1000;
    expect(v.cast('a', 'a')).toBe('closed');
  });
});

describe('singers, no-mic fallback and duel', () => {
  const sign = (svc: KaraokeService, name: string, id: string) =>
    svc.registerSinger({ origin: 'cloud', externalId: id, name, table: '4', query: 'Bichota' });

  it('refuses signups when the switch is off and insulting names when on', () => {
    const { svc } = setup();
    expect(sign(svc, 'Ana', 'r1')).toMatchObject({ ok: false });
    svc.setFlags({ singers: true });
    expect(sign(svc, 'Gonorrea', 'r1')).toMatchObject({ ok: false });
    expect(sign(svc, 'Ana', 'r1')).toMatchObject({ ok: true });
  });

  it('masks and cleans the table text', () => {
    const { svc } = setup();
    svc.setFlags({ singers: true });
    const r = svc.registerSinger({ origin: 'cloud', externalId: 'r9', name: 'Ana', table: 'Puta <b>7</b>', query: 'q' });
    expect(r).toMatchObject({ ok: true });
    const t = (r as { singer: { table: string } }).singer.table;
    expect(t).not.toMatch(/[<>]|puta/i);
  });

  it('shows the turn: position 1 = next, ahead counts singers before', () => {
    const { svc } = setup();
    svc.setFlags({ singers: true });
    sign(svc, 'Ana', 'r1');
    sign(svc, 'Beto', 'r2');
    expect(svc.singerView('cloud', 'r1')).toEqual({ position: 1, ahead: 0 });
    expect(svc.singerView('cloud', 'r2')).toEqual({ position: 2, ahead: 1 });
    expect(svc.info()).toMatchObject({ signup: true, singer: null, nextSinger: { name: 'Ana', table: '4' }, voting: null });
  });

  it('with the mic: the score is the mic score', () => {
    const { svc } = setup();
    svc.setFlags({ singers: true, scoring: true });
    sign(svc, 'Ana', 'r1');
    const id = svc.snapshot().singers[0].id;
    svc.act({ type: 'start', id });
    svc.act({ type: 'finish', id, score: 83 });
    expect(svc.snapshot().result).toMatchObject({ kind: 'score', score: 83, source: 'mic' });
    expect(svc.snapshot().voting).toBeNull();
  });

  it('NO mic (null score or noMic flag): the audience votes 1-5 for 20 s and gives the score', () => {
    const { svc, advance } = setup();
    svc.setFlags({ singers: true, scoring: true });
    svc.setNoMic(true);
    sign(svc, 'Ana', 'r1');
    const id = svc.snapshot().singers[0].id;
    svc.act({ type: 'start', id });
    svc.act({ type: 'finish', id, score: 90 }); // mic score ignored while there is no mic
    expect(svc.snapshot().voting).toMatchObject({ kind: 'stars' });
    expect(svc.info()?.voting?.kind).toBe('stars');
    expect(svc.castVote('p1', 'stars', 5).status).toBe(200);
    expect(svc.castVote('p1', 'stars', 5).status).toBe(409); // already voted
    expect(svc.castVote('p2', 'stars', 4).status).toBe(200);
    expect(svc.castVote('p3', 'stars', 9).status).toBe(400);
    expect(svc.castVote('p3', 'duel', 'a').status).toBe(409);
    advance(STARS_VOTE_MS);
    expect(svc.snapshot().voting).toBeNull();
    expect(svc.snapshot().result).toMatchObject({ kind: 'score', source: 'audience', score: 90 });
    expect(svc.castVote('p4', 'stars', 5).status).toBe(409); // closed
    expect(svc.snapshot().ranking[0]).toEqual({ name: 'Ana', score: 90 });
  });

  it('duel: both sing, then a 30 s vote with one vote per device decides the winner', () => {
    const { svc, advance } = setup();
    svc.setFlags({ singers: true, duel: true, scoring: true });
    sign(svc, 'Ana', 'r1');
    sign(svc, 'Beto', 'r2');
    const [a, b] = svc.snapshot().singers.map((s) => s.id);
    svc.act({ type: 'duel', aId: a, bId: b });
    svc.act({ type: 'start', id: a });
    svc.act({ type: 'finish', id: a, score: 50 });
    expect(svc.snapshot().voting).toBeNull();
    svc.act({ type: 'start', id: b });
    svc.act({ type: 'finish', id: b, score: 60 });
    expect(svc.snapshot().voting).toMatchObject({ kind: 'duel', a: 'Ana', b: 'Beto' });
    svc.castVote('p1', 'duel', 'b');
    svc.castVote('p2', 'duel', 'b');
    svc.castVote('p2', 'duel', 'a');
    svc.castVote('p3', 'duel', 'a');
    advance(30_000);
    expect(svc.snapshot().result).toMatchObject({ kind: 'duel', votesA: 1, votesB: 2, winner: 'b' });
  });

  it('turn order can change and a rejected singer rejects the request', () => {
    const rejected: string[] = [];
    const { svc } = setup({ rejectRequest: (_o, id) => rejected.push(id) });
    svc.setFlags({ singers: true });
    sign(svc, 'Ana', 'r1');
    sign(svc, 'Beto', 'r2');
    const [a, b] = svc.snapshot().singers.map((s) => s.id);
    svc.act({ type: 'move', id: b, dir: -1 });
    expect(svc.snapshot().singers.map((s) => s.name)).toEqual(['Beto', 'Ana']);
    svc.act({ type: 'reject', id: a });
    expect(rejected).toEqual(['r1']);
    expect(svc.singerView('cloud', 'r1')).toBeNull();
  });

  it('an accepted singer starts when their song goes on air', () => {
    const { svc } = setup({ resolveVideoId: (_o, id) => (id === 'r1' ? 'vid00000001' : null) });
    svc.setFlags({ singers: true });
    sign(svc, 'Ana', 'r1');
    const id = svc.snapshot().singers[0].id;
    svc.noteOnAir('vid00000001');
    expect(svc.snapshot().current).toBeNull(); // not accepted yet
    svc.act({ type: 'accept', id });
    svc.noteOnAir('vid00000001');
    expect(svc.snapshot().current?.singerId).toBe(id);
    expect(svc.info()?.singer).toEqual({ name: 'Ana', table: '4' });
  });

  it('close night builds the recap top 3', () => {
    const { svc } = setup();
    svc.setFlags({ singers: true, scoring: true });
    for (const [n, i, s] of [['Ana', 'r1', 70], ['Beto', 'r2', 90], ['Cami', 'r3', 80], ['Dani', 'r4', 10]] as const) {
      sign(svc, n, i);
      const id = svc.snapshot().singers.find((x) => x.name === n)!.id;
      svc.act({ type: 'start', id });
      svc.act({ type: 'finish', id, score: s });
    }
    svc.act({ type: 'close-night' });
    expect(svc.snapshot().recap?.top.map((x) => x.name)).toEqual(['Beto', 'Cami', 'Ana']);
  });
});
