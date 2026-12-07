import { describe, it, expect } from 'vitest';
import { IPC_CHANNELS } from '../../../src/shared/ipcChannels';

describe('IPC_CHANNELS', () => {
  it('exposes unique channel names for all core namespaces', () => {
    const values = Object.values(IPC_CHANNELS);
    expect(values.length).toBeGreaterThanOrEqual(12);
    expect(new Set(values).size).toBe(values.length);
  });

  it('exposes all vdj:* history channels', () => {
    expect(IPC_CHANNELS.VDJ_GET_CONFIG).toBe('vdj:get-config');
    expect(IPC_CHANNELS.VDJ_SET_FOLDER).toBe('vdj:set-folder');
    expect(IPC_CHANNELS.VDJ_SET_ENABLED).toBe('vdj:set-enabled');
    expect(IPC_CHANNELS.VDJ_PICK_FOLDER).toBe('vdj:pick-folder');
    expect(IPC_CHANNELS.VDJ_SYNC).toBe('vdj:sync');
    expect(IPC_CHANNELS.VDJ_LIST_DAYS).toBe('vdj:list-days');
    expect(IPC_CHANNELS.VDJ_GET_DAY).toBe('vdj:get-day');
  });
});

