import { describe, expect, it, vi } from 'vitest';
import { ipcMain } from 'electron';
import { registerKaraokeHandlers } from '../../../src/main/ipc/registerKaraokeHandlers';
import { IPC_CHANNELS } from '../../../src/shared/ipcChannels';
import type { KaraokeModule } from '../../../src/main/services/karaoke/karaokeModule';
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), on: vi.fn() } }));

describe('karaoke IPC boundaries', () => {
  it('accepts ±30s and refresh; rejects out-of-range, nonfinite and invalid input', async () => {
    const setOffset = vi.fn((_id: string, ms: number) => ms);
    const get = vi.fn(async q => q);
    registerKaraokeHandlers({ service: {}, lyrics: { setOffset, get } } as unknown as KaraokeModule);
    const handlers = new Map(vi.mocked(ipcMain.handle).mock.calls);
    const offset = handlers.get(IPC_CHANNELS.KARAOKE_LYRICS_OFFSET)!;
    for (const ms of [-30_000, 30_000]) expect(await offset({} as never, 'vid00000001', ms)).toEqual({ success: true, data: ms });
    for (const ms of [-30_001, 30_001, NaN, Infinity]) expect(await offset({} as never, 'vid00000001', ms)).toMatchObject({ success: false });
    expect(setOffset).toHaveBeenCalledTimes(2);
    const lyrics = handlers.get(IPC_CHANNELS.KARAOKE_LYRICS)!;
    const q = { videoId: 'vid00000001', title: 'Canción', artist: 'Artista', durationSec: 180, forceRefresh: true };
    expect(await lyrics({} as never, q)).toEqual({ success: true, data: q });
    expect(await lyrics({} as never, { ...q, forceRefresh: 'yes' })).toMatchObject({ success: false });
  });
});
