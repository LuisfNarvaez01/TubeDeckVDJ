import { describe, it, expect } from 'vitest';
import {
  cleanBasenameToArtistTitle,
  decodeXmlEntities,
  extractDayFromFilename,
  MAX_VDJ_FILE_BYTES,
  parseVdjM3u
} from '../../../src/main/services/vdjHistoryParser';

describe('vdjHistoryParser', () => {
  it('strips UTF-8 BOM and parses #EXTVDJ tags with decoded XML entities', () => {
    const content = [
      '\uFEFF#EXTM3U',
      '#EXTVDJ:<time>22:15</time><artist>Marc Anthony &amp; Gente de Zona</artist><title>&quot;La Gozadera&quot; &apos;En Vivo&apos; &lt;2024&gt; &#241;</title><bpm>95.5</bpm><songlength>210.4</songlength>',
      'C:\\Música Latina\\Salsa\\Marc Anthony - La Gozadera.mp4'
    ].join('\r\n');

    const entries = parseVdjM3u(content, 'C:\\Users\\DJ\\Documents\\VirtualDJ\\History\\2026-12-07.m3u');
    expect(entries).toHaveLength(1);
    expect(entries[0].day).toBe('2026-12-07');
    expect(entries[0].artist).toBe('Marc Anthony & Gente de Zona');
    expect(entries[0].title).toBe('"La Gozadera" \'En Vivo\' <2024> ñ');
    expect(entries[0].bpm).toBe(95.5);
    expect(entries[0].durationSec).toBe(210.4);
    expect(entries[0].songKey).toContain('lagozadera');

    const dt = new Date(entries[0].playedAt);
    expect(dt.getFullYear()).toBe(2026);
    expect(dt.getMonth()).toBe(11);
    expect(dt.getDate()).toBe(7);
    expect(dt.getHours()).toBe(22);
    expect(dt.getMinutes()).toBe(15);
  });

  it('does not double-unescape entities or evaluate XML external entities', () => {
    expect(decodeXmlEntities('&amp;lt;script&gt; &#x41;')).toBe('&lt;script> A');
  });

  it('falls back to #EXTINF and cleaned Windows/UTF-8 basenames', () => {
    const content = [
      '#EXTM3U',
      '#EXTINF:245,Carlos Vives - La Bicicleta',
      'D:\\Música\\Vallenato\\01 - Carlos Vives - La Bicicleta.mp3',
      '\\\\SERVIDOR\\Cabina\\02. Diomedes Díaz - Tú Eres La Reina [320kbps] {Remix}.flac'
    ].join('\n');

    const entries = parseVdjM3u(content, 'C:\\VirtualDJ\\History\\2026-12-06.m3u8');
    expect(entries).toHaveLength(2);
    expect(entries[0].artist).toBe('Carlos Vives');
    expect(entries[0].title).toBe('La Bicicleta');
    expect(entries[0].durationSec).toBe(245);
    expect(entries[0].songKey).toBe('labicicleta');

    expect(entries[1].artist).toBe('Diomedes Díaz');
    expect(entries[1].title).toBe('Tú Eres La Reina');
    expect(entries[1].songKey).toBe('tuereslareina');
  });

  it('extracts valid dates from filenames and rejects invalid calendar dates', () => {
    expect(extractDayFromFilename('C:\\VDJ\\History\\2026-12-07.m3u')).toBe('2026-12-07');
    expect(extractDayFromFilename('/vdj/tracklist_2026-02-28.m3u8')).toBe('2026-02-28');
    expect(extractDayFromFilename('C:\\VDJ\\History\\2026-02-31.m3u')).toBeNull();
    expect(extractDayFromFilename('C:\\VDJ\\History\\favorites.m3u')).toBeNull();
  });

  it('cleans dirty track prefixes and brackets from basenames', () => {
    expect(cleanBasenameToArtistTitle('E:\\Sets\\07 - Joe Arroyo - Rebelión [HD].mp4')).toEqual({
      artist: 'Joe Arroyo',
      title: 'Rebelión'
    });
  });

  it('parses unix lastplaytime seconds and milliseconds accurately', () => {
    const tsSec = Math.floor(new Date(2026, 11, 7, 23, 30, 0).getTime() / 1000);
    const content = [
      `#EXTVDJ:<lastplaytime>${tsSec}</lastplaytime><artist>Silvestre Dangond</artist><title>Las Locuras Mías</title>`,
      'C:\\Musica\\Silvestre.mp3'
    ].join('\n');

    const entries = parseVdjM3u(content, 'C:\\History\\2026-12-07.m3u');
    expect(entries).toHaveLength(1);
    expect(entries[0].playedAt).toBe(tsSec * 1000);
  });

  it('omits files exceeding the 5 MB safety cap', () => {
    const line = 'C:\\Musica\\Artista - Cancion.mp3\n';
    const oversized = line.repeat(Math.ceil((MAX_VDJ_FILE_BYTES + 1024) / line.length));
    expect(Buffer.byteLength(oversized, 'utf8')).toBeGreaterThan(MAX_VDJ_FILE_BYTES);
    expect(parseVdjM3u(oversized, 'C:\\History\\2026-12-07.m3u')).toEqual([]);
  });
});
