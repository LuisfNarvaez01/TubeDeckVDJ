import { KARAOKE_REACTION_IDS, type KaraokeReactionId } from '../../../shared/types';

export const REACTION_COOLDOWN_MS = 2000;
/** Frames from the relay carry no device id (the relay already limits per device): global safety cap. */
const ANON_BURST = 10;

export function isReactionId(id: unknown): id is KaraokeReactionId {
  return typeof id === 'string' && (KARAOKE_REACTION_IDS as readonly string[]).includes(id);
}

export type ReactionVerdict = 'ok' | 'invalid' | 'rate';

/** Whitelist + one reaction per 2 s per device. Never accepts free text. */
export class ReactionGate {
  private readonly last = new Map<string, number>();
  private anon: number[] = [];
  constructor(private readonly now: () => number = Date.now) {}

  accept(clientKey: string | null, id: unknown): ReactionVerdict {
    if (!isReactionId(id)) return 'invalid';
    const t = this.now();
    if (clientKey === null) {
      this.anon = this.anon.filter((x) => t - x < 1000);
      if (this.anon.length >= ANON_BURST) return 'rate';
      this.anon.push(t);
      return 'ok';
    }
    const prev = this.last.get(clientKey);
    if (prev !== undefined && t - prev < REACTION_COOLDOWN_MS) return 'rate';
    this.last.set(clientKey, t);
    if (this.last.size > 2000) {
      for (const [k, at] of this.last) if (t - at > 60_000) this.last.delete(k);
    }
    return 'ok';
  }
}
