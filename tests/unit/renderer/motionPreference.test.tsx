// @vitest-environment jsdom
import { act, renderHook, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useMotionPreference } from '../../../src/renderer/motion/useMotionPreference';
import { useMotionStore } from '../../../src/renderer/motion/motionLevel';

beforeEach(() => useMotionStore.setState({ saved: null, prefersReduced: false, level: 'completo' }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); delete document.documentElement.dataset.motion; });

it('loads saved motion before the booth is mounted and follows system reduction', async () => {
  let listener: (() => void) | undefined;
  const mq = { matches: false, addEventListener: vi.fn((_event, fn) => { listener = fn; }), removeEventListener: vi.fn() };
  vi.stubGlobal('matchMedia', () => mq);
  vi.stubGlobal('tubedeckAPI', { getSetting: vi.fn().mockResolvedValue({ success: true, data: 'apagado' }) });
  const { unmount } = renderHook(useMotionPreference);
  await waitFor(() => expect(document.documentElement.dataset.motion).toBe('apagado'));
  act(() => { useMotionStore.getState().setSaved('completo'); mq.matches = true; listener?.(); });
  expect(document.documentElement.dataset.motion).toBe('suave');
  unmount();
  expect(mq.removeEventListener).toHaveBeenCalledWith('change', listener);
});

it('ignores a setting response after unmount', async () => {
  let resolve!: (value: unknown) => void;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('tubedeckAPI', { getSetting: () => new Promise((r) => { resolve = r; }) });
  const { unmount } = renderHook(useMotionPreference);
  expect(document.documentElement.dataset.motion).toBe('apagado');
  unmount();
  await act(async () => resolve({ success: true, data: 'apagado' }));
  expect(useMotionStore.getState().saved).toBeNull();
});
