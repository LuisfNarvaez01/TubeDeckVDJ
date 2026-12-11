import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CloudFlyersService,
  MAX_FLYER_BYTES,
  readBoundedResponseBody
} from '../../../src/main/services/CloudFlyersService';
import { cloudPromoToCard, isCloudPromoActive } from '../../../src/shared/lantifyControl';
import { MemorySettings } from './songRequestsTestKit';

// Minimal valid 1x1 PNG bytes (signature + IHDR + IDAT + IEND header)
const FAKE_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]);

describe('CloudFlyersService', () => {
  const dirs: string[] = [];
  const tempDir = (): string => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'proyecta-flyers-'));
    dirs.push(d);
    return d;
  };

  afterEach(() => {
    for (const d of dirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('evaluates midnight-crossing schedules accurately', () => {
    const fridayNight = new Date(2026, 11, 11, 23, 30); // Friday (day 5)
    const saturdayEarly = new Date(2026, 11, 12, 1, 30); // Saturday 01:30 -> belongs to Friday slot
    const saturdayAfter = new Date(2026, 11, 12, 2, 30);
    const slot = { days: [5], start: '20:00', end: '02:00' };
    expect(isCloudPromoActive(slot, fridayNight)).toBe(true);
    expect(isCloudPromoActive(slot, saturdayEarly)).toBe(true);
    expect(isCloudPromoActive(slot, saturdayAfter)).toBe(false);
  });

  it('caches downloaded images, reuses disk cache, prunes removed files, and persists offline', async () => {
    const settings = new MemorySettings();
    const cacheDir = tempDir();
    const fetchBinary = vi.fn(async () => ({
      ok: true,
      contentType: 'image/png',
      buffer: FAKE_PNG
    }));

    const svc = new CloudFlyersService({ settings, cacheDir, fetchBinary });
    const first = await svc.replaceItems([
      {
        id: 'f1',
        title: '2x1 Cocteles',
        text: 'Hasta las 11 PM',
        imageUrl: 'https://api.lantifypos.com/v1/media/t1/abcdef0123456789abcdef',
        days: [5],
        start: '18:00',
        end: '23:00',
        seconds: 15
      }
    ]);
    expect(fetchBinary).toHaveBeenCalledTimes(1);
    expect(first[0].imageDataUrl).toMatch(/^data:image\/png;base64,/);

    // Second update with same imageUrl reuses local cache
    await svc.replaceItems([
      {
        id: 'f1',
        title: '2x1 Cocteles',
        text: 'Hasta las 11 PM',
        imageUrl: 'https://api.lantifypos.com/v1/media/t1/abcdef0123456789abcdef',
        days: [5],
        start: '18:00',
        end: '23:00',
        seconds: 15
      }
    ]);
    expect(fetchBinary).toHaveBeenCalledTimes(1);

    // Offline restart reads persisted list + disk image without fetching
    const offlineSvc = new CloudFlyersService({
      settings,
      cacheDir,
      fetchBinary: vi.fn(async () => ({ ok: false }))
    });
    expect(offlineSvc.getItems()).toHaveLength(1);
    expect(offlineSvc.getItems()[0].imageDataUrl).toMatch(/^data:image\/png;base64,/);

    // Replacing list deletes old cached files
    await svc.replaceItems([]);
    expect(fs.readdirSync(cacheDir)).toEqual([]);
  });

  it('falls back to text card data when image fails, has wrong type, or exceeds 2 MB', async () => {
    const settings = new MemorySettings();
    const cacheDir = tempDir();
    const fetchBinary = vi
      .fn()
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, contentType: 'text/html', buffer: FAKE_PNG })
      .mockResolvedValueOnce({
        ok: true,
        contentType: 'image/png',
        buffer: new Uint8Array(MAX_FLYER_BYTES + 1)
      });

    const svc = new CloudFlyersService({ settings, cacheDir, fetchBinary });
    const res = await svc.replaceItems([
      {
        id: 'err404',
        title: 'Noche de Salsa',
        text: 'Entrada libre antes de las 10',
        imageUrl: 'https://api.lantifypos.com/v1/media/t1/111111111111111111',
        days: [],
        start: '00:00',
        end: '00:00',
        seconds: 10
      },
      {
        id: 'badmime',
        title: 'Happy Hour',
        text: 'Cerveza $6.000',
        imageUrl: 'https://api.lantifypos.com/v1/media/t1/222222222222222222',
        days: [],
        start: '00:00',
        end: '00:00',
        seconds: 10
      },
      {
        id: 'toobig',
        title: 'Especial',
        text: 'Botella de aguardiente',
        imageUrl: 'https://api.lantifypos.com/v1/media/t1/333333333333333333',
        days: [],
        start: '00:00',
        end: '00:00',
        seconds: 10
      }
    ]);

    expect(res).toHaveLength(3);
    expect(res.every((r) => r.imageDataUrl === null)).toBe(true);
    expect(cloudPromoToCard(res[0])).toEqual({
      kind: 'card',
      type: 'text',
      title: 'Noche de Salsa',
      detail: 'Entrada libre antes de las 10'
    });
  });

  it('aborts streaming downloads early when exceeding maxBytes and serializes concurrent replaceItems bursts', async () => {
    // Stream without Content-Length that sends 3 x 600KB chunks against a 1MB limit -> aborts on chunk 2
    let pulled = 0;
    let cancelled = false;
    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled <= 4) {
          controller.enqueue(new Uint8Array(600_000));
        } else {
          controller.close();
        }
      },
      cancel() {
        cancelled = true;
      }
    });
    const exceedSpy = vi.fn();
    const aborted = await readBoundedResponseBody(
      new Response(oversizedStream, { status: 200 }),
      1_000_000,
      exceedSpy
    );
    expect(aborted).toBeNull();
    expect(exceedSpy).toHaveBeenCalledTimes(1);
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(4);

    // Valid chunked stream concatenates cleanly
    const validStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(FAKE_PNG.slice(0, 8));
        controller.enqueue(FAKE_PNG.slice(8));
        controller.close();
      }
    });
    const ok = await readBoundedResponseBody(new Response(validStream, { status: 200 }), MAX_FLYER_BYTES);
    expect(ok).toEqual(FAKE_PNG);

    // Concurrent burst of 10 replaceItems calls serializes cleanly without cache corruption
    const settings = new MemorySettings();
    const cacheDir = tempDir();
    const fetchBinary = vi.fn(async () => ({
      ok: true,
      contentType: 'image/png',
      buffer: FAKE_PNG
    }));
    const svc = new CloudFlyersService({ settings, cacheDir, fetchBinary });
    const updates = Array.from({ length: 10 }, (_, idx) =>
      svc.replaceItems([
        {
          id: `burst-${idx}`,
          title: `Promo ${idx}`,
          text: `Detalle ${idx}`,
          imageUrl: `https://api.lantifypos.com/v1/media/t1/${String(idx).padStart(20, 'a')}`,
          days: [],
          start: '00:00',
          end: '00:00',
          seconds: 10
        }
      ])
    );
    await Promise.all(updates);
    expect(svc.getItems()).toHaveLength(1);
    expect(svc.getItems()[0].id).toBe('burst-9');
    expect(fs.readdirSync(cacheDir)).toHaveLength(1);
  });
});
