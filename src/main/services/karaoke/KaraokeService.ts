/**
 * Karaoke state of the night (main process): feature switches, singers' turns, the vote
 * that closes a turn or a duel, and the reactions coming from the phones. The renderer
 * draws it on Screen 2 and scores with the mic; this class never touches audio.
 */
import crypto from 'crypto';
import type {
  KaraokeFlags,
  KaraokeReactionEvent,
  KaraokeRecap,
  KaraokeResult,
  KaraokeSinger,
  KaraokeSnapshot,
  KaraokeVoting,
  SongRequestOrigin
} from '../../../shared/types';
import type { SettingsStore } from '../SongRequestsService';
import { cleanSingerName, maskProfanity } from './profanityFilter';
import { ReactionGate, isReactionId } from './reactions';
import { VoteSession } from './VoteSession';

export const DEFAULT_KARAOKE_FLAGS: KaraokeFlags = {
  lyrics: false,
  singers: false,
  scoring: false,
  duel: false,
  reactions: false,
  pitch: false,
  vocalRemove: false,
  preferKaraoke: true,
  recap: true
};
const SETTING_FLAGS = 'karaoke.flags';
const SETTING_MIC = 'karaoke.mic';
export const COUNTDOWN_MS = 5000;
export const STARS_VOTE_MS = 20_000;
export const DUEL_VOTE_MS = 30_000;
const MAX_SINGERS = 60;

export interface GuestReplyLike {
  status: number;
  body: Record<string, unknown>;
}

export interface KaraokeInfo {
  signup: boolean;
  reactions: boolean;
  singer: { name: string; table?: string } | null;
  nextSinger: { name: string; table?: string } | null;
  voting: { kind: 'stars' | 'duel'; endsAt: number; a?: string; b?: string } | null;
}

export interface KaraokeDeps {
  settings: SettingsStore;
  /** Video the DJ chose for a request (null while undecided). */
  resolveVideoId?: (origin: SongRequestOrigin, externalId: string) => string | null | undefined;
  /** Rejects the song request behind a singer the DJ turned down. */
  rejectRequest?: (origin: SongRequestOrigin, externalId: string, reason: string) => void;
  onChange?: () => void;
  onReaction?: (ev: KaraokeReactionEvent) => void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (h: unknown) => void;
}

export type KaraokeAction =
  | { type: 'accept'; id: string }
  | { type: 'reject'; id: string }
  | { type: 'move'; id: string; dir: -1 | 1 }
  | { type: 'start'; id: string }
  | { type: 'finish'; id: string; score: number | null }
  | { type: 'duel'; aId: string; bId: string }
  | { type: 'close-night' }
  | { type: 'clear-result' };

export class KaraokeService {
  private flags: KaraokeFlags;
  private micDeviceId: string;
  private noMic = false;
  private singers: KaraokeSinger[] = [];
  private current: { singerId: string; countdownEndsAt: number } | null = null;
  private duel: { aId: string; bId: string } | null = null;
  private vote: { session: VoteSession; singerId: string | null; a?: string; b?: string; timer: unknown } | null = null;
  private result: KaraokeResult | null = null;
  private recap: KaraokeRecap | null = null;
  private readonly gate: ReactionGate;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (h: unknown) => void;
  private readonly listeners: Array<() => void> = [];

  constructor(private readonly deps: KaraokeDeps) {
    this.now = deps.now ?? Date.now;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    this.gate = new ReactionGate(this.now);
    const stored = deps.settings.getSetting<Partial<KaraokeFlags>>(SETTING_FLAGS, {});
    this.flags = { ...DEFAULT_KARAOKE_FLAGS };
    for (const k of Object.keys(DEFAULT_KARAOKE_FLAGS) as Array<keyof KaraokeFlags>) {
      if (typeof stored[k] === 'boolean') this.flags[k] = stored[k] as boolean;
    }
    this.micDeviceId = deps.settings.getSetting<string>(SETTING_MIC, '');
  }

  /** The cloud connector re-sends `info` when karaoke changes. */
  onInfoChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private emit(): void {
    this.deps.onChange?.();
    for (const l of this.listeners) l();
  }

  // ---------------------------------------------------------------- settings

  getFlags(): KaraokeFlags {
    return { ...this.flags };
  }

  setFlags(patch: Partial<KaraokeFlags>): KaraokeFlags {
    for (const k of Object.keys(this.flags) as Array<keyof KaraokeFlags>) {
      if (typeof patch[k] === 'boolean') this.flags[k] = patch[k] as boolean;
    }
    this.deps.settings.setSetting(SETTING_FLAGS, this.flags);
    this.emit();
    return this.getFlags();
  }

  setMicDevice(id: string): void {
    this.micDeviceId = id.slice(0, 300);
    this.deps.settings.setSetting(SETTING_MIC, this.micDeviceId);
    this.emit();
  }

  setNoMic(noMic: boolean): void {
    if (this.noMic === noMic) return;
    this.noMic = noMic;
    this.emit();
  }

  // ---------------------------------------------------------------- info for the phones

  info(): KaraokeInfo | null {
    const f = this.flags;
    if (!f.singers && !f.reactions && !this.vote) return null;
    const cur = this.current ? this.singers.find((s) => s.id === this.current?.singerId) : undefined;
    const next = this.queue()[0];
    const pub = (s?: KaraokeSinger): { name: string; table?: string } | null =>
      s ? { name: s.name, ...(s.table ? { table: s.table.slice(0, 40) } : {}) } : null;
    return {
      signup: f.singers,
      reactions: f.reactions,
      singer: pub(cur),
      nextSinger: pub(next),
      voting: this.vote
        ? { kind: this.vote.session.kind, endsAt: this.vote.session.endsAt, ...(this.vote.a ? { a: this.vote.a } : {}), ...(this.vote.b ? { b: this.vote.b } : {}) }
        : null
    };
  }

  // ---------------------------------------------------------------- phones: reactions and votes

  react(clientKey: string | null, id: unknown): GuestReplyLike {
    if (!isReactionId(id)) return { status: 400, body: { error: 'Reacción no válida' } };
    if (!this.flags.reactions) return { status: 409, body: { error: 'Las reacciones están apagadas.' } };
    const verdict = this.gate.accept(clientKey, id);
    if (verdict === 'rate') return { status: 429, body: { error: 'Espera un momento para volver a reaccionar.' } };
    if (verdict !== 'ok') return { status: 400, body: { error: 'Reacción no válida' } };
    this.deps.onReaction?.({ id, at: this.now() });
    return { status: 200, body: { ok: true } };
  }

  castVote(clientKey: string | null, kind: unknown, value: unknown): GuestReplyLike {
    const v = this.vote;
    if (!v || v.session.kind !== kind) return { status: 409, body: { error: 'No hay una votación abierta.' } };
    const verdict = v.session.cast(clientKey, value);
    if (verdict === 'invalid') return { status: 400, body: { error: 'Voto no válido' } };
    if (verdict === 'closed') return { status: 409, body: { error: 'La votación ya cerró.' } };
    if (verdict === 'duplicate') return { status: 409, body: { error: 'Ya votaste.' } };
    return { status: 200, body: { ok: true } };
  }

  // ---------------------------------------------------------------- singers

  /** A guest asks to sing. Returns an error text, or the new singer. */
  registerSinger(input: { origin: SongRequestOrigin; externalId: string; name: unknown; table?: string; query: string }): { ok: true; singer: KaraokeSinger } | { ok: false; error: string } {
    if (!this.flags.singers) return { ok: false, error: 'Los turnos para cantar están cerrados.' };
    const name = cleanSingerName(input.name);
    if (!name.ok) return name;
    if (this.singers.filter((s) => s.state === 'waiting' || s.state === 'accepted').length >= MAX_SINGERS) {
      return { ok: false, error: 'Hay muchos cantantes en espera. Intenta en unos minutos.' };
    }
    const singer: KaraokeSinger = {
      id: crypto.randomBytes(6).toString('hex'),
      origin: input.origin,
      externalId: input.externalId,
      name: name.name,
      table: maskProfanity(String(input.table ?? '').replace(/[ -<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)),
      query: input.query.slice(0, 120),
      videoId: null,
      state: 'waiting',
      score: null,
      createdAt: this.now()
    };
    this.singers.push(singer);
    this.emit();
    return { ok: true, singer };
  }

  /** Turn status for the singer's phone: 1 = next. */
  singerView(origin: SongRequestOrigin, externalId: string): { position: number; ahead: number } | null {
    const s = this.singers.find((x) => x.origin === origin && x.externalId === externalId);
    if (!s || s.state === 'done' || s.state === 'rejected') return null;
    if (s.state === 'singing') return { position: 0, ahead: 0 };
    const idx = this.queue().findIndex((x) => x.id === s.id);
    return idx < 0 ? null : { position: idx + 1, ahead: idx };
  }

  /** Waiting turns in order (the one on stage is not part of the line). */
  private queue(): KaraokeSinger[] {
    return this.singers.filter((s) => s.state === 'waiting' || s.state === 'accepted');
  }

  /** The song on air matches the request of an accepted singer: their turn starts. */
  noteOnAir(videoId: string | null): void {
    if (!videoId || this.current || !this.flags.singers) return;
    const hit = this.queue().find((s) => this.videoOf(s) === videoId && s.state === 'accepted');
    if (hit) this.act({ type: 'start', id: hit.id });
  }

  private videoOf(s: KaraokeSinger): string | null {
    return s.videoId ?? this.deps.resolveVideoId?.(s.origin, s.externalId) ?? null;
  }

  act(a: KaraokeAction): void {
    switch (a.type) {
      case 'accept': {
        const s = this.find(a.id);
        if (s && s.state === 'waiting') s.state = 'accepted';
        break;
      }
      case 'reject': {
        const s = this.find(a.id);
        if (s && (s.state === 'waiting' || s.state === 'accepted')) {
          s.state = 'rejected';
          this.deps.rejectRequest?.(s.origin, s.externalId, 'El DJ no aceptó este turno');
          if (this.duel && (this.duel.aId === s.id || this.duel.bId === s.id)) this.duel = null;
        }
        break;
      }
      case 'move': {
        const q = this.queue();
        const i = q.findIndex((s) => s.id === a.id);
        const j = i + a.dir;
        if (i >= 0 && j >= 0 && j < q.length) {
          const ai = this.singers.indexOf(q[i]);
          const bi = this.singers.indexOf(q[j]);
          [this.singers[ai], this.singers[bi]] = [this.singers[bi], this.singers[ai]];
        }
        break;
      }
      case 'start': {
        const s = this.find(a.id);
        if (s && (s.state === 'waiting' || s.state === 'accepted') && !this.current) {
          s.state = 'singing';
          s.videoId = this.videoOf(s);
          this.current = { singerId: s.id, countdownEndsAt: this.now() + COUNTDOWN_MS };
          this.result = null;
        }
        break;
      }
      case 'finish':
        this.finish(a.id, a.score);
        break;
      case 'duel': {
        const x = this.find(a.aId);
        const y = this.find(a.bId);
        const open = (s?: KaraokeSinger): boolean => Boolean(s && (s.state === 'waiting' || s.state === 'accepted'));
        if (this.flags.duel && a.aId !== a.bId && open(x) && open(y)) this.duel = { aId: a.aId, bId: a.bId };
        break;
      }
      case 'close-night':
        this.closeNight();
        break;
      case 'clear-result':
        this.result = null;
        this.recap = null;
        break;
    }
    this.emit();
  }

  private find(id: string): KaraokeSinger | undefined {
    return this.singers.find((s) => s.id === id);
  }

  private finish(id: string, score: number | null): void {
    const s = this.find(id);
    if (!s || s.state !== 'singing') return;
    s.state = 'done';
    this.current = null;
    const clamped = score === null || !Number.isFinite(score) ? null : Math.max(0, Math.min(100, Math.round(score)));
    const inDuel = this.duel && (this.duel.aId === id || this.duel.bId === id);
    if (inDuel && this.duel) {
      s.score = clamped;
      const other = this.find(this.duel.aId === id ? this.duel.bId : this.duel.aId);
      if (other?.state === 'done') {
        const a = this.find(this.duel.aId)!;
        const b = this.find(this.duel.bId)!;
        this.duel = null;
        this.openVote('duel', DUEL_VOTE_MS, null, a.name, b.name);
      }
      return;
    }
    if (!this.flags.scoring) return;
    if (clamped !== null && !this.noMic) {
      s.score = clamped;
      this.result = { id: crypto.randomBytes(4).toString('hex'), kind: 'score', at: this.now(), singer: s.name, score: clamped, source: 'mic' };
    } else {
      this.openVote('stars', STARS_VOTE_MS, s.id);
    }
  }

  private openVote(kind: 'stars' | 'duel', ms: number, singerId: string | null, a?: string, b?: string): void {
    this.closeVote(false);
    const session = new VoteSession(kind, this.now() + ms, this.now);
    const timer = this.setTimer(() => this.closeVote(true), ms);
    this.vote = { session, singerId, a, b, timer };
  }

  private closeVote(publish: boolean): void {
    const v = this.vote;
    if (!v) return;
    this.clearTimer(v.timer);
    v.session.close();
    this.vote = null;
    if (!publish) return;
    const id = crypto.randomBytes(4).toString('hex');
    if (v.session.kind === 'stars') {
      const s = v.singerId ? this.find(v.singerId) : undefined;
      const avg = v.session.average();
      const score = avg === null ? null : Math.round(avg * 20);
      if (s && score !== null) s.score = score;
      this.result = { id, kind: 'score', at: this.now(), singer: s?.name ?? '', score, source: 'audience' };
    } else {
      const va = v.session.count('a');
      const vb = v.session.count('b');
      this.result = { id, kind: 'duel', at: this.now(), a: v.a, b: v.b, votesA: va, votesB: vb, winner: va === vb ? 'tie' : va > vb ? 'a' : 'b' };
    }
    this.emit();
  }

  ranking(): Array<{ name: string; score: number }> {
    return this.singers
      .filter((s) => s.score !== null)
      .map((s) => ({ name: s.name, score: s.score as number }))
      .sort((x, y) => y.score - x.score)
      .slice(0, 10);
  }

  private closeNight(): void {
    this.closeVote(false);
    const songs = new Map<string, number>();
    for (const s of this.singers) songs.set(s.query, (songs.get(s.query) ?? 0) + 1);
    this.recap = {
      at: this.now(),
      top: this.ranking().slice(0, 3),
      songs: [...songs.entries()]
        .map(([title, count]) => ({ title, count }))
        .sort((x, y) => y.count - x.count)
        .slice(0, 3)
    };
    if (!this.flags.recap) this.recap = null;
    this.current = null;
    this.duel = null;
    this.singers = this.singers.filter((s) => s.state === 'waiting' || s.state === 'accepted');
  }

  // ---------------------------------------------------------------- snapshot

  snapshot(): KaraokeSnapshot {
    const voting: KaraokeVoting | null = this.vote
      ? { kind: this.vote.session.kind, endsAt: this.vote.session.endsAt, ...(this.vote.a ? { a: this.vote.a } : {}), ...(this.vote.b ? { b: this.vote.b } : {}) }
      : null;
    return {
      flags: this.getFlags(),
      singers: this.singers.map((s) => ({ ...s, videoId: s.videoId ?? this.videoOf(s) })),
      current: this.current ? { ...this.current } : null,
      duel: this.duel ? { ...this.duel } : null,
      voting,
      noMic: this.noMic,
      micDeviceId: this.micDeviceId,
      result: this.result,
      ranking: this.ranking(),
      recap: this.recap
    };
  }

  dispose(): void {
    this.closeVote(false);
  }
}
