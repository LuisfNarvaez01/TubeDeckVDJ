import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GUEST_HTML, GUEST_JS } from '../../../src/main/services/localRequestPage';

const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom') as {
  JSDOM: new (html: string, opts: { url: string; runScripts: 'outside-only' }) => {
    window: {
      Date: { now: () => number };
      localStorage: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
      document: {
        getElementById: (id: string) => {
          hidden: boolean;
          textContent: string | null;
          getAttribute: (n: string) => string | null;
          click: () => void;
        } | null;
      };
      HTMLElement: { prototype: { scrollIntoView: () => void } };
      fetch: (input: unknown) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
      eval: (code: string) => void;
      close: () => void;
    };
  };
};

const DAY_MS = 86_400_000;

function extractGrevJsSection(): string {
  const start = GUEST_JS.indexOf('// ---- Google review popup');
  return start >= 0 ? GUEST_JS.slice(start) : '';
}

function bootGuestDom(opts: {
  info: Record<string, unknown>;
  mine?: Array<Record<string, unknown>>;
  statusResponse?: Record<string, unknown>;
  nowMs?: number;
}) {
  const dom = new JSDOM(GUEST_HTML, {
    url: 'http://127.0.0.1:8765/?k=abc123def&mesa=7',
    runScripts: 'outside-only'
  });
  const win = dom.window;
  const venueKey = 'proyecta.local.abc123';
  if (opts.mine) {
    win.localStorage.setItem(`${venueKey}.mine`, JSON.stringify(opts.mine));
  }
  win.localStorage.setItem(`${venueKey}.seat`, JSON.stringify({ table: '7', name: 'Ana' }));
  win.HTMLElement.prototype.scrollIntoView = () => undefined;

  let currentStatus = opts.statusResponse;
  win.fetch = async (input: unknown) => {
    const url = String(input);
    if (url.endsWith('/info') || url.includes('/info?')) {
      return { ok: true, status: 200, json: async () => opts.info };
    }
    if (url.includes('/requests/') && currentStatus) {
      return { ok: true, status: 200, json: async () => currentStatus };
    }
    return { ok: true, status: 200, json: async () => ({ items: [] }) };
  };

  if (typeof opts.nowMs === 'number') {
    vi.setSystemTime(opts.nowMs);
  }
  win.eval(GUEST_JS);

  return {
    dom,
    win,
    venueKey,
    setStatusResponse: (next: Record<string, unknown>) => {
      currentStatus = next;
    }
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('localRequestPage #grev contract and security', () => {
  it('preserves untouchable Lantify markers, valid JS, zero innerHTML, and no emojis in #grev', () => {
    expect(GUEST_HTML).toContain('<!--nav-extra-->');
    expect(GUEST_HTML).toContain('<span class="pnav-by">by Lantify</span>');
    expect(GUEST_HTML).toContain('<script src="/app.js"></script>');
    expect(GUEST_HTML).toContain('id="grev"');
    expect(() => new Function(GUEST_JS)).not.toThrow();
    expect(GUEST_JS).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);

    const grevHtml = GUEST_HTML.slice(
      GUEST_HTML.indexOf('<div id="grev"'),
      GUEST_HTML.indexOf('<script src="/app.js"></script>')
    );
    const grevJs = extractGrevJsSection();
    expect(grevHtml).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(grevJs).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('opens #grev 1500 ms after a request becomes queued, does not overlap #promo, and stores 30d / 180d cooldowns under venueKey', async () => {
    vi.useFakeTimers();
    const baseNow = 1_700_000_000_000;

    // 1) Active promo delays #grev until #promo closes, then "Ahora no" sets 30d cooldown
    const first = bootGuestDom({
      nowMs: baseNow,
      info: {
        venueName: 'Bar Test',
        accepting: true,
        promo: { kind: 'card', type: '2x1', title: '2x1 Hoy', detail: 'En cócteles' },
        googleReview: {
          url: 'https://g.page/r/bar-test/review',
          venueName: 'Bar Test',
          message: '¿Te gustó la música?'
        }
      },
      mine: [{ id: 'req1', state: 'pending', query: 'bichota', title: 'Bichota' }],
      statusResponse: { id: 'req1', state: 'queued', query: 'bichota', title: 'Bichota', position: 1 }
    });

    await vi.advanceTimersByTimeAsync(50);
    await vi.advanceTimersByTimeAsync(700);
    expect(first.win.document.getElementById('promo')!.hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(1600);
    expect(first.win.document.getElementById('grev')!.hidden).toBe(true);

    first.win.document.getElementById('promo-ok')!.click();
    await vi.advanceTimersByTimeAsync(350);
    const grevEl = first.win.document.getElementById('grev')!;
    expect(grevEl.hidden).toBe(false);
    expect(first.win.document.getElementById('grev-go')!.getAttribute('href')).toBe('https://g.page/r/bar-test/review');
    expect(first.win.document.getElementById('grev-msg')!.textContent).toBe('¿Te gustó la música?');

    const before30 = first.win.Date.now();
    first.win.document.getElementById('grev-later')!.click();
    const after30 = first.win.Date.now();
    expect(grevEl.hidden).toBe(true);
    const stored30 = JSON.parse(first.win.localStorage.getItem(`${first.venueKey}.grevUntil`)!);
    expect(stored30).toBeGreaterThanOrEqual(before30 + 30 * DAY_MS);
    expect(stored30).toBeLessThanOrEqual(after30 + 30 * DAY_MS);
    first.dom.window.close();

    // 2) "Ya califiqué" sets 180d cooldown
    const second = bootGuestDom({
      nowMs: baseNow,
      info: {
        venueName: 'Bar Test',
        accepting: true,
        promo: null,
        googleReview: {
          url: 'https://search.google.com/local/writereview?placeid=ChIJ123',
          venueName: 'Bar Test',
          message: 'Déjanos 5 estrellas'
        }
      },
      mine: [{ id: 'req2', state: 'playing', query: 'otra', title: 'Otra' }]
    });

    await vi.advanceTimersByTimeAsync(50);
    expect(second.win.document.getElementById('grev')!.hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(second.win.document.getElementById('grev')!.hidden).toBe(false);

    const before180 = second.win.Date.now();
    second.win.document.getElementById('grev-done')!.click();
    const after180 = second.win.Date.now();
    const stored180 = JSON.parse(second.win.localStorage.getItem(`${second.venueKey}.grevUntil`)!);
    expect(stored180).toBeGreaterThanOrEqual(before180 + 180 * DAY_MS);
    expect(stored180).toBeLessThanOrEqual(after180 + 180 * DAY_MS);
    second.dom.window.close();
  });
});
