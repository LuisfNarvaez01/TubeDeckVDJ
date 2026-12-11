import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  CloudPromoItemSchema,
  type CloudPromoItem,
  type ResolvedCloudPromo
} from '../../shared/lantifyControl';
import type { SettingsStore } from './SongRequestsService';

const SETTING_CLOUD_FLYERS = 'requests.cloudFlyers';
export const MAX_CLOUD_FLYERS = 20;
export const MAX_FLYER_BYTES = 2 * 1024 * 1024;
export const MAX_FLYER_CACHE_BYTES = 50 * 1024 * 1024;

export interface FlyerDownloadResult {
  ok: boolean;
  contentType?: string | null;
  buffer?: Uint8Array;
}

export type FlyerFetcher = (url: string) => Promise<FlyerDownloadResult>;

export const ALLOWED_FLYER_CONTENT_TYPES = new Set([
  'application/octet-stream',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp'
]);

/**
 * Streams an HTTP response body cleanly and aborts immediately if it exceeds `maxBytes`
 * (even when Content-Length is missing or spoofed).
 */
export async function readBoundedResponseBody(
  res: Response,
  maxBytes: number,
  onExceed?: () => void
): Promise<Uint8Array | null> {
  const lenHeader = res.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > maxBytes) {
    void res.body?.cancel().catch(() => {});
    onExceed?.();
    return null;
  }
  if (!res.body) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      onExceed?.();
      return null;
    }
    return new Uint8Array(ab);
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        onExceed?.();
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

const defaultFetcher: FlyerFetcher = async (url) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      return { ok: false };
    }
    const contentType = res.headers.get('content-type');
    const ct = (contentType ?? '').split(';')[0].trim().toLowerCase();
    if (ct && !ALLOWED_FLYER_CONTENT_TYPES.has(ct)) {
      void res.body?.cancel().catch(() => {});
      return { ok: false };
    }
    const buffer = await readBoundedResponseBody(res, MAX_FLYER_BYTES, () => controller.abort());
    if (!buffer) return { ok: false };
    return { ok: true, contentType, buffer };
  } finally {
    clearTimeout(timeout);
  }
};

function parseHttpsUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function cacheKeyOfUrl(url: string): string {
  try {
    const pathname = new URL(url).pathname;
    const lastSeg = pathname.split('/').filter(Boolean).pop() ?? '';
    const cleanSeg = lastSeg.replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanSeg.length >= 16 && cleanSeg.length <= 80) {
      return cleanSeg;
    }
  } catch {
    // fallback below
  }
  return crypto.createHash('sha256').update(url).digest('hex');
}

function detectImageType(
  buf: Uint8Array,
  contentType?: string | null
): { mime: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' } | null {
  if (buf.length < 12 || buf.length > MAX_FLYER_BYTES) return null;
  const ct = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (ct && ct !== 'application/octet-stream' && !['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(ct)) {
    return null;
  }
  // JPEG magic: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: 'png' };
  }
  // WebP magic: RIFF .... WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

function mimeFromExt(fileName: string): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (fileName.endsWith('.jpg')) return 'image/jpeg';
  if (fileName.endsWith('.png')) return 'image/png';
  if (fileName.endsWith('.webp')) return 'image/webp';
  return null;
}

export interface CloudFlyersDeps {
  settings: SettingsStore;
  cacheDir: string;
  fetchBinary?: FlyerFetcher;
}

export class CloudFlyersService {
  private readonly fetchBinary: FlyerFetcher;
  private items: ResolvedCloudPromo[] = [];
  private readonly listeners: Array<(items: ResolvedCloudPromo[]) => void> = [];
  private replaceChain: Promise<ResolvedCloudPromo[]> = Promise.resolve([]);

  constructor(private readonly deps: CloudFlyersDeps) {
    this.fetchBinary = deps.fetchBinary ?? defaultFetcher;
    this.items = this.loadStoredItems().map((item) => ({
      ...item,
      imageDataUrl: this.readCachedDataUrl(item.imageUrl)
    }));
  }

  private loadStoredItems(): CloudPromoItem[] {
    const raw = this.deps.settings.getSetting<unknown>(SETTING_CLOUD_FLYERS, []);
    return this.parseList(raw);
  }

  private parseList(raw: unknown): CloudPromoItem[] {
    if (!Array.isArray(raw)) return [];
    const out: CloudPromoItem[] = [];
    for (const entry of raw) {
      const p = CloudPromoItemSchema.safeParse(entry);
      if (p.success) {
        out.push(p.data);
        if (out.length >= MAX_CLOUD_FLYERS) break;
      }
    }
    return out;
  }

  getItems(): ResolvedCloudPromo[] {
    return this.items.map((i) => ({ ...i, days: [...i.days] }));
  }

  onChange(listener: (items: ResolvedCloudPromo[]) => void): () => void {
    this.listeners.push(listener);
    return () => {
      const idx = this.listeners.indexOf(listener);
      if (idx >= 0) this.listeners.splice(idx, 1);
    };
  }

  private emit(): void {
    const snap = this.getItems();
    for (const l of this.listeners) l(snap);
  }

  async init(): Promise<ResolvedCloudPromo[]> {
    return this.replaceItems(this.loadStoredItems());
  }

  replaceItems(rawItems: unknown): Promise<ResolvedCloudPromo[]> {
    this.replaceChain = this.replaceChain
      .catch(() => [])
      .then(() => this.applyReplace(rawItems));
    return this.replaceChain;
  }

  private async applyReplace(rawItems: unknown): Promise<ResolvedCloudPromo[]> {
    const clean = this.parseList(rawItems);
    this.deps.settings.setSetting(SETTING_CLOUD_FLYERS, clean);

    const activeFileNames = new Set<string>();
    const resolved: ResolvedCloudPromo[] = [];

    for (const item of clean) {
      const imageUrl = parseHttpsUrl(item.imageUrl);
      if (!imageUrl) {
        resolved.push({ ...item, imageDataUrl: null });
        continue;
      }

      const cached = this.findCachedFile(imageUrl);
      if (cached) {
        activeFileNames.add(cached.fileName);
        resolved.push({ ...item, imageDataUrl: this.readCachedFile(cached.filePath, cached.mime) });
        continue;
      }

      const downloaded = await this.downloadAndCache(imageUrl);
      if (downloaded) {
        activeFileNames.add(downloaded.fileName);
        resolved.push({ ...item, imageDataUrl: downloaded.dataUrl });
      } else {
        resolved.push({ ...item, imageDataUrl: null });
      }
    }

    this.pruneCache(activeFileNames);
    this.items = resolved;
    this.emit();
    return this.getItems();
  }

  private findCachedFile(
    imageUrl: string | undefined
  ): { fileName: string; filePath: string; mime: 'image/jpeg' | 'image/png' | 'image/webp' } | null {
    const safeUrl = parseHttpsUrl(imageUrl);
    if (!safeUrl) return null;
    const key = cacheKeyOfUrl(safeUrl);
    for (const ext of ['jpg', 'png', 'webp'] as const) {
      const fileName = `${key}.${ext}`;
      const filePath = path.join(this.deps.cacheDir, fileName);
      if (fs.existsSync(filePath)) {
        const mime = mimeFromExt(fileName);
        if (mime) return { fileName, filePath, mime };
      }
    }
    return null;
  }

  private readCachedFile(
    filePath: string,
    mime: 'image/jpeg' | 'image/png' | 'image/webp'
  ): string | null {
    try {
      const buf = fs.readFileSync(filePath);
      if (buf.length === 0 || buf.length > MAX_FLYER_BYTES) return null;
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  }

  private readCachedDataUrl(imageUrl: string | undefined): string | null {
    const hit = this.findCachedFile(imageUrl);
    return hit ? this.readCachedFile(hit.filePath, hit.mime) : null;
  }

  private async downloadAndCache(
    imageUrl: string
  ): Promise<{ fileName: string; dataUrl: string } | null> {
    try {
      const res = await this.fetchBinary(imageUrl);
      if (!res.ok || !res.buffer) return null;
      const detected = detectImageType(res.buffer, res.contentType);
      if (!detected) return null;

      fs.mkdirSync(this.deps.cacheDir, { recursive: true });
      const fileName = `${cacheKeyOfUrl(imageUrl)}.${detected.ext}`;
      const filePath = path.join(this.deps.cacheDir, fileName);
      fs.writeFileSync(filePath, res.buffer);
      return {
        fileName,
        dataUrl: `data:${detected.mime};base64,${Buffer.from(res.buffer).toString('base64')}`
      };
    } catch {
      return null;
    }
  }

  private pruneCache(keepFileNames: Set<string>): void {
    try {
      if (!fs.existsSync(this.deps.cacheDir)) return;
      const entries = fs.readdirSync(this.deps.cacheDir);
      const retained: Array<{ filePath: string; size: number; mtimeMs: number }> = [];
      let totalBytes = 0;

      for (const name of entries) {
        const full = path.join(this.deps.cacheDir, name);
        let st: fs.Stats;
        try {
          st = fs.statSync(full);
        } catch {
          continue;
        }
        if (!st.isFile()) continue;
        if (!keepFileNames.has(name)) {
          try {
            fs.unlinkSync(full);
          } catch {
            // ignore locked file
          }
          continue;
        }
        totalBytes += st.size;
        retained.push({ filePath: full, size: st.size, mtimeMs: st.mtimeMs });
      }

      if (totalBytes > MAX_FLYER_CACHE_BYTES) {
        retained.sort((a, b) => a.mtimeMs - b.mtimeMs);
        for (const f of retained) {
          if (totalBytes <= MAX_FLYER_CACHE_BYTES) break;
          try {
            fs.unlinkSync(f.filePath);
            totalBytes -= f.size;
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // cache cleanup is best-effort
    }
  }
}
