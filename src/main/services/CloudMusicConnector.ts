/**
 * "Por internet": guests reach Proyecta from any network through the Lantify Música relay
 * (contract: docs/integraciones/lantify-musica.md). Proyecta keeps one outgoing WebSocket
 * with its venue's Durable Object on api.lantifypos.com — no open ports — and answers the
 * phones' searches and requests through `GuestGateway`. Works stand-alone (Proyecta
 * registers its own venue) or linked to a Lantify POS business (code from the POS; the
 * page then uses the business theme and the POS can chat with the DJ).
 *
 * The host secret lives in `app_settings` (`requests.cloud`, private to the main process)
 * and is never sent to the renderer or logged.
 *
 * Linked to a business, it also tells the POS about the booth (`desk`): with a DJ in the
 * booth, nothing; without one, the requests waiting for a decision (the POS approves or
 * rejects them, `decide`) and load errors (`alert`). The POS's autopilot rules come back
 * as `autopilot` and the hub applies them only while no DJ is in the booth.
 */
import { z } from 'zod';
import { googleReviewSchema, parseGoogleReviewUrl, type GoogleReviewConfig } from '../../shared/googleReview';
import {
  ChatResetFrameSchema,
  CtlDedupeCache,
  parseCtlFrame,
  type CloudQueueSnapshot,
  type CtlErrorCode,
  type CtlResult,
  type ParsedCtlCommand
} from '../../shared/lantifyControl';
import type { ChatMessage, CloudConnection, CloudRequestStatus, NowPlayingInfo, UpNextInfo, YouTubeTrack } from '../../shared/types';
import type { ChatClearReason, ChatHistoryService } from './ChatHistoryService';
import type { CloudFlyersService } from './CloudFlyersService';
import type { GuestGateway } from './GuestGateway';
import type { KaraokeService } from './karaoke/KaraokeService';
import { buildQrSheet, qrImages } from './requestQr';
import type { RequestConnector, RequestStatusUpdate, SettingsStore, SongRequestsService } from './SongRequestsService';

export const MUSIC_API_BASE = 'https://api.lantifypos.com';
export const MUSIC_PAGE_BASE = 'https://musica.lantifypos.com';
export const MUSIC_PROTOCOL = 1;
const SETTING_CLOUD = 'requests.cloud';
const PING_MS = 30_000;
const QUEUE_DEBOUNCE_MS = 250;
const QUEUE_INTERVAL_MS = 15_000;
const MAX_BACKOFF_MS = 60_000;
const MAX_CHAT = 200;
const DESK_PENDING = 30;
export const MAX_CHAT_TEXT = 280;

export interface MusicHttpResponse {
  status: number;
  json(): Promise<unknown>;
}
export type MusicHttp = (
  url: string,
  init: { method: 'GET' | 'POST' | 'DELETE'; headers: Record<string, string>; body?: string }
) => Promise<MusicHttpResponse>;

/** The bits of a WebSocket the connector uses (Node's global WebSocket, or a fake in tests). */
export interface HostSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

interface StoredCloud {
  venueId: string;
  hostSecret: string;
  business: { name: string; slug: string } | null;
  googleReview?: GoogleReviewConfig | null;
}

export interface CloudMusicDeps {
  hub: SongRequestsService;
  gateway: GuestGateway;
  karaoke?: KaraokeService;
  chatHistory?: ChatHistoryService;
  flyers?: CloudFlyersService;
  caps?: string[];
  onCtl?: (
    cmd: ParsedCtlCommand,
    resolvedTrack: YouTubeTrack | null
  ) => Promise<{ status: 'ok' | 'rejected'; error?: CtlErrorCode; queueVersion: number } | null>;
  getQueueVersion?: () => number;
  now?: () => number;
  settings: SettingsStore;
  http: MusicHttp;
  openSocket: (url: string) => HostSocket;
  appVersion?: string;
  apiBase?: string;
  pageBase?: string;
  onChange?: () => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const VenueSchema = z.object({
  venueId: z.string().regex(/^[a-z0-9]{8}$/),
  hostSecret: z.string().min(16).max(200),
  business: z.object({ name: z.string().max(200), slug: z.string().max(200) }).nullish(),
  googleReview: googleReviewSchema.nullish()
});

const ChatSchema = z.object({
  id: z.string().min(1).max(80),
  from: z.enum(['dj', 'pos']),
  author: z.string().max(80),
  text: z.string().max(1000),
  at: z.string().max(40)
});

/** 1, 2, 4… up to 60 s between reconnection attempts. */
export function reconnectDelayMs(failures: number): number {
  return Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.max(0, Math.min(failures, 6)));
}

/** Lantify POS link code, typed with or without spaces / dashes. */
export function normalizeLinkCode(raw: string): string | null {
  const code = raw.replace(/[\s-]+/g, '').toUpperCase();
  return /^[A-Z0-9]{8}$/.test(code) ? code : null;
}

export class CloudMusicConnector implements RequestConnector {
  readonly origin = 'cloud' as const;
  private stored: StoredCloud | null;
  private socket: HostSocket | null = null;
  private connection: CloudConnection;
  private error: string | null = null;
  private failures = 0;
  private retryTimer: unknown = null;
  private pingTimer: unknown = null;
  private queueDebounceTimer: unknown = null;
  private queueIntervalTimer: unknown = null;
  private wanted = false;
  private chat: ChatMessage[] = [];
  private acceptedCaps: string[] = [];
  private readonly ctlDedupe = new CtlDedupeCache();
  private readonly ctlInFlight = new Map<string, Promise<CtlResult | null>>();
  private lastQueue: CloudQueueSnapshot | null = null;
  private lastQueueReceivedAt = 0;
  private knownQueueVersion = 0;
  private lastDesk = '';
  private lastSentInfoJson = '';
  private lastKaraokeInfo = '';
  private lastKaraokeTurns = '';
  private qrSvg: string | null = null;
  private qrPng: string | null = null;
  private readonly apiBase: string;
  private readonly pageBase: string;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly deps: CloudMusicDeps) {
    this.apiBase = (deps.apiBase ?? MUSIC_API_BASE).replace(/\/+$/, '');
    this.pageBase = (deps.pageBase ?? MUSIC_PAGE_BASE).replace(/\/+$/, '');
    this.now = deps.now ?? Date.now;
    this.setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
    const raw = VenueSchema.safeParse(deps.settings.getSetting<unknown>(SETTING_CLOUD, null));
    this.stored = raw.success
      ? { ...raw.data, business: raw.data.business ?? null, googleReview: raw.data.googleReview ?? null }
      : null;
    this.connection = this.stored ? 'offline' : 'unregistered';
    deps.hub.registerConnector(this);
    deps.hub.onInfoChange(() => this.sendInfo());
    deps.hub.onChange(() => this.sendDesk());
    deps.karaoke?.onInfoChange(() => this.onKaraokeChange());
  }

  /** Karaoke state changed: the phones' `info` and the singers' turn views follow (only when it differs). */
  private onKaraokeChange(): void {
    const info = JSON.stringify(this.deps.gateway.info().karaoke ?? null);
    const turns = JSON.stringify(
      this.deps.hub
        .getRequests()
        .filter((r) => r.origin === 'cloud')
        .map((r) => [r.externalId, this.deps.gateway.withTurn('cloud', r.externalId, {})])
    );
    if (info !== this.lastKaraokeInfo) {
      this.lastKaraokeInfo = info;
      this.sendInfo();
    }
    if (turns !== this.lastKaraokeTurns) {
      this.lastKaraokeTurns = turns;
      this.pushOpenViews();
    }
  }

  /** Linked to Lantify POS and connected: the POS can see the booth and chat. */
  posLinked(): boolean {
    return Boolean(this.stored?.business) && this.connection === 'online';
  }

  // ---------------------------------------------------------------- status

  getEcosystemGoogleReview(): GoogleReviewConfig | null {
    return this.stored?.googleReview ? { ...this.stored.googleReview } : null;
  }

  getStatus(): CloudRequestStatus {
    return {
      registered: Boolean(this.stored),
      venueId: this.stored?.venueId ?? null,
      business: this.stored?.business ?? null,
      connection: this.connection,
      url: this.guestUrl(),
      qrSvgDataUrl: this.qrSvg,
      qrPngDataUrl: this.qrPng,
      error: this.error,
      googleReview: this.getEcosystemGoogleReview()
    };
  }

  getChat(): ChatMessage[] {
    return this.chat.map((m) => ({ ...m }));
  }

  getAcceptedCaps(): string[] {
    return [...this.acceptedCaps];
  }

  private advertisedCaps(): string[] {
    if (this.deps.caps) return [...this.deps.caps];
    const caps: string[] = [];
    if (this.deps.onCtl) caps.push('ctl');
    if (this.deps.flyers) caps.push('flyers');
    return caps;
  }

  private currentQueueVersion(): number {
    return this.deps.getQueueVersion?.() ?? this.lastQueue?.version ?? this.knownQueueVersion;
  }

  guestUrl(table?: string): string | null {
    if (!this.stored) return null;
    return `${this.pageBase}/${this.stored.venueId}${table ? `?mesa=${encodeURIComponent(table)}` : ''}`;
  }

  async buildTableSheet(tables: number): Promise<string> {
    if (!this.stored) throw new Error('Primero activa los pedidos por internet.');
    return buildQrSheet((t) => this.guestUrl(t)!, tables, this.deps.hub.getPageSettings(), false);
  }

  // ---------------------------------------------------------------- registration

  /** Stand-alone module: Proyecta creates its own venue on the relay. */
  async register(): Promise<CloudRequestStatus> {
    const name = this.deps.hub.getPageSettings().venueName || 'Proyecta';
    const res = await this.post('/v1/music/venues', { name });
    if (res.status === 429) throw new Error('Demasiados intentos desde esta conexión. Espera una hora.');
    await this.adopt(res, 'No se pudo activar los pedidos por internet.');
    return this.getStatus();
  }

  /** Linked to a Lantify POS business with the code shown in Lantify → Proyecta. */
  async link(rawCode: string): Promise<CloudRequestStatus> {
    const code = normalizeLinkCode(rawCode);
    if (!code) throw new Error('El código tiene 8 letras o números. Lo ves en Lantify → Proyecta · música.');
    const res = await this.post('/v1/music/link', { code });
    if (res.status === 404 || res.status === 400) {
      throw new Error('Código no válido o vencido. Genera uno nuevo en Lantify → Proyecta · música.');
    }
    if (res.status === 429) throw new Error('Demasiados intentos. Espera 15 minutos.');
    await this.adopt(res, 'No se pudo vincular con Lantify POS.');
    return this.getStatus();
  }

  /** Linked with the Lantify account Proyecta is signed in with: no code needed (v3.5). */
  async linkWithAccount(licenseToken: string | null): Promise<CloudRequestStatus> {
    if (!licenseToken) throw new Error('Entra con tu cuenta de Lantify para vincular sin código.');
    let res: MusicHttpResponse;
    try {
      res = await this.deps.http(`${this.apiBase}/v1/music/link-license`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${licenseToken}` },
        body: '{}'
      });
    } catch {
      throw new Error('No hay conexión a internet. Revisa la red e intenta de nuevo.');
    }
    await this.adopt(res, 'No se pudo vincular con Lantify POS.');
    return this.getStatus();
  }

  /** Stops using the venue (the relay forgets it; printed QR codes stop working). */
  async unregister(): Promise<CloudRequestStatus> {
    const stored = this.stored;
    this.disconnect();
    this.stored = null;
    this.deps.settings.setSetting(SETTING_CLOUD, null);
    this.connection = 'unregistered';
    this.chat = [];
    this.qrSvg = null;
    this.qrPng = null;
    this.error = null;
    this.emit();
    if (stored) {
      try {
        await this.deps.http(`${this.apiBase}/v1/music/venues/${stored.venueId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${stored.hostSecret}` }
        });
      } catch {
        // offline: the venue simply stays unused on the relay
      }
    }
    return this.getStatus();
  }

  private async post(path: string, body: Record<string, unknown>): Promise<MusicHttpResponse> {
    try {
      return await this.deps.http(`${this.apiBase}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body)
      });
    } catch {
      throw new Error('No hay conexión a internet. Revisa la red e intenta de nuevo.');
    }
  }

  private async adopt(res: MusicHttpResponse, fallback: string): Promise<void> {
    if (res.status < 200 || res.status >= 300) {
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      throw new Error(typeof body?.error === 'string' ? body.error : fallback);
    }
    const parsed = VenueSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new Error(fallback);
    this.disconnect();
    this.stored = { ...parsed.data, business: parsed.data.business ?? null, googleReview: parsed.data.googleReview ?? null };
    this.deps.settings.setSetting(SETTING_CLOUD, this.stored);
    this.chat = [];
    this.error = null;
    this.connection = 'offline';
    await this.refreshQr();
    this.emit();
    if (this.wanted) this.connect();
  }

  // ---------------------------------------------------------------- connection

  /** Keep connected while the request mode is "cloud". */
  setActive(active: boolean): void {
    this.wanted = active;
    if (active) {
      void this.refreshQr().then(() => this.emit());
      this.connect();
    } else {
      this.disconnect();
      this.emit();
    }
  }

  private connect(): void {
    if (!this.stored || this.socket || !this.wanted) return;
    this.cancelRetry();
    const venueId = this.stored.venueId;
    const url = `${this.apiBase.replace(/^http/, 'ws')}/v1/music/${venueId}/host`;
    this.connection = 'connecting';
    this.emit();
    let socket: HostSocket;
    try {
      socket = this.deps.openSocket(url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.onopen = () => {
      const caps = this.advertisedCaps();
      this.sendRaw({
        t: 'auth',
        secret: this.stored?.hostSecret ?? '',
        v: MUSIC_PROTOCOL,
        app: `proyecta/${this.deps.appVersion ?? 'dev'}`,
        ...(caps.length > 0 ? { caps } : {})
      });
    };
    socket.onmessage = (ev) => void this.onFrame(ev.data);
    socket.onerror = () => undefined; // onclose follows
    socket.onclose = (ev) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.acceptedCaps = [];
      this.stopPing();
      this.stopQueueTimers();
      if (ev.code === 4003) {
        // secret rotated elsewhere or venue deleted: needs a new link / registration
        this.stored = null;
        this.deps.settings.setSetting(SETTING_CLOUD, null);
        this.connection = 'revoked';
        this.error = 'Lantify desconectó este Proyecta. Vuelve a activarlo o a vincularlo.';
        this.qrSvg = null;
        this.qrPng = null;
        this.emit();
        return;
      }
      if (ev.code === 4001) {
        this.connection = 'offline';
        this.error = 'Otro computador con este mismo Proyecta tomó los pedidos.';
        this.emit();
        return;
      }
      this.scheduleReconnect();
    };
  }

  private disconnect(): void {
    this.cancelRetry();
    this.stopPing();
    this.stopQueueTimers();
    this.acceptedCaps = [];
    const s = this.socket;
    this.socket = null;
    if (s) {
      try {
        s.close(1000, 'bye');
      } catch {
        // already closed
      }
    }
    if (this.stored && this.connection !== 'revoked') this.connection = 'offline';
  }

  private scheduleReconnect(): void {
    this.failures += 1;
    this.connection = 'offline';
    this.emit();
    if (!this.wanted || !this.stored) return;
    this.cancelRetry();
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = null;
      this.connect();
    }, reconnectDelayMs(this.failures));
  }

  private cancelRetry(): void {
    if (this.retryTimer !== null) this.clearTimer(this.retryTimer);
    this.retryTimer = null;
  }

  private startPing(): void {
    this.stopPing();
    const tick = (): void => {
      this.sendRaw({ t: 'ping' });
      this.pingTimer = this.setTimer(tick, PING_MS);
    };
    this.pingTimer = this.setTimer(tick, PING_MS);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) this.clearTimer(this.pingTimer);
    this.pingTimer = null;
  }

  private startQueueTimers(): void {
    this.stopQueueTimers();
    const tick = (): void => {
      this.sendQueueFrame();
      this.queueIntervalTimer = this.setTimer(tick, QUEUE_INTERVAL_MS);
    };
    this.queueIntervalTimer = this.setTimer(tick, QUEUE_INTERVAL_MS);
  }

  private stopQueueTimers(): void {
    if (this.queueDebounceTimer !== null) this.clearTimer(this.queueDebounceTimer);
    this.queueDebounceTimer = null;
    if (this.queueIntervalTimer !== null) this.clearTimer(this.queueIntervalTimer);
    this.queueIntervalTimer = null;
  }

  private sendQueueFrame(): void {
    if (!this.lastQueue || !this.socket || this.socket.readyState !== 1) return;
    const nowMs = this.now();
    const elapsedMs = this.lastQueue.paused ? 0 : Math.max(0, nowMs - this.lastQueueReceivedAt);
    const nowPlaying = this.lastQueue.nowPlaying
      ? {
          ...this.lastQueue.nowPlaying,
          positionMs:
            this.lastQueue.nowPlaying.durationMs > 0
              ? Math.min(this.lastQueue.nowPlaying.durationMs, Math.round(this.lastQueue.nowPlaying.positionMs + elapsedMs))
              : Math.round(this.lastQueue.nowPlaying.positionMs + elapsedMs)
        }
      : null;
    this.sendRaw({
      t: 'queue',
      ...this.lastQueue,
      nowPlaying,
      at: nowMs
    });
  }

  /** Updates the latest cloud queue snapshot and pushes it debounced (250 ms) while online. */
  reportQueueState(snapshot: CloudQueueSnapshot): void {
    this.lastQueue = snapshot;
    this.lastQueueReceivedAt = this.now();
    this.knownQueueVersion = snapshot.version;
    if (!this.socket || this.socket.readyState !== 1) return;
    if (this.queueDebounceTimer !== null) this.clearTimer(this.queueDebounceTimer);
    this.queueDebounceTimer = this.setTimer(() => {
      this.queueDebounceTimer = null;
      this.sendQueueFrame();
    }, QUEUE_DEBOUNCE_MS);
  }

  private sendRaw(frame: Record<string, unknown>): void {
    const s = this.socket;
    if (!s || s.readyState !== 1) return;
    try {
      s.send(JSON.stringify(frame));
    } catch {
      // the close handler reconnects
    }
  }

  private async onFrame(data: unknown): Promise<void> {
    if (typeof data !== 'string' || data.length > 900_000) return;
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    switch (frame.t) {
      case 'ready': {
        this.failures = 0;
        this.connection = 'online';
        this.error = null;
        this.acceptedCaps = Array.isArray(frame.caps)
          ? frame.caps.filter((c): c is string => typeof c === 'string')
          : [];
        const list = Array.isArray(frame.chat) ? frame.chat.slice(-MAX_CHAT) : [];
        const parsed = list.flatMap((m) => {
          const p = ChatSchema.safeParse(m);
          return p.success ? [p.data] : [];
        });
        this.applyChat([...this.chat, ...parsed]);
        if (this.stored && 'googleReview' in frame) {
          if (frame.googleReview === null) {
            this.stored = { ...this.stored, googleReview: null };
            this.deps.settings.setSetting(SETTING_CLOUD, this.stored);
          } else {
            const parsedReview = googleReviewSchema.safeParse(frame.googleReview);
            if (parsedReview.success) {
              const validUrl = parseGoogleReviewUrl(parsedReview.data.url);
              this.stored = {
                ...this.stored,
                googleReview: validUrl ? { ...parsedReview.data, url: validUrl, source: 'ecosystem' } : null
              };
              this.deps.settings.setSetting(SETTING_CLOUD, this.stored);
            }
          }
        }
        this.startPing();
        this.startQueueTimers();
        this.lastSentInfoJson = '';
        this.sendInfo();
        this.sendQueueFrame();
        this.pushOpenViews();
        if (frame.autopilot) this.deps.hub.setAutopilot(frame.autopilot);
        this.lastDesk = '';
        this.sendDesk();
        this.emit();
        return;
      }
      case 'autopilot':
        this.deps.hub.setAutopilot(frame.rules);
        return;
      case 'decide': {
        const id = typeof frame.id === 'string' ? frame.id.slice(0, 64) : '';
        const action = frame.action === 'approve' || frame.action === 'reject' ? frame.action : null;
        if (!id || !action) return;
        const by = typeof frame.by === 'string' ? frame.by.replace(/\s+/g, ' ').trim().slice(0, 40) : 'Caja';
        await this.deps.hub.remoteDecide('cloud', id, action, by);
        return;
      }
      case 'req':
        return this.onGuestRequest(frame);
      case 'react': {
        this.deps.gateway.react(typeof frame.client === 'string' ? frame.client.slice(0, 64) : null, { id: frame.id });
        return;
      }
      case 'vote': {
        this.deps.gateway.vote(typeof frame.client === 'string' ? frame.client.slice(0, 64) : null, { kind: frame.kind, value: frame.value });
        return;
      }
      case 'chat': {
        const p = ChatSchema.safeParse(frame.msg);
        if (!p.success || this.chat.some((m) => m.id === p.data.id)) return;
        this.applyChat([...this.chat, p.data]);
        this.emit();
        return;
      }
      case 'chatreset': {
        if (!ChatResetFrameSchema.safeParse(frame).success) return;
        this.deps.chatHistory?.clearActiveSession('manual', this.now());
        this.chat = [];
        this.emit();
        return;
      }
      case 'ctl': {
        await this.onCtlFrame(frame);
        return;
      }
      case 'promos': {
        if (this.deps.flyers && Array.isArray(frame.items)) {
          void this.deps.flyers.replaceItems(frame.items);
        }
        return;
      }
      default:
        return;
    }
  }

  private async onCtlFrame(frame: Record<string, unknown>): Promise<void> {
    const nowMs = this.now();
    const rawId = typeof frame.id === 'string' ? frame.id.trim().slice(0, 120) : '';
    if (rawId) {
      const cached = this.ctlDedupe.get(rawId, nowMs);
      if (cached) {
        this.sendRaw({ t: 'ctlres', ...cached });
        return;
      }
      const inflight = this.ctlInFlight.get(rawId);
      if (inflight) {
        const res = await inflight;
        if (res) this.sendRaw({ t: 'ctlres', ...res });
        return;
      }
    }

    if (this.deps.hub.getDesk().remoteLock) {
      if (!rawId) return;
      const res: CtlResult = {
        id: rawId,
        status: 'rejected',
        error: 'DJ_LOCKED',
        queueVersion: this.currentQueueVersion()
      };
      this.ctlDedupe.set(rawId, res, nowMs);
      this.sendRaw({ t: 'ctlres', ...res });
      return;
    }

    const parsed = parseCtlFrame(frame);
    if (!parsed.ok) {
      if (!parsed.id) return;
      const res: CtlResult = {
        id: parsed.id,
        status: 'rejected',
        error: parsed.error,
        queueVersion: this.currentQueueVersion()
      };
      this.ctlDedupe.set(parsed.id, res, nowMs);
      this.sendRaw({ t: 'ctlres', ...res });
      return;
    }

    const cmd = parsed.command;
    if (!this.deps.onCtl) {
      const res: CtlResult = {
        id: cmd.id,
        status: 'rejected',
        error: 'UNSUPPORTED',
        queueVersion: this.currentQueueVersion()
      };
      this.ctlDedupe.set(cmd.id, res, nowMs);
      this.sendRaw({ t: 'ctlres', ...res });
      return;
    }

    const resolvedTrack =
      cmd.action === 'play' || cmd.action === 'enqueue'
        ? this.deps.gateway.lookupServedTrack(cmd.trackId)
        : null;

    const runPromise = (async (): Promise<CtlResult | null> => {
      try {
        const out = await this.deps.onCtl!(cmd, resolvedTrack);
        if (!out) return null;
        this.knownQueueVersion = out.queueVersion;
        return {
          id: cmd.id,
          status: out.status,
          ...(out.error ? { error: out.error } : {}),
          queueVersion: out.queueVersion
        };
      } catch {
        return null;
      }
    })();
    this.ctlInFlight.set(cmd.id, runPromise);
    let res: CtlResult | null;
    try {
      res = await runPromise;
    } finally {
      this.ctlInFlight.delete(cmd.id);
    }
    if (!res) return;
    this.ctlDedupe.set(cmd.id, res, this.now());
    this.sendRaw({ t: 'ctlres', ...res });
  }

  private async onGuestRequest(frame: Record<string, unknown>): Promise<void> {
    const rid = typeof frame.rid === 'string' ? frame.rid.slice(0, 80) : null;
    if (!rid) return;
    const gateway = this.deps.gateway;
    const reply =
      frame.op === 'search'
        ? await gateway.search(frame.q)
        : frame.op === 'request'
          ? await gateway.request('cloud', frame.body, typeof frame.clientKey === 'string' ? frame.clientKey : 'unknown')
          : frame.op === 'cancel'
            ? gateway.cancel(
                'cloud',
                typeof frame.id === 'string' ? frame.id.slice(0, 64) : '',
                typeof frame.clientKey === 'string' ? frame.clientKey : 'unknown'
              )
            : { status: 400, body: { error: 'Operación desconocida' } };
    this.sendRaw({ t: 'res', rid, status: reply.status, body: reply.body });
  }

  /** Venue name, song on air and the next one for the page (on connect, song, queue, moment, limits and name changes). */
  private sendInfo(): void {
    const info = this.deps.gateway.info('cloud');
    const serialized = JSON.stringify(info);
    if (serialized === this.lastSentInfoJson) return;
    this.lastSentInfoJson = serialized;
    this.sendRaw({ t: 'info', info });
  }

  /** After a reconnection, the relay's cache gets the latest state of open requests. */
  private pushOpenViews(): void {
    for (const r of this.deps.hub.getRequests()) {
      if (r.origin !== 'cloud') continue;
      const view = this.deps.hub.view('cloud', r.externalId);
      if (view) this.sendRaw({ t: 'view', view: this.deps.gateway.withTurn('cloud', r.externalId, view) });
    }
  }

  // ---------------------------------------------------------------- the booth

  /** What the POS sees of the booth; sent only when it changes and only when linked. */
  private sendDesk(): void {
    if (!this.stored?.business || this.connection !== 'online') return;
    const desk = this.deps.hub.getDesk();
    const pending = desk.djPresent
      ? []
      : this.deps.hub
          .getRequests()
          .filter((r) => r.origin === 'cloud' && r.state === 'pending' && !r.approvedBy)
          .slice(-DESK_PENDING)
          .map((r) => {
            const t = r.candidates[r.candidateIndex] ?? r.candidates[0];
            return {
              id: r.externalId,
              title: t?.title ?? r.query,
              artist: t ? (t.artists?.[0] ?? t.channel) : undefined,
              table: r.table || undefined,
              guest: r.guest || undefined,
              thumbnailUrl: t?.thumbnailUrl,
              at: r.createdAt
            };
          });
    const payload = JSON.stringify({ djPresent: desk.djPresent, pending });
    if (payload === this.lastDesk) return;
    this.lastDesk = payload;
    this.sendRaw({ t: 'desk', desk: { djPresent: desk.djPresent, pending } });
  }

  /** A song failed to load or was skipped: the POS hears about it only when no DJ is in the booth. */
  sendAlert(kind: 'load_failed' | 'skipped' | 'info', rawText: string): void {
    if (this.deps.hub.getDesk().djPresent || !this.posLinked()) return;
    const text = rawText.replace(/\s+/g, ' ').trim().slice(0, 200);
    if (text) this.sendRaw({ t: 'alert', alert: { kind, text } });
  }

  // ---------------------------------------------------------------- chat

  private applyChat(messages: ChatMessage[]): void {
    const filtered = this.deps.chatHistory ? this.deps.chatHistory.archiveAndFilter(messages) : messages;
    this.chat = filtered.slice(-MAX_CHAT);
  }

  sendChat(rawText: string): ChatMessage[] {
    const text = rawText.replace(/\s+/g, ' ').trim().slice(0, MAX_CHAT_TEXT);
    if (!text) throw new Error('Escribe un mensaje');
    if (!this.stored?.business) throw new Error('El chat funciona cuando Proyecta está vinculado a Lantify POS.');
    if (this.connection !== 'online') throw new Error('Sin conexión con Lantify: el mensaje no se envió.');
    this.sendRaw({ t: 'chat', text });
    // The relay does not echo the DJ's own messages; the next "ready" brings the stored copy.
    const venueName = this.deps.hub.getPageSettings().venueName;
    const msg: ChatMessage = {
      id: `dj-${Date.now()}-${this.chat.length}`,
      from: 'dj' as const,
      author: venueName || 'DJ',
      text,
      at: new Date().toISOString()
    };
    this.applyChat([...this.chat, msg]);
    this.emit();
    return this.getChat();
  }

  clearChat(reason: ChatClearReason = 'manual', nowMs?: number): ChatMessage[] {
    this.deps.chatHistory?.clearActiveSession(reason, nowMs);
    this.chat = [];
    this.emit();
    return this.getChat();
  }

  /** v1.2 DJ clears the active chat in booth and sends `{ t:'chatreset' }` to the cloud once while keeping local archive. */
  resetChat(nowMs?: number): ChatMessage[] {
    this.deps.chatHistory?.clearActiveSession('manual', nowMs ?? this.now());
    this.chat = [];
    this.sendRaw({ t: 'chatreset' });
    this.emit();
    return this.getChat();
  }

  checkDayRollover(nowMs?: number): boolean {
    if (!this.deps.chatHistory) return false;
    if (this.chat.length === 0) {
      this.deps.chatHistory.getCutoffMs(nowMs);
      return false;
    }
    const prevIds = this.chat.map((m) => m.id).join('\0');
    const filtered = this.deps.chatHistory.filterActive(this.chat, nowMs).slice(-MAX_CHAT);
    const nextIds = filtered.map((m) => m.id).join('\0');
    if (prevIds === nextIds) return false;
    this.chat = filtered;
    this.emit();
    return true;
  }

  // ---------------------------------------------------------------- RequestConnector

  reportStatus(externalId: string, _update: RequestStatusUpdate): void {
    // The hub already holds the new state; the relay caches what the phone will read.
    const view = this.deps.hub.view('cloud', externalId);
    if (view) this.sendRaw({ t: 'view', view: this.deps.gateway.withTurn('cloud', externalId, view) });
  }

  reportNowPlaying(_np: NowPlayingInfo): void {
    this.sendInfo();
  }

  reportUpNext(_next: UpNextInfo | null): void {
    this.sendInfo();
  }

  private async refreshQr(): Promise<void> {
    const url = this.guestUrl();
    if (!url) {
      this.qrSvg = null;
      this.qrPng = null;
      return;
    }
    if (this.qrSvg) return; // the venue URL never changes
    const images = await qrImages(url);
    this.qrSvg = images.svg;
    this.qrPng = images.png;
  }

  dispose(): void {
    this.wanted = false;
    this.disconnect();
  }

  private emit(): void {
    this.deps.onChange?.();
  }
}
