/**
 * What a guest's phone can do, independent of how it reaches Proyecta (the Lantify Música
 * relay or the local WiFi server): search YouTube (done here, on the DJ's PC), ask for a
 * song (a picked video or free text), and follow its own requests. Answers are
 * `{ status, body }` pairs so both transports return the same HTTP status and JSON.
 */
import crypto from 'crypto';
import { z } from 'zod';
import type { GuestTrack, SongRequestOrigin, YouTubeTrack } from '../../shared/types';
import {
  parseGoogleReviewUrl,
  resolveEffectiveGoogleReview,
  sanitizeGoogleReviewMessage,
  type GoogleReviewConfig
} from '../../shared/googleReview';
import { passesSongFilter } from './RecommendationEngine';
import type { PromoService } from './PromoService';
import type { KaraokeService } from './karaoke/KaraokeService';
import { maskProfanity } from './karaoke/profanityFilter';
import type { SongRequestsService } from './SongRequestsService';
import type { TasteSnapshot } from './TasteFeedbackService';

/** One request per phone every 30 s, at most 3 open at once, at most 60 open overall. */
export const CLIENT_COOLDOWN_MS = 30_000;
export const MAX_OPEN_PER_CLIENT = 3;
const MAX_OPEN_TOTAL = 60;
const MAX_RESULTS = 12;
/** A picked video must come from a search Proyecta answered this recently. */
const SERVED_TTL_MS = 15 * 60 * 1000;
const MAX_SERVED = 600;

export interface GuestReply {
  status: number;
  body: Record<string, unknown>;
}

const RequestBodySchema = z
  .object({
    client: z.string().trim().min(8).max(64).optional(),
    table: z.string().trim().max(40).optional().default(''),
    guest: z.string().trim().max(60).optional().default(''),
    videoId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{11}$/)
      .optional(),
    query: z.string().trim().max(120).optional().default(''),
    singer: z.object({ name: z.string().max(60), table: z.string().trim().max(40).optional() }).optional()
  })
  .refine((b) => Boolean(b.videoId) || b.query.length >= 2, { message: 'Escribe el nombre de la canción' });

export interface GuestGatewayDeps {
  hub: SongRequestsService;
  search: (query: string) => Promise<YouTubeTrack[]>;
  getTasteSnapshot: () => Pick<TasteSnapshot, 'dislikedVideoIds' | 'blockedNames'>;
  promos?: PromoService;
  karaoke?: KaraokeService;
  ecosystemGoogleReview?: () => GoogleReviewConfig | null;
  now?: () => number;
}

export function toGuestTrack(t: YouTubeTrack): GuestTrack {
  return {
    videoId: t.videoId,
    title: t.title,
    channel: t.channel,
    durationSec: t.durationSec,
    thumbnailUrl: t.thumbnailUrl
  };
}

export interface LockedSeat {
  table: string;
  guest: string;
  lockedAt: number;
}

export class GuestGateway {
  private readonly now: () => number;
  private readonly served = new Map<string, { track: YouTubeTrack; at: number }>();
  private readonly clients = new Map<string, { lastAtMs: number; ids: string[] }>();
  private readonly lockedSeats = new Map<string, LockedSeat>();

  constructor(private readonly deps: GuestGatewayDeps) {
    this.now = deps.now ?? Date.now;
  }

  listLockedSeats(): Array<{ table: string; guest: string }> {
    return [...this.lockedSeats.values()].map((s) => ({ table: s.table, guest: s.guest }));
  }

  unlockSeats(table?: string): number {
    const target = typeof table === 'string' ? table.trim().toLowerCase() : '';
    if (!target) {
      const count = this.lockedSeats.size;
      this.lockedSeats.clear();
      return count;
    }
    let removed = 0;
    for (const [key, seat] of this.lockedSeats.entries()) {
      if (seat.table.trim().toLowerCase() === target) {
        this.lockedSeats.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  /** `local` may carry a flyer; the cloud (default) only gets the generated card. */
  info(origin: 'local' | 'cloud' = 'cloud', clientKey?: string): Record<string, unknown> {
    const np = this.deps.hub.getNowPlaying();
    const next = this.deps.hub.getUpNext();
    const page = this.deps.hub.getPageSettings();
    const prefs = this.deps.hub.getPrefs();
    const desk = this.deps.hub.getDesk();
    const effectiveReview = resolveEffectiveGoogleReview(
      this.deps.ecosystemGoogleReview?.() ?? null,
      page.googleReview ?? null
    );
    const validReviewUrl = effectiveReview?.enabled ? parseGoogleReviewUrl(effectiveReview.url) : null;
    const googleReview = validReviewUrl
      ? {
          url: validReviewUrl,
          venueName: page.venueName,
          message: sanitizeGoogleReviewMessage(effectiveReview?.message),
          source: effectiveReview?.source ?? 'local'
        }
      : null;

    const now = this.now();
    const maxPerTable = desk.djPresent ? prefs.maxPerTable : desk.autopilot.maxPerTable;
    const limits: Record<string, unknown> = {
      maxOpenPerClient: MAX_OPEN_PER_CLIENT,
      maxPerTable,
      maxPerHour: prefs.maxPerHour,
      cooldownSec: Math.round(CLIENT_COOLDOWN_MS / 1000),
      autoApprove: Boolean(prefs.autoApprove || !desk.djPresent)
    };
    if (clientKey) {
      const client = this.clients.get(clientKey);
      const openByClient = client
        ? client.ids.filter((id) => {
            const r = this.deps.hub.find(origin, id);
            return r !== null && r.state !== 'played' && r.state !== 'rejected';
          }).length
        : 0;
      const cooldownLeftSec =
        client && now - client.lastAtMs < CLIENT_COOLDOWN_MS
          ? Math.ceil((CLIENT_COOLDOWN_MS - (now - client.lastAtMs)) / 1000)
          : 0;
      const locked = this.lockedSeats.get(clientKey) ?? null;
      limits.openByClient = openByClient;
      limits.cooldownLeftSec = cooldownLeftSec;
      limits.lockedSeat = locked ? { table: locked.table, guest: locked.guest } : null;
      limits.tableUsedLastHour = locked ? this.deps.hub.tableUsedLastHour(origin, locked.table, now) : 0;
    }

    const queuedIds = this.deps.hub.getQueuedVideoIds();
    const queuedVideoIds = np?.videoId && !queuedIds.includes(np.videoId)
      ? [np.videoId, ...queuedIds]
      : queuedIds;

    return {
      venueName: page.venueName,
      accepting: this.deps.hub.getMode() !== 'off',
      nowPlaying: np ? { title: np.title, artist: np.artist, ...(np.videoId ? { videoId: np.videoId } : {}) } : null,
      upNext: next ? { title: next.title, artist: next.artist } : null,
      promo: this.deps.promos?.active(origin) ?? null,
      karaoke: this.deps.karaoke?.info() ?? null,
      googleReview,
      limits,
      moment: this.deps.hub.getMoment(),
      queuedVideoIds
    };
  }

  /** YouTube search for the phone page: only songs that pass the radio's filters. */
  async search(rawQuery: unknown): Promise<GuestReply> {
    const q = typeof rawQuery === 'string' ? rawQuery.trim().slice(0, 120) : '';
    if (q.length < 2) return { status: 200, body: { items: [] } };
    if (this.deps.hub.getMode() === 'off') return { status: 503, body: { error: 'Los pedidos están cerrados en este momento.' } };
    let results: YouTubeTrack[];
    try {
      results = await this.deps.search(q);
    } catch {
      return { status: 503, body: { error: 'No pudimos buscar en este momento. Intenta de nuevo.' } };
    }
    const taste = this.deps.getTasteSnapshot();
    const items: GuestTrack[] = [];
    const seen = new Set<string>();
    for (const t of results) {
      if (seen.has(t.videoId) || t.source === 'local' || !passesSongFilter(t, taste)) continue;
      seen.add(t.videoId);
      items.push(toGuestTrack(t));
      this.remember(t);
      if (items.length >= MAX_RESULTS) break;
    }
    return { status: 200, body: { items } };
  }

  /** A guest asks for a song. `clientKey` identifies the phone (hash of IP + page id). */
  async request(origin: SongRequestOrigin, rawBody: unknown, clientKey: string): Promise<GuestReply> {
    const hub = this.deps.hub;
    if (hub.getMode() !== origin) return { status: 503, body: { error: 'Los pedidos están cerrados en este momento.' } };
    const parsed = RequestBodySchema.safeParse(rawBody ?? {});
    if (!parsed.success) {
      return { status: 400, body: { error: parsed.error.issues[0]?.message ?? 'Datos no válidos' } };
    }
    const body = parsed.data;
    const now = this.now();
    // Enforce first registered table + name per device so guests cannot bypass table limits.
    let seat = this.lockedSeats.get(clientKey);
    if (!seat) {
      const table = body.table.trim();
      const guest = maskProfanity(body.guest.trim());
      if (table.length < 1 || guest.length < 2) {
        return { status: 400, body: { error: 'Escribe tu mesa y tu nombre para pedir canciones.' } };
      }
      seat = { table, guest, lockedAt: now };
    }
    const client = this.clients.get(clientKey) ?? { lastAtMs: -Infinity, ids: [] };
    client.ids = client.ids.filter((id) => {
      const r = hub.find(origin, id);
      return r !== null && r.state !== 'played' && r.state !== 'rejected';
    });
    if (now - client.lastAtMs < CLIENT_COOLDOWN_MS) {
      const wait = Math.ceil((CLIENT_COOLDOWN_MS - (now - client.lastAtMs)) / 1000);
      return { status: 429, body: { error: `Espera ${wait} s antes de pedir otra canción.` } };
    }
    if (client.ids.length >= MAX_OPEN_PER_CLIENT) {
      return { status: 429, body: { error: 'Ya tienes 3 canciones pedidas. Espera a que suenen.' } };
    }
    if (hub.openCount(origin) >= MAX_OPEN_TOTAL) {
      return { status: 429, body: { error: 'Hay muchos pedidos en espera. Intenta en unos minutos.' } };
    }

    const picked = body.videoId ? this.pickedTrack(body.videoId) : null;
    const query = body.query || picked?.title || '';
    if (!picked && query.length < 2) {
      return { status: 400, body: { error: 'Esa canción ya no está disponible. Búscala otra vez.' } };
    }
    const externalId = crypto.randomBytes(16).toString('hex');
    const karaoke = this.deps.karaoke;
    let singerQuery = query;
    if (body.singer) {
      if (!karaoke) return { status: 409, body: { error: 'Los turnos para cantar están cerrados.' } };
      const reg = karaoke.registerSinger({ origin, externalId, name: body.singer.name, table: body.singer.table || body.table, query });
      if (!reg.ok) return { status: reg.error.startsWith('Ese nombre') || reg.error.startsWith('Escribe') ? 400 : 409, body: { error: reg.error } };
      if (!picked && karaoke.getFlags().preferKaraoke && !/karaoke/i.test(query)) singerQuery = `${query} karaoke`;
    }
    client.lastAtMs = now;
    client.ids.push(externalId);
    this.clients.set(clientKey, client);
    this.lockedSeats.set(clientKey, seat);
    // ingest() adds the request synchronously; a free-text search keeps going in the background
    void hub.ingest(origin, [
      {
        externalId,
        table: seat.table,
        guest: seat.guest,
        query: singerQuery,
        createdAt: new Date(now).toISOString(),
        track: picked ?? undefined
      }
    ]);
    return { status: 201, body: this.withTurn(origin, externalId, { ...(hub.view(origin, externalId) ?? { id: externalId, state: 'searching', query }) }) };
  }

  /** Lets a guest cancel their own request while it is still pending or searching. */
  cancel(origin: SongRequestOrigin, externalId: string, clientKey: string): GuestReply {
    const client = this.clients.get(clientKey);
    if (!client || !client.ids.includes(externalId)) {
      return { status: 403, body: { error: 'No puedes cancelar este pedido.' } };
    }
    const existing = this.deps.hub.find(origin, externalId);
    if (!existing) return { status: 404, body: { error: 'Pedido no encontrado.' } };
    if (existing.state !== 'pending' && existing.state !== 'searching') {
      return { status: 409, body: { error: 'Esta canción ya fue atendida y no se puede cancelar.' } };
    }
    this.deps.hub.cancelByGuest(origin, externalId);
    client.ids = client.ids.filter((id) => id !== externalId);
    this.clients.set(clientKey, client);
    return { status: 200, body: { ...(this.deps.hub.view(origin, externalId) ?? { id: externalId, state: 'rejected', reason: 'Cancelado por ti.' }) } };
  }

  status(origin: SongRequestOrigin, externalId: string): GuestReply {
    const view = this.deps.hub.view(origin, externalId);
    return view ? { status: 200, body: this.withTurn(origin, externalId, { ...view }) } : { status: 404, body: { error: 'Pedido no encontrado' } };
  }

  /** A singer's request carries the turn (`position` 1 = next, `ahead` = singers before). */
  withTurn<T extends object>(origin: SongRequestOrigin, externalId: string, view: T): T & { singer?: true; position?: number | null; ahead?: number | null } {
    const turn = this.deps.karaoke?.singerView(origin, externalId);
    // `singer: true` lets the page keep the turn label after a reload
    return turn ? { ...view, singer: true, position: turn.position, ahead: turn.ahead } : view;
  }

  /** Phone reaction (`POST api/react`). `clientKey` null = relay frame without device id. */
  react(clientKey: string | null, rawBody: unknown): GuestReply {
    const k = this.deps.karaoke;
    if (!k) return { status: 409, body: { error: 'Las reacciones están apagadas.' } };
    return k.react(clientKey, (rawBody as { id?: unknown } | null)?.id);
  }

  /** Phone vote (`POST api/vote`). */
  vote(clientKey: string | null, rawBody: unknown): GuestReply {
    const k = this.deps.karaoke;
    if (!k) return { status: 409, body: { error: 'No hay una votación abierta.' } };
    const b = (rawBody ?? {}) as { kind?: unknown; value?: unknown };
    return k.castVote(clientKey, b.kind, b.value);
  }

  /** Flyer image for the venue WiFi page. */
  promoImage(id: string): Buffer | null {
    return this.deps.promos?.flyerJpeg(id) ?? null;
  }

  private remember(t: YouTubeTrack): void {
    this.served.set(t.videoId, { track: t, at: this.now() });
    if (this.served.size > MAX_SERVED) {
      const oldest = this.served.keys().next().value;
      if (oldest) this.served.delete(oldest);
    }
  }

  /** Exposes a recently served search result by videoId for trusted remote `ctl` actions. */
  lookupServedTrack(videoId: string): YouTubeTrack | null {
    return this.pickedTrack(videoId);
  }

  /** Only videos this PC returned in a recent search can be picked (no forged ids). */
  private pickedTrack(videoId: string): YouTubeTrack | null {
    const hit = this.served.get(videoId);
    if (!hit || this.now() - hit.at > SERVED_TTL_MS) return null;
    return hit.track;
  }
}

/** Stable, non-reversible key for a phone: its address plus the id its page keeps. */
export function clientKeyOf(address: string, client: unknown): string {
  const id = typeof client === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(client) ? client : '';
  return crypto.createHash('sha256').update(`${address}|${id}`).digest('hex');
}
