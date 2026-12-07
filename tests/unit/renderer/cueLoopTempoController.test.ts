import { describe, it, expect, vi } from 'vitest';
import { CueLoopTempoController } from '../../../src/renderer/dj/CueLoopTempoController';
import type { DualDeckMediaSync } from '../../../src/renderer/audio/DualDeckMediaSync';

describe('CueLoopTempoController', () => {
  it('manages 8 Hot Cues, Auto-Loop boundaries and Pitch/KeyLock', async () => {
    const mediaMock = {
      seek: vi.fn(async () => {}),
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      setPlaybackRate: vi.fn()
    } as unknown as DualDeckMediaSync;

    const onPersist = vi.fn();
    const ctrl = new CueLoopTempoController('A', mediaMock, onPersist);
    ctrl.loadTrackState('dQw4w9WgXcQ', [], null);

    // Hot Cue set and jump
    const cue = await ctrl.triggerHotCue(1, 32.5);
    expect(cue.slot).toBe(1);
    expect(cue.timeSec).toBe(32.5);
    expect(onPersist).toHaveBeenCalledTimes(1);

    await ctrl.triggerHotCue(1, 50.0);
    expect(mediaMock.seek).toHaveBeenCalledWith(32.5);
    expect(ctrl.getHotCues()).toHaveLength(1);

    // Auto-Loop 4 beats @ 120 BPM = 2.0s -> [10.0, 12.0]
    const loop = ctrl.triggerAutoLoop(4, 10.0, 120);
    expect(loop).toEqual({ active: true, inSec: 10.0, outSec: 12.0, beats: 4 });
    expect(await ctrl.checkLoopBoundary(12.05)).toBe(true);
    expect(mediaMock.seek).toHaveBeenCalledWith(10.0);

    ctrl.toggleLoopExit();
    expect(ctrl.getLoop()?.active).toBe(false);

    ctrl.setPitchPercent(8, true);
    expect(mediaMock.setPlaybackRate).toHaveBeenCalledWith(1.08, true);

    ctrl.clearHotCue(1);
    expect(ctrl.getHotCues()).toHaveLength(0);

    // Real DJ CUE: set while paused away from mainCue, preview on second press-hold, pause-return on release
    const setRes = await ctrl.handleCueDown(24.5, false);
    expect(setRes).toEqual({ action: 'set', timeSec: 24.5 });
    expect(ctrl.getMainCueSec()).toBe(24.5);

    const previewRes = await ctrl.handleCueDown(24.5, false);
    expect(previewRes).toEqual({ action: 'preview', timeSec: 24.5 });
    expect(mediaMock.play).toHaveBeenCalledTimes(1);

    expect(await ctrl.handleCueUp()).toBe(true);
    expect(mediaMock.pause).toHaveBeenCalledTimes(1);
    expect(mediaMock.seek).toHaveBeenLastCalledWith(24.5);

    // Return to CUE while playing
    const retRes = await ctrl.handleCueDown(40.0, true);
    expect(retRes).toEqual({ action: 'return', timeSec: 24.5 });

    // Beat Jump (+4 beats @ 120 BPM = +2.0s)
    const jumped = await ctrl.beatJump(4, 30.0, 120, 180);
    expect(jumped).toBe(32.0);
    expect(mediaMock.seek).toHaveBeenLastCalledWith(32.0);

    // Slip Loop Roll (0.5 beats @ 120 BPM held for 1200ms -> restores & jumps +1.2s forward)
    const roll = ctrl.startLoopRoll(0.5, 50.0, 120, 1000);
    expect(roll.active).toBe(true);
    await ctrl.endLoopRoll(2200);
    expect(mediaMock.seek).toHaveBeenLastCalledWith(51.2);
  });

  it('supports halveLoop, doubleLoop, and reloop within [0, duration]', async () => {
    const mediaMock = {
      seek: vi.fn(async () => {}),
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      setPlaybackRate: vi.fn()
    } as unknown as DualDeckMediaSync;
    const onPersist = vi.fn();
    const ctrl = new CueLoopTempoController('A', mediaMock, onPersist);
    ctrl.loadTrackState('vid-loop', [], null);

    expect(ctrl.halveLoop(60)).toBeNull();
    expect(ctrl.doubleLoop(60)).toBeNull();
    expect(await ctrl.reloop(10)).toBeNull();

    // 4 beats @ 120 BPM = 2s -> [10, 12]
    ctrl.triggerAutoLoop(4, 10.0, 120, 13.5);
    expect(ctrl.halveLoop(13.5)).toEqual({ active: true, inSec: 10.0, outSec: 11.0, beats: 2 });
    expect(ctrl.doubleLoop(13.5)).toEqual({ active: true, inSec: 10.0, outSec: 12.0, beats: 4 });
    // Doubling past duration (13.5) clamps outSec to 13.5
    expect(ctrl.doubleLoop(13.5)).toEqual({ active: true, inSec: 10.0, outSec: 13.5, beats: 8 });

    // Exit loop then Reloop inside range -> reactivates without seeking
    ctrl.toggleLoopExit();
    expect(ctrl.getLoop()?.active).toBe(false);
    vi.mocked(mediaMock.seek).mockClear();
    await ctrl.reloop(11.0);
    expect(ctrl.getLoop()?.active).toBe(true);
    expect(mediaMock.seek).not.toHaveBeenCalled();

    // Reloop while outside range -> reactivates and seeks back to inSec
    ctrl.toggleLoopExit();
    await ctrl.reloop(25.0);
    expect(ctrl.getLoop()?.active).toBe(true);
    expect(mediaMock.seek).toHaveBeenCalledWith(10.0);
  });

  it('snaps cues and loops with Quantize when BPM > 0 and is a no-op without BPM', async () => {
    const mediaMock = {
      seek: vi.fn(async () => {}),
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      setPlaybackRate: vi.fn()
    } as unknown as DualDeckMediaSync;
    const ctrl = new CueLoopTempoController('A', mediaMock);
    ctrl.loadTrackState('vid-q', [], null);
    ctrl.setQuantize(true);

    // Without BPM (null or <= 0), Quantize does not alter timestamps
    expect(ctrl.snapToBeat(10.18, null, 0, 180)).toBe(10.18);
    expect(ctrl.snapToBeat(10.18, 0, 0, 180)).toBe(10.18);
    expect(ctrl.snapToBeat(10.18, -120, 0, 180)).toBe(10.18);

    const noBpmCue = await ctrl.triggerHotCue(1, 10.18, null, 180);
    expect(noBpmCue.timeSec).toBe(10.18);
    const noBpmLoop = ctrl.triggerAutoLoop(4, 20.18, 0, 180);
    expect(noBpmLoop?.inSec).toBe(20.18);

    // With 120 BPM (period = 0.5s) and anchor = 0.1s: beats at 0.1, 0.6, 1.1, ..., 10.1, 10.6
    ctrl.setTrackGrid(120, 0.1, 12.2);
    expect(ctrl.snapToBeat(10.22)).toBe(10.1);
    expect(ctrl.snapToBeat(10.45)).toBe(10.6);
    // Clamped to duration 12.2 (nearest beat 12.1, or 12.6 clamps to 12.2)
    expect(ctrl.snapToBeat(12.5)).toBe(12.2);

    const qCue = await ctrl.triggerHotCue(2, 10.22);
    expect(qCue.timeSec).toBe(10.1);

    ctrl.setLoopIn(5.23);
    ctrl.setLoopOut(7.44);
    expect(ctrl.getLoop()).toEqual({ active: true, inSec: 5.1, outSec: 7.6 });

    const qAuto = ctrl.triggerAutoLoop(2, 3.19, 120, 12.2);
    expect(qAuto).toEqual({ active: true, inSec: 3.1, outSec: 4.1, beats: 2 });
  });

  it('tracks ghost position in Slip Mode and renames Hot Cues (max 16 chars, trimmed)', async () => {
    const mediaMock = {
      seek: vi.fn(async () => {}),
      play: vi.fn(async () => {}),
      pause: vi.fn(),
      setPlaybackRate: vi.fn()
    } as unknown as DualDeckMediaSync;
    const onPersist = vi.fn();
    const ctrl = new CueLoopTempoController('B', mediaMock, onPersist);
    ctrl.loadTrackState('vid-slip', [], null);
    ctrl.setTrackGrid(120, 0, 200);

    // Rename Hot Cue: trim + cap at 16 chars + persist
    await ctrl.triggerHotCue(1, 15.0);
    const renamed = ctrl.renameHotCue(1, '   Coro Principal Extra   ');
    expect(renamed?.label).toBe('Coro Principal E');
    expect(renamed?.label.length).toBe(16);
    expect(onPersist).toHaveBeenLastCalledWith(
      'vid-slip',
      [expect.objectContaining({ slot: 1, label: 'Coro Principal E' })],
      null
    );
    expect(ctrl.renameHotCue(2, 'Nada')).toBeNull();

    // Slip Mode: ghost clock advances by (nowMs - startedMs) * rate / 1000
    ctrl.setSlipEnabled(true);
    expect(ctrl.isSlipEnabled()).toBe(true);
    ctrl.startSlip(40.0, 1.05, 10_000);
    expect(ctrl.getSlipPosition(12_000)).toBe(42.1);
    const landed = await ctrl.endSlip(12_000, 200);
    expect(landed).toBe(42.1);
    expect(mediaMock.seek).toHaveBeenLastCalledWith(42.1);

    // Hot Cue in Slip Mode starts ghost clock only with slipTrigger while playing
    await ctrl.triggerHotCue(1, 60.0, 120, 200, 20_000, 1.0, { slipTrigger: true, isPaused: false });
    expect(mediaMock.seek).toHaveBeenLastCalledWith(15.0);
    expect(ctrl.getSlipPosition(21_000)).toBe(61.0);
    await ctrl.endSlip(21_500, 200);
    expect(mediaMock.seek).toHaveBeenLastCalledWith(61.5);

    // Hot Cue without slipTrigger (e.g. keyboard hotkey or click) does not stick slipGhostActive
    vi.mocked(mediaMock.seek).mockClear();
    await ctrl.triggerHotCue(1, 70.0, 120, 200, 30_000, 1.0);
    expect(ctrl.getSlipPosition(31_000)).toBeNull();
    expect(await ctrl.endSlip(31_000, 200)).toBeNull();

    // Hot Cue with slipTrigger while paused does not start slip ghost clock
    await ctrl.triggerHotCue(1, 75.0, 120, 200, 40_000, 1.0, { slipTrigger: true, isPaused: true });
    expect(ctrl.getSlipPosition(41_000)).toBeNull();
  });
});

