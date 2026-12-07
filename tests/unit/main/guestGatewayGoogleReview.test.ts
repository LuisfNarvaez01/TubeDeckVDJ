import { describe, expect, it } from 'vitest';
import { CloudMusicConnector } from '../../../src/main/services/CloudMusicConnector';
import { GuestGateway } from '../../../src/main/services/GuestGateway';
import { PromoService } from '../../../src/main/services/PromoService';
import { SongRequestsService } from '../../../src/main/services/SongRequestsService';
import { emptyTaste, fakeCloud, FakeSocket, flush, MemorySettings, track } from './songRequestsTestKit';

const VENUE = { venueId: 'ab12cd34', hostSecret: 'secret-secret-secret-123' };

function makeStack(settings = new MemorySettings()) {
  const hub = new SongRequestsService({
    settings,
    search: async () => [track('good1', 'KAROL G - BICHOTA (Official Video)')],
    getTasteSnapshot: () => emptyTaste
  });
  let cloudRef: CloudMusicConnector | null = null;
  const gateway = new GuestGateway({
    hub,
    search: async () => [],
    getTasteSnapshot: () => emptyTaste,
    promos: new PromoService(settings),
    ecosystemGoogleReview: () => cloudRef?.getEcosystemGoogleReview() ?? null
  });
  const { http } = fakeCloud(() => ({ status: 201, body: { ...VENUE, business: { name: 'Nativos', slug: 'nativos' } } }));
  const sockets: FakeSocket[] = [];
  const cloud = new CloudMusicConnector({
    hub,
    gateway,
    settings,
    http,
    openSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    clearTimer: () => undefined,
    setTimer: () => 1
  });
  cloudRef = cloud;
  hub.onModeChange((m) => cloud.setActive(m === 'cloud'));
  return { settings, hub, gateway, cloud, sockets };
}

describe('GuestGateway + CloudMusicConnector googleReview', () => {
  it('persists ecosystem googleReview from ready frame in StoredCloud across restarts and prioritizes ecosystem over local', async () => {
    const settings = new MemorySettings();
    const first = makeStack(settings);
    first.hub.setPageSettings({
      venueName: 'Nativos Bar',
      googleReview: {
        enabled: true,
        url: 'https://g.page/r/local-only/review',
        message: 'Local msg',
        source: 'local'
      }
    });
    await first.cloud.register();
    first.hub.setMode('cloud');
    await flush();

    const s = first.sockets[0];
    s.open();
    s.push({
      t: 'ready',
      v: 1,
      chat: [],
      googleReview: {
        enabled: true,
        url: 'https://search.google.com/local/writereview?placeid=ChIJ999',
        message: 'Califica a Nativos'
      }
    });
    await flush();

    expect(first.cloud.getEcosystemGoogleReview()).toEqual({
      enabled: true,
      url: 'https://search.google.com/local/writereview?placeid=ChIJ999',
      message: 'Califica a Nativos',
      source: 'ecosystem'
    });
    expect(s.last('info')).toMatchObject({
      info: {
        googleReview: {
          url: 'https://search.google.com/local/writereview?placeid=ChIJ999',
          venueName: 'Nativos Bar',
          message: 'Califica a Nativos',
          source: 'ecosystem'
        }
      }
    });

    // Offline / LAN restart using same persisted MemorySettings
    const second = makeStack(settings);
    expect(second.cloud.getEcosystemGoogleReview()).toMatchObject({
      enabled: true,
      url: 'https://search.google.com/local/writereview?placeid=ChIJ999',
      source: 'ecosystem'
    });
    expect(second.gateway.info('local').googleReview).toEqual({
      url: 'https://search.google.com/local/writereview?placeid=ChIJ999',
      venueName: 'Nativos Bar',
      message: 'Califica a Nativos',
      source: 'ecosystem'
    });
  });

  it('uses local googleReview when ecosystem has none, and omits googleReview when disabled or invalid', () => {
    const { hub, gateway } = makeStack();
    hub.setPageSettings({
      venueName: 'La Terraza',
      googleReview: {
        enabled: true,
        url: 'https://maps.app.goo.gl/abc123',
        message: 'Gracias por tu visita'
      }
    });
    expect(gateway.info('local').googleReview).toEqual({
      url: 'https://maps.app.goo.gl/abc123',
      venueName: 'La Terraza',
      message: 'Gracias por tu visita',
      source: 'local'
    });

    hub.setPageSettings({
      googleReview: {
        enabled: false,
        url: 'https://maps.app.goo.gl/abc123',
        message: 'Gracias por tu visita'
      }
    });
    expect(gateway.info('local').googleReview).toBeNull();

    // Invalid URL gets cleaned when saving page settings and excluded from info()
    const saved = hub.setPageSettings({
      googleReview: {
        enabled: true,
        url: 'javascript:alert(1)',
        message: 'Mal'
      }
    });
    expect(saved.googleReview?.url).toBe('');
    expect(gateway.info('local').googleReview).toBeNull();
  });
});
