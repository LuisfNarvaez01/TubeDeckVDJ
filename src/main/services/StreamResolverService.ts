import { execFile } from 'child_process';
import { promisify } from 'util';
import type { ResolvedStream, VideoQualityTier } from '../../shared/types';
import type { YtDlpBinaryManager } from './YtDlpBinaryManager';
import { BOT_CHECK_CODE, isBotCheckError } from './YouTubeAuthService';

const execFileAsync = promisify(execFile);

const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const CACHE_LIMIT = 100;
const EXPIRY_SAFETY_MS = 60_000;
const DEFAULT_TTL_MS = 5 * 3600 * 1000;
/** Saved URLs are dropped this long before their real `expire=`, so a restart never serves a dying link. */
export const PERSIST_MARGIN_MS = 10 * 60_000;
const WARM_CONCURRENCY = 2;
const WARM_QUEUE_LIMIT = 8;

export type ResolveSource = 'cache' | 'sqlite' | 'yt-dlp' | 'innertube';

/** Where resolved URLs survive a restart (SQLite in the app). */
export interface ResolvedStreamStore {
  load(videoId: string): ResolvedStream | null;
  save(entry: ResolvedStream): void;
}

export interface StreamResolverOptions {
  store?: ResolvedStreamStore;
  /** Called once per resolve with how long it took and where the answer came from. */
  onTiming?: (videoId: string, ms: number, source: ResolveSource) => void;
}

export interface YtDlpFormat {
  format_id?: string;
  ext?: string;
  height?: number;
  width?: number;
  fps?: number;
  vcodec?: string;
  acodec?: string;
  tbr?: number;
  abr?: number;
  url?: string;
  protocol?: string;
}

export interface YtDlpInfoJson {
  formats?: YtDlpFormat[];
  is_live?: boolean;
}

export type YtDlpRunner = (videoId: string) => Promise<YtDlpInfoJson>;
export type InnertubeFallbackResolver = (videoId: string) => Promise<ResolvedStream>;

function extractExpireMs(urls: Array<string | undefined>): number {
  const expirations: number[] = [];
  for (const rawUrl of urls) {
    if (!rawUrl) continue;
    try {
      const u = new URL(rawUrl);
      const exp = u.searchParams.get('expire');
      if (exp) {
        const sec = Number(exp);
        if (Number.isFinite(sec) && sec > 0) {
          expirations.push(sec * 1000);
        }
      }
    } catch {
      // ignore invalid URL parse
    }
  }
  return expirations.length > 0 ? Math.min(...expirations) : Date.now() + DEFAULT_TTL_MS;
}

function isHttpProtocol(fmt: YtDlpFormat): boolean {
  if (!fmt.url || !fmt.url.startsWith('http')) return false;
  if (fmt.protocol && (fmt.protocol.includes('m3u8') || fmt.protocol.includes('dash'))) {
    return false;
  }
  return true;
}

function formatMime(fmt: YtDlpFormat, kind: 'muxed' | 'video' | 'audio'): string {
  const ext = fmt.ext?.toLowerCase();
  if (kind === 'audio') {
    return ext === 'webm' || ext === 'opus' ? 'audio/webm' : 'audio/mp4';
  }
  return ext === 'webm' ? 'video/webm' : 'video/mp4';
}

function codecScore(vcodec?: string): number {
  const vc = (vcodec ?? '').toLowerCase();
  if (vc.startsWith('avc1') || vc.includes('h264')) return 3; // hardware-decoded H.264 everywhere
  if (vc.startsWith('vp9') || vc.includes('vp09')) return 2;
  return 1; // av01 / others (heavier CPU if no hardware AV1)
}

function compareVideoFormats(a: YtDlpFormat, b: YtDlpFormat): number {
  const codecDiff = codecScore(b.vcodec) - codecScore(a.vcodec);
  if (codecDiff !== 0) return codecDiff;
  const hDiff = (b.height ?? 0) - (a.height ?? 0);
  if (hDiff !== 0) return hDiff;
  const aFps = (a.fps ?? 30) <= 30 ? 1 : 0;
  const bFps = (b.fps ?? 30) <= 30 ? 1 : 0;
  if (aFps !== bFps) return bFps - aFps;
  const aMp4 = a.ext === 'mp4' ? 1 : 0;
  const bMp4 = b.ext === 'mp4' ? 1 : 0;
  if (aMp4 !== bMp4) return bMp4 - aMp4;
  return (b.tbr ?? 0) - (a.tbr ?? 0);
}

const TIER_RANGES: Array<{ tier: VideoQualityTier; minH: number; maxH: number }> = [
  { tier: '1080p', minH: 900, maxH: 1080 },
  { tier: '720p', minH: 600, maxH: 899 },
  { tier: '480p', minH: 420, maxH: 599 },
  { tier: '360p', minH: 240, maxH: 419 }
];

function selectBestFormats(videoId: string, info: YtDlpInfoJson): ResolvedStream {
  if (info.is_live) {
    throw new Error('Livestreams cannot be mixed in Proyecta');
  }

  const formats = (info.formats ?? []).filter(isHttpProtocol);

  const muxedCandidates = formats
    .filter(
      (f) =>
        f.vcodec &&
        f.vcodec !== 'none' &&
        f.acodec &&
        f.acodec !== 'none' &&
        (f.height ?? 0) <= 1080 &&
        (f.fps ?? 30) <= 60
    )
    .sort((a, b) => {
      const aMp4 = a.ext === 'mp4' ? 1 : 0;
      const bMp4 = b.ext === 'mp4' ? 1 : 0;
      if (aMp4 !== bMp4) return bMp4 - aMp4;
      const hDiff = (b.height ?? 0) - (a.height ?? 0);
      if (hDiff !== 0) return hDiff;
      return (b.tbr ?? 0) - (a.tbr ?? 0);
    });

  const videoCandidates = formats
    .filter(
      (f) =>
        f.vcodec &&
        f.vcodec !== 'none' &&
        (!f.acodec || f.acodec === 'none') &&
        (f.height ?? 0) <= 1080 &&
        (f.fps ?? 30) <= 60
    )
    .sort(compareVideoFormats);

  const audioCandidates = formats
    .filter((f) => f.acodec && f.acodec !== 'none' && (!f.vcodec || f.vcodec === 'none'))
    .sort((a, b) => {
      const aM4a = a.ext === 'm4a' || a.ext === 'mp4' ? 1 : 0;
      const bM4a = b.ext === 'm4a' || b.ext === 'mp4' ? 1 : 0;
      if (aM4a !== bM4a) return bM4a - aM4a;
      return (b.abr ?? b.tbr ?? 0) - (a.abr ?? a.tbr ?? 0);
    });

  // Prefer high-quality muxed MP4 (>= 480p) only when multi-tier DASH variants aren't present
  if (
    muxedCandidates.length > 0 &&
    (muxedCandidates[0].height ?? 0) >= 480 &&
    (videoCandidates.length === 0 || audioCandidates.length === 0)
  ) {
    const chosen = muxedCandidates[0];
    return {
      videoId,
      mode: 'muxed',
      muxedUrl: chosen.url!,
      expiresAtMs: extractExpireMs([chosen.url]),
      mimeTypes: { muxed: formatMime(chosen, 'muxed') }
    };
  }

  if (videoCandidates.length > 0 && audioCandidates.length > 0) {
    const videoVariants: ResolvedStream['videoVariants'] = {};
    for (const { tier, minH, maxH } of TIER_RANGES) {
      const match = videoCandidates.find((f) => {
        const h = f.height ?? 0;
        return h >= minH && h <= maxH;
      });
      if (match?.url) {
        videoVariants[tier] = { url: match.url, mimeType: formatMime(match, 'video') };
      }
    }

    // Default to 720p H.264 for rock-solid smooth playback without buffering stalls
    const primaryVideo =
      videoCandidates.find((f) => (f.height ?? 0) >= 600 && (f.height ?? 0) <= 899) ??
      videoCandidates.find((f) => (f.height ?? 0) >= 420 && (f.height ?? 0) <= 599) ??
      videoCandidates[0];
    const primaryAudio = audioCandidates[0];
    const muxedFallback = muxedCandidates[0]?.url ? muxedCandidates[0] : undefined;

    const allUrls = [
      primaryVideo.url,
      primaryAudio.url,
      muxedFallback?.url,
      ...Object.values(videoVariants).map((v) => v.url)
    ];

    return {
      videoId,
      mode: 'dash-split',
      ...(muxedFallback?.url ? { muxedUrl: muxedFallback.url } : {}),
      videoUrl: primaryVideo.url!,
      audioUrl: primaryAudio.url!,
      videoVariants,
      expiresAtMs: extractExpireMs(allUrls),
      mimeTypes: {
        video: formatMime(primaryVideo, 'video'),
        audio: formatMime(primaryAudio, 'audio'),
        ...(muxedFallback?.url ? { muxed: formatMime(muxedFallback, 'muxed') } : {})
      }
    };
  }

  if (muxedCandidates.length > 0) {
    const chosen = muxedCandidates[0];
    return {
      videoId,
      mode: 'muxed',
      muxedUrl: chosen.url!,
      expiresAtMs: extractExpireMs([chosen.url]),
      mimeTypes: { muxed: formatMime(chosen, 'muxed') }
    };
  }

  throw new Error(`No compatible streaming formats found for ${videoId}`);
}

export interface YtDlpRunnerOptions {
  /** cookies.txt from the optional YouTube sign-in, used only when present. */
  getCookieFile?: () => string | null;
  /**
   * Executable that can run as Node (Electron with ELECTRON_RUN_AS_NODE=1). yt-dlp needs a
   * JavaScript runtime to solve YouTube's player challenges; this avoids shipping Deno.
   */
  nodeRuntimePath?: string;
}

export function buildYtDlpArgs(videoId: string, opts: { cookieFile?: string | null; nodeRuntimePath?: string } = {}): string[] {
  const args = ['-J', '--no-playlist', '--no-warnings'];
  if (opts.nodeRuntimePath) args.push('--js-runtimes', `node:${opts.nodeRuntimePath}`);
  if (opts.cookieFile) args.push('--cookies', opts.cookieFile);
  args.push(`https://www.youtube.com/watch?v=${videoId}`);
  return args;
}

export const YTDLP_TIMEOUT_MS = 60_000;

/** A readable reason instead of "Command failed: <long command line>". */
export function describeYtDlpFailure(err: unknown): Error {
  const e = err as { killed?: boolean; signal?: string | null; stderr?: unknown; code?: unknown; message?: string };
  if (e && (e.killed || e.signal === 'SIGTERM')) {
    return new Error(`yt-dlp tardó más de ${YTDLP_TIMEOUT_MS / 1000} s (conexión lenta o YouTube no respondió)`);
  }
  const stderr = typeof e?.stderr === 'string' ? e.stderr.trim() : '';
  const lines = stderr.split(/\r?\n/).filter(Boolean);
  const lastError = lines.filter((l) => /ERROR/i.test(l)).pop() ?? lines.pop() ?? '';
  if (lastError) return new Error(`yt-dlp: ${lastError.slice(0, 400)}`);
  return new Error(`yt-dlp terminó sin respuesta (código ${String(e?.code ?? '?')})`);
}

export function createDefaultYtDlpRunner(
  binaryManager: YtDlpBinaryManager,
  options: YtDlpRunnerOptions = {}
): YtDlpRunner {
  return async (videoId: string): Promise<YtDlpInfoJson> => {
    const binPath = await binaryManager.ensureInstalled();
    const args = buildYtDlpArgs(videoId, {
      cookieFile: options.getCookieFile?.() ?? null,
      nodeRuntimePath: options.nodeRuntimePath
    });
    const env = options.nodeRuntimePath ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env;
    // YouTube's player challenge (solved in Node) plus several API calls can take 30 s or more on
    // a slow venue connection; 25 s used to kill resolves that were about to succeed.
    try {
      const { stdout } = await execFileAsync(binPath, args, {
        timeout: YTDLP_TIMEOUT_MS,
        maxBuffer: 12 * 1024 * 1024,
        env,
        windowsHide: true
      });
      return JSON.parse(stdout) as YtDlpInfoJson;
    } catch (err) {
      throw describeYtDlpFailure(err);
    }
  };
}

export async function defaultInnertubeFallback(videoId: string): Promise<ResolvedStream> {
  const { Innertube, Log } = await import('youtubei.js');
  Log.setLevel(Log.Level.NONE);
  const yt = await Innertube.create();
  const info = await yt.getBasicInfo(videoId);
  const streaming = info.streaming_data;
  if (!streaming) {
    throw new Error(`No Innertube streaming data for ${videoId}`);
  }

  const muxed = streaming.formats?.find((f) => f.has_audio && f.has_video && (f.height ?? 0) <= 1080);
  if (muxed) {
    const url = await muxed.decipher(yt.session.player);
    return {
      videoId,
      mode: 'muxed',
      muxedUrl: url,
      expiresAtMs: extractExpireMs([url]),
      mimeTypes: { muxed: 'video/mp4' }
    };
  }

  const videoFmt =
    streaming.adaptive_formats?.find(
      (f) => f.has_video && !f.has_audio && (f.height ?? 0) <= 720 && (f.height ?? 0) >= 360
    ) ??
    streaming.adaptive_formats?.find(
      (f) => f.has_video && !f.has_audio && (f.height ?? 0) <= 1080
    );
  const audioFmt = streaming.adaptive_formats?.find((f) => f.has_audio && !f.has_video);
  if (videoFmt && audioFmt) {
    const [videoUrl, audioUrl] = await Promise.all([
      videoFmt.decipher(yt.session.player),
      audioFmt.decipher(yt.session.player)
    ]);
    return {
      videoId,
      mode: 'dash-split',
      videoUrl,
      audioUrl,
      videoVariants: { '720p': { url: videoUrl, mimeType: 'video/mp4' } },
      expiresAtMs: extractExpireMs([videoUrl, audioUrl]),
      mimeTypes: { video: 'video/mp4', audio: 'audio/mp4' }
    };
  }

  throw new Error(`No Innertube fallback streams available for ${videoId}`);
}

export class StreamResolverService {
  private readonly runner: YtDlpRunner;
  private readonly fallbackResolver: InnertubeFallbackResolver;
  private readonly cache = new Map<string, ResolvedStream>();
  private readonly inFlight = new Map<string, Promise<ResolvedStream>>();
  private readonly options: StreamResolverOptions;
  private warmQueue: string[] = [];
  private warmRunning = 0;

  constructor(
    runner: YtDlpRunner,
    fallbackResolver: InnertubeFallbackResolver = defaultInnertubeFallback,
    options: StreamResolverOptions = {}
  ) {
    this.runner = runner;
    this.fallbackResolver = fallbackResolver;
    this.options = options;
  }

  /**
   * Resolves songs in the background, at most WARM_CONCURRENCY at a time and in the given order
   * (the queue order). `replace` swaps the waiting list for this one (the queue changed);
   * `front` puts the ids ahead of it (the DJ is looking at a search result).
   */
  warm(videoIds: string[], mode: 'replace' | 'front' = 'replace'): void {
    const valid = videoIds.filter((id) => VIDEO_ID_REGEX.test(id)).slice(0, WARM_QUEUE_LIMIT);
    this.warmQueue =
      mode === 'front'
        ? [...valid, ...this.warmQueue.filter((id) => !valid.includes(id))].slice(0, WARM_QUEUE_LIMIT)
        : valid;
    this.pumpWarm();
  }

  private pumpWarm(): void {
    while (this.warmRunning < WARM_CONCURRENCY && this.warmQueue.length > 0) {
      const id = this.warmQueue.shift()!;
      this.warmRunning += 1;
      void this.resolve(id)
        .catch(() => {})
        .finally(() => {
          this.warmRunning -= 1;
          this.pumpWarm();
        });
    }
  }

  async resolve(videoId: string): Promise<ResolvedStream> {
    if (!VIDEO_ID_REGEX.test(videoId)) {
      throw new Error(`Invalid videoId: ${videoId}`);
    }

    const startedAt = Date.now();
    const cached = this.cache.get(videoId);
    if (cached && Date.now() < cached.expiresAtMs - EXPIRY_SAFETY_MS) {
      this.cache.delete(videoId);
      this.cache.set(videoId, cached);
      this.options.onTiming?.(videoId, Date.now() - startedAt, 'cache');
      return cached;
    }

    const stored = this.loadStored(videoId);
    if (stored) {
      this.putCache(videoId, stored);
      this.options.onTiming?.(videoId, Date.now() - startedAt, 'sqlite');
      return stored;
    }

    return this.resolveFresh(videoId);
  }

  private loadStored(videoId: string): ResolvedStream | null {
    try {
      const entry = this.options.store?.load(videoId) ?? null;
      return entry && Date.now() < entry.expiresAtMs - PERSIST_MARGIN_MS ? entry : null;
    } catch {
      return null;
    }
  }

  private persist(entry: ResolvedStream): void {
    if (Date.now() >= entry.expiresAtMs - PERSIST_MARGIN_MS) return;
    try {
      this.options.store?.save(entry);
    } catch {
      // the saved copy is only a speed-up
    }
  }

  async invalidateAndResolve(videoId: string): Promise<ResolvedStream> {
    if (!VIDEO_ID_REGEX.test(videoId)) {
      throw new Error(`Invalid videoId: ${videoId}`);
    }
    this.cache.delete(videoId);
    return this.resolveFresh(videoId);
  }

  clearCache(): void {
    this.cache.clear();
  }

  private async resolveFresh(videoId: string): Promise<ResolvedStream> {
    const existingFlight = this.inFlight.get(videoId);
    if (existingFlight) {
      return existingFlight;
    }

    const startedAt = Date.now();
    const promise = (async () => {
      try {
        const info = await this.runner(videoId);
        const resolved = selectBestFormats(videoId, info);
        this.putCache(videoId, resolved);
        this.persist(resolved);
        this.options.onTiming?.(videoId, Date.now() - startedAt, 'yt-dlp');
        return resolved;
      } catch (primaryErr) {
        try {
          const fallback = await this.fallbackResolver(videoId);
          this.putCache(videoId, fallback);
          this.persist(fallback);
          this.options.onTiming?.(videoId, Date.now() - startedAt, 'innertube');
          return fallback;
        } catch (fallbackErr) {
          const msgA = primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
          const msgB = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
          if (isBotCheckError(msgA) || isBotCheckError(msgB)) {
            throw new Error(
              `${BOT_CHECK_CODE}: YouTube pidió confirmar que no eres un robot y bloqueó la reproducción desde esta conexión.`
            );
          }
          throw new Error(`Failed to resolve stream for ${videoId}: ${msgA}; fallback: ${msgB}`);
        }
      }
    })().finally(() => {
      this.inFlight.delete(videoId);
    });

    this.inFlight.set(videoId, promise);
    return promise;
  }

  private putCache(videoId: string, entry: ResolvedStream): void {
    if (this.cache.has(videoId)) {
      this.cache.delete(videoId);
    } else if (this.cache.size >= CACHE_LIMIT) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(videoId, entry);
  }
}
