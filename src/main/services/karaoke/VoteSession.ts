export type VoteKind = 'stars' | 'duel';
export type VoteVerdict = 'ok' | 'closed' | 'invalid' | 'duplicate';
const ANON_MAX = 300;
const VOTERS_MAX = 2000;

/** One open vote. One vote per device; frames without a device id are capped overall. */
export class VoteSession {
  private readonly voters = new Set<string>();
  private readonly counts = new Map<string, number>();
  private anonymous = 0;
  private closed = false;

  constructor(
    readonly kind: VoteKind,
    readonly endsAt: number,
    private readonly now: () => number = Date.now
  ) {}

  cast(clientKey: string | null, value: unknown): VoteVerdict {
    if (this.closed || this.now() >= this.endsAt) return 'closed';
    const v = this.kind === 'stars' ? (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 5 ? String(value) : null) : value === 'a' || value === 'b' ? (value as string) : null;
    if (v === null) return 'invalid';
    if (clientKey === null) {
      if (this.anonymous >= ANON_MAX) return 'duplicate';
      this.anonymous += 1;
    } else {
      if (this.voters.has(clientKey) || this.voters.size >= VOTERS_MAX) return 'duplicate';
      this.voters.add(clientKey);
    }
    this.counts.set(v, (this.counts.get(v) ?? 0) + 1);
    return 'ok';
  }

  close(): void {
    this.closed = true;
  }

  total(): number {
    let n = 0;
    for (const c of this.counts.values()) n += c;
    return n;
  }

  /** Average stars (1-5) or null without votes. */
  average(): number | null {
    const n = this.total();
    if (n === 0) return null;
    let sum = 0;
    for (const [k, c] of this.counts) sum += Number(k) * c;
    return sum / n;
  }

  count(value: string): number {
    return this.counts.get(value) ?? 0;
  }
}
