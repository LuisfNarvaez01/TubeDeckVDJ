import { describe, it, expect, afterEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseService } from '../../../src/main/services/DatabaseService';
import { VdjHistoryService } from '../../../src/main/services/VdjHistoryService';

describe('VdjHistoryService (SQLite v5 + incremental read-only sync)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  function makeTempDir(prefix = 'vdj-hist-'): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  it('creates migration v5 tables and indexes in SQLite :memory:', async () => {
    const db = new DatabaseService(':memory:');
    await db.init();

    const tables = db
      .queryAll<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      )
      .map((r) => r.name);

    expect(tables).toEqual(
      expect.arrayContaining(['vdj_history_files', 'vdj_history_entries'])
    );

    const version = db.queryOne<{ version: number }>(
      'SELECT version FROM schema_version WHERE version = 5'
    );
    expect(version?.version).toBe(5);
    db.close();
  });

  it('scans subfolders up to 3 levels deep and ignores level 4 without modifying files', async () => {
    const db = new DatabaseService(':memory:');
    await db.init();

    const root = makeTempDir();
    const l1 = path.join(root, '2026');
    const l2 = path.join(l1, '12');
    const l3 = path.join(l2, 'weekend');
    const l4 = path.join(l3, 'too-deep');
    fs.mkdirSync(l4, { recursive: true });

    fs.writeFileSync(
      path.join(root, '2026-12-04.m3u'),
      '#EXTVDJ:<time>20:00</time><artist>Marc Anthony</artist><title>Vivir Mi Vida</title>\nC:\\a.mp3\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(l3, '2026-12-05.m3u8'),
      '#EXTVDJ:<time>21:00</time><artist>Carlos Vives</artist><title>Fruta Fresca</title>\nC:\\b.mp3\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(l4, '2026-12-06.m3u'),
      '#EXTVDJ:<time>22:00</time><artist>Ignored</artist><title>Level Four</title>\nC:\\c.mp3\n',
      'utf8'
    );

    const service = new VdjHistoryService(db, { candidateDirs: [root] });
    const summary = await service.syncNow();

    expect(summary.filesScanned).toBe(2);
    expect(summary.filesUpdated).toBe(2);
    expect(summary.entriesImported).toBe(2);

    const days = service.listDays();
    expect(days.map((d) => d.day)).toEqual(['2026-12-05', '2026-12-04']);
    expect(service.getDayEntries('2026-12-06')).toEqual([]);

    // Second sync skips unchanged files
    const second = await service.syncNow();
    expect(second.filesScanned).toBe(2);
    expect(second.filesUpdated).toBe(0);

    db.close();
  });

  it('re-imports atomically without duplicates when mtime/size changes', async () => {
    const db = new DatabaseService(':memory:');
    await db.init();

    const root = makeTempDir();
    const filePath = path.join(root, '2026-12-07.m3u');
    fs.writeFileSync(
      filePath,
      '#EXTVDJ:<time>21:00</time><artist>Grupo Niche</artist><title>Cali Pachanguero</title><bpm>104</bpm>\nC:\\1.mp3\n',
      'utf8'
    );

    const service = new VdjHistoryService(db, { candidateDirs: [root] });
    await service.syncNow();
    expect(service.getDayEntries('2026-12-07')).toHaveLength(1);

    // Append another track to change size & mtime
    fs.writeFileSync(
      filePath,
      [
        '#EXTVDJ:<time>21:00</time><artist>Grupo Niche</artist><title>Cali Pachanguero</title><bpm>104</bpm>',
        'C:\\1.mp3',
        '#EXTVDJ:<time>21:04</time><artist>Joe Arroyo</artist><title>La Noche</title><bpm>106</bpm>',
        'C:\\2.mp3'
      ].join('\n'),
      'utf8'
    );

    const updated = await service.syncNow();
    expect(updated.filesUpdated).toBe(1);
    expect(updated.entriesImported).toBe(2);

    const entries = service.getDayEntries('2026-12-07');
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.title)).toEqual(['Cali Pachanguero', 'La Noche']);
    expect(entries[0].bpm).toBe(104);

    db.close();
  });

  it('computes getRecentSongKeys(2h) and ExternalHistoryInsight (slot, topArtists, A->B)', async () => {
    const db = new DatabaseService(':memory:');
    await db.init();

    const root = makeTempDir();
    const now = new Date(2026, 11, 7, 22, 30, 0).getTime(); // Monday 22:30
    const sevenDaysAgoDate = new Date(now - 7 * 24 * 60 * 60 * 1000);
    const prevDayStr = `${sevenDaysAgoDate.getFullYear()}-${String(sevenDaysAgoDate.getMonth() + 1).padStart(2, '0')}-${String(sevenDaysAgoDate.getDate()).padStart(2, '0')}`;

    // 7 days ago at 22:00 (same weekday & ±1h slot) with A -> B within 5 min
    fs.writeFileSync(
      path.join(root, `${prevDayStr}.m3u`),
      [
        '#EXTVDJ:<time>22:00</time><artist>Marc Anthony</artist><title>Vivir Mi Vida</title>',
        'C:\\a.mp3',
        '#EXTVDJ:<time>22:05</time><artist>Fruko y sus Tesos</artist><title>El Preso</title>',
        'C:\\b.mp3'
      ].join('\n'),
      'utf8'
    );

    // Today: one song 3h ago (outside 2h), one song 45m ago (inside 2h)
    fs.writeFileSync(
      path.join(root, '2026-12-07.m3u'),
      [
        '#EXTVDJ:<time>19:15</time><artist>Marc Anthony</artist><title>Valió La Pena</title>',
        'C:\\c.mp3',
        '#EXTVDJ:<time>21:45</time><artist>Silvestre Dangond</artist><title>Cásate Conmigo</title>',
        'C:\\d.mp3'
      ].join('\n'),
      'utf8'
    );

    const service = new VdjHistoryService(db, { candidateDirs: [root] });
    await service.syncNow();

    const recent2h = service.getRecentSongKeys(2 * 3600 * 1000, now);
    expect(recent2h).toEqual(['casateconmigo']);

    const insights = service.getInsightsForAutomix(now);
    expect(insights.recentSongKeys).toEqual(['casateconmigo']);
    expect(insights.slotTopKeys).toEqual(
      expect.arrayContaining(['vivirmivida', 'elpreso', 'casateconmigo'])
    );
    expect(insights.slotTopKeys).not.toContain('valiolapena');
    expect(insights.topArtists[0]).toEqual({ artist: 'Marc Anthony', count: 2 });
    expect(insights.nextTrackMap.vivirmivida).toEqual(['elpreso']);

    // Disabling learning returns empty insights
    service.setLearnEnabled(false);
    expect(service.getRecentSongKeys(2 * 3600 * 1000, now)).toEqual([]);
    expect(service.getInsightsForAutomix(now)).toEqual({
      recentSongKeys: [],
      slotTopKeys: [],
      topArtists: [],
      nextTrackMap: {}
    });

    db.close();
  });

  it('supports manual folder override via setFolder', async () => {
    const db = new DatabaseService(':memory:');
    await db.init();

    const autoDir = makeTempDir('vdj-auto-');
    const customDir = makeTempDir('vdj-custom-');
    fs.writeFileSync(
      path.join(customDir, '2026-12-07.m3u'),
      '#EXTVDJ:<time>20:00</time><artist>Karol G</artist><title>Provenza</title>\nC:\\p.mp3\n',
      'utf8'
    );

    const service = new VdjHistoryService(db, { candidateDirs: [autoDir] });
    expect(service.getConfig().folder).toBe(autoDir);

    const cfg = await service.setFolder(customDir);
    expect(cfg.folder).toBe(customDir);
    expect(cfg.detectedFolder).toBe(autoDir);
    expect(service.getDayEntries('2026-12-07')).toHaveLength(1);

    db.close();
  });

  it('purges SQLite entries from the previous folder when switching folders', async () => {
    const db = new DatabaseService(':memory:');
    await db.init();

    const dirA = makeTempDir('vdj-dir-a-');
    const dirB = makeTempDir('vdj-dir-b-');

    fs.writeFileSync(
      path.join(dirA, '2026-12-01.m3u'),
      '#EXTVDJ:<time>20:00</time><artist>Artista Viejo</artist><title>Cancion Vieja</title>\nC:\\old.mp3\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(dirB, '2026-12-07.m3u'),
      '#EXTVDJ:<time>21:00</time><artist>Artista Nuevo</artist><title>Cancion Nueva</title>\nC:\\new.mp3\n',
      'utf8'
    );

    const service = new VdjHistoryService(db, { candidateDirs: [dirA] });
    await service.syncNow();
    expect(service.listDays().map((d) => d.day)).toEqual(['2026-12-01']);

    await service.setFolder(dirB);
    expect(service.listDays().map((d) => d.day)).toEqual(['2026-12-07']);
    expect(service.getDayEntries('2026-12-01')).toEqual([]);
    const files = db.queryAll<{ file_path: string }>('SELECT file_path FROM vdj_history_files');
    expect(files.map((f) => f.file_path)).toEqual([path.join(dirB, '2026-12-07.m3u')]);

    db.close();
  });
});
