import { z } from 'zod';
import { scheduleMatches, type PromoCard } from './promo';
import type { YouTubeTrack } from './types';

export const PROYECTA_CLOUD_CAPS = ['ctl', 'flyers'] as const;
export type ProyectaCloudCap = (typeof PROYECTA_CLOUD_CAPS)[number];

export type CtlErrorCode = 'DJ_LOCKED' | 'STALE_QUEUE' | 'NOT_FOUND' | 'BAD_ARGS' | 'UNSUPPORTED';

export interface CtlResult {
  id: string;
  status: 'ok' | 'rejected';
  error?: CtlErrorCode;
  queueVersion: number;
}

export type ParsedCtlCommand =
  | { id: string; action: 'next' | 'pause' | 'resume' }
  | { id: string; action: 'volume'; level: number }
  | { id: string; action: 'play'; trackId: string }
  | { id: string; action: 'enqueue'; trackId: string; at: 'next' | 'end' }
  | { id: string; action: 'remove'; now: true }
  | { id: string; action: 'remove'; now: false; queueId: string; queueVersion: number }
  | { id: string; action: 'move'; queueId: string; to: number; queueVersion: number };

export type ParseCtlResult =
  | { ok: true; command: ParsedCtlCommand }
  | { ok: false; id: string | null; error: 'BAD_ARGS' | 'UNSUPPORTED' };

const IdSchema = z.string().trim().min(1).max(120);
const TrackIdSchema = z.string().trim().min(1).max(64);
const QueueIdSchema = z.string().trim().min(1).max(80);
const QueueVersionSchema = z.number().int().min(0);

const VolumeArgsSchema = z.object({ level: z.number().finite().min(0).max(100) });
const PlayArgsSchema = z.object({ trackId: TrackIdSchema });
const EnqueueArgsSchema = z.object({
  trackId: TrackIdSchema,
  at: z.enum(['next', 'end']).default('end')
});
const MoveArgsSchema = z.object({
  queueId: QueueIdSchema,
  to: z.number().int().min(0).max(10_000)
});

const SUPPORTED_ACTIONS = new Set([
  'next',
  'pause',
  'resume',
  'volume',
  'play',
  'enqueue',
  'remove',
  'move'
]);

/** Validates an incoming `{ t:'ctl', id, action, args, queueVersion? }` frame cleanly with Zod. */
export function parseCtlFrame(frame: unknown): ParseCtlResult {
  if (!frame || typeof frame !== 'object' || Array.isArray(frame)) {
    return { ok: false, id: null, error: 'BAD_ARGS' };
  }
  const raw = frame as Record<string, unknown>;
  const idParsed = IdSchema.safeParse(raw.id);
  const id = idParsed.success ? idParsed.data : null;
  if (!id || raw.t !== 'ctl') {
    return { ok: false, id, error: 'BAD_ARGS' };
  }
  if (typeof raw.action !== 'string' || !SUPPORTED_ACTIONS.has(raw.action)) {
    return { ok: false, id, error: 'UNSUPPORTED' };
  }
  const action = raw.action;
  const rawArgs = raw.args === undefined ? {} : raw.args;
  if (!rawArgs || typeof rawArgs !== 'object' || Array.isArray(rawArgs)) {
    return { ok: false, id, error: 'BAD_ARGS' };
  }
  const argsObj = rawArgs as Record<string, unknown>;

  if (action === 'next' || action === 'pause' || action === 'resume') {
    return { ok: true, command: { id, action } };
  }

  if (action === 'volume') {
    const p = VolumeArgsSchema.safeParse(argsObj);
    if (!p.success) return { ok: false, id, error: 'BAD_ARGS' };
    return { ok: true, command: { id, action: 'volume', level: p.data.level } };
  }

  if (action === 'play') {
    const p = PlayArgsSchema.safeParse(argsObj);
    if (!p.success) return { ok: false, id, error: 'BAD_ARGS' };
    return { ok: true, command: { id, action: 'play', trackId: p.data.trackId } };
  }

  if (action === 'enqueue') {
    const p = EnqueueArgsSchema.safeParse(argsObj);
    if (!p.success) return { ok: false, id, error: 'BAD_ARGS' };
    return { ok: true, command: { id, action: 'enqueue', trackId: p.data.trackId, at: p.data.at } };
  }

  if (action === 'remove') {
    if (argsObj.now !== undefined && typeof argsObj.now !== 'boolean') {
      return { ok: false, id, error: 'BAD_ARGS' };
    }
    if (argsObj.now === true) {
      return { ok: true, command: { id, action: 'remove', now: true } };
    }
    const qid = QueueIdSchema.safeParse(argsObj.queueId);
    const ver = QueueVersionSchema.safeParse(raw.queueVersion);
    if (!qid.success || !ver.success) {
      return { ok: false, id, error: 'BAD_ARGS' };
    }
    return {
      ok: true,
      command: { id, action: 'remove', now: false, queueId: qid.data, queueVersion: ver.data }
    };
  }

  // move
  const m = MoveArgsSchema.safeParse(argsObj);
  const ver = QueueVersionSchema.safeParse(raw.queueVersion);
  if (!m.success || !ver.success) {
    return { ok: false, id, error: 'BAD_ARGS' };
  }
  return {
    ok: true,
    command: { id, action: 'move', queueId: m.data.queueId, to: m.data.to, queueVersion: ver.data }
  };
}

export const CTL_DEDUPE_MAX = 200;
export const CTL_DEDUPE_TTL_MS = 10 * 60 * 1000;

/** Remembers up to 200 command ids for 10 min so retries return the stored `ctlres` once without re-running. */
export class CtlDedupeCache {
  private readonly entries = new Map<string, { result: CtlResult; at: number }>();

  constructor(
    private readonly maxEntries = CTL_DEDUPE_MAX,
    private readonly ttlMs = CTL_DEDUPE_TTL_MS
  ) {}

  private prune(nowMs: number): void {
    for (const [key, entry] of this.entries) {
      if (nowMs - entry.at >= this.ttlMs) {
        this.entries.delete(key);
      }
    }
  }

  get(id: string, nowMs = Date.now()): CtlResult | null {
    this.prune(nowMs);
    const hit = this.entries.get(id);
    return hit ? { ...hit.result } : null;
  }

  set(id: string, result: CtlResult, nowMs = Date.now()): void {
    this.prune(nowMs);
    if (this.entries.has(id)) {
      this.entries.delete(id);
    }
    this.entries.set(id, { result: { ...result }, at: nowMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }
}

export type CloudQueueSource = 'dj' | 'request' | 'autopilot' | 'lantify';

export const CloudNowPlayingSchema = z.object({
  trackId: z.string().max(80),
  title: z.string().max(200),
  artist: z.string().max(160),
  durationMs: z.number().int().min(0),
  positionMs: z.number().int().min(0),
  startedAt: z.number().int().min(0)
});
export type CloudNowPlaying = z.infer<typeof CloudNowPlayingSchema>;

export const CloudQueueRowSchema = z.object({
  queueId: z.string().min(1).max(80),
  trackId: z.string().min(1).max(80),
  title: z.string().max(200),
  artist: z.string().max(160),
  durationMs: z.number().int().min(0),
  source: z.enum(['dj', 'request', 'autopilot', 'lantify'])
});
export type CloudQueueRow = z.infer<typeof CloudQueueRowSchema>;

export const CloudQueueSnapshotSchema = z.object({
  version: z.number().int().min(0),
  at: z.number().int().min(0),
  paused: z.boolean(),
  volume: z.number().int().min(0).max(100),
  nowPlaying: CloudNowPlayingSchema.nullable(),
  upNext: z.array(CloudQueueRowSchema).max(100)
});
export type CloudQueueSnapshot = z.infer<typeof CloudQueueSnapshotSchema>;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const CloudPromoItemSchema = z.object({
  id: z.string().min(1).max(80),
  title: z.string().trim().max(60).default(''),
  text: z.string().trim().max(140).default(''),
  imageUrl: z.string().trim().max(1000).optional(),
  days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  start: z.string().regex(HHMM).default('00:00'),
  end: z.string().regex(HHMM).default('00:00'),
  seconds: z.number().int().min(3).max(60).default(12)
});
export type CloudPromoItem = z.infer<typeof CloudPromoItemSchema>;

export interface ResolvedCloudPromo extends CloudPromoItem {
  imageDataUrl: string | null;
}

export const ChatResetFrameSchema = z.object({ t: z.literal('chatreset') }).passthrough();

export interface CtlDispatchPayload {
  rpcId: string;
  command: ParsedCtlCommand;
  track: YouTubeTrack | null;
}

export const CtlReplyPayloadSchema = z.object({
  rpcId: z.string().min(1).max(80),
  status: z.enum(['ok', 'rejected']),
  error: z.enum(['DJ_LOCKED', 'STALE_QUEUE', 'NOT_FOUND', 'BAD_ARGS', 'UNSUPPORTED']).optional(),
  queueVersion: z.number().int().min(0)
});
export type CtlReplyPayload = z.infer<typeof CtlReplyPayloadSchema>;

/** Uses the same local day/midnight-crossing rule as `src/shared/promo.ts`. */
export function isCloudPromoActive(
  item: Pick<CloudPromoItem, 'days' | 'start' | 'end'>,
  date: Date = new Date()
): boolean {
  return scheduleMatches({ days: item.days, from: item.start, to: item.end }, date);
}

/** Text card fallback when a cloud flyer image is missing or failed to load. */
export function cloudPromoToCard(item: Pick<CloudPromoItem, 'title' | 'text'>): PromoCard {
  return {
    kind: 'card',
    type: 'text',
    title: item.title.trim() || 'Promoción',
    detail: item.text.trim()
  };
}
