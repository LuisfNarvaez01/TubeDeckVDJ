import { describe, expect, it } from 'vitest';
import { BpmAndWaveformEngine } from '../../../src/renderer/dj/BpmAndWaveformEngine';
import { bpmConfidenceForEstimate, planPulsoTransition } from '../../../src/renderer/dj/pulso/transitionPlanner';
import { useDeckStore } from '../../../src/renderer/store/useDeckStore';
import type { YouTubeTrack } from '../../../src/shared/types';
const track = (videoId: string): YouTubeTrack => ({ videoId, title: 'Titanium', channel: 'David Guetta', durationSec: 180, thumbnailUrl: '', isLive: false });
const plan = () => {
  const { A, B } = useDeckStore.getState().decks;
  return planPulsoTransition(
    { title: A.track?.title, channel: A.track?.channel, bpm: A.bpm, bpmConfidence: A.bpmConfidence },
    { title: B.track?.title, channel: B.track?.channel, bpm: B.bpm, bpmConfidence: B.bpmConfidence }
  );
};

describe('runtime BPM evidence follows the loaded song', () => {
  it('resets confidence on new track and unload, and never upgrades old metadata', () => {
    const patch = useDeckStore.getState().setDeckPatch;
    patch('A', { track: track('first000001'), bpm: 120, bpmConfidence: 1 });
    patch('B', { track: track('first000002'), bpm: 120, bpmConfidence: 1 });
    expect(plan().strategy).toBe('eq-swap');
    patch('A', { currentTimeSec: 10 });
    expect(useDeckStore.getState().decks.A.bpmConfidence).toBe(1);
    patch('A', { track: track('new00000001'), bpm: 120 });
    expect(useDeckStore.getState().decks.A.bpmConfidence).toBeNull();
    expect(plan().strategy).toBe('smooth-fade');
    patch('A', { bpmConfidence: 1 });
    patch('A', { track: null, bpm: null });
    expect(useDeckStore.getState().decks.A.bpmConfidence).toBeNull();
  });

  it('uses real detector evidence and explicitly confirmed manual BPM in the planner', () => {
    const engine = new BpmAndWaveformEngine();
    const detected = engine.estimateBpmFromEnergyHistory(Array.from({ length: 400 }, (_, i) => i % 25 === 0 ? 1 : 0.1), 0.02)!;
    const patch = useDeckStore.getState().setDeckPatch;
    patch('A', { track: track('detect00001'), bpm: detected.bpm, bpmConfidence: detected.confidence });
    engine.recordTap(0);
    const tapped = engine.recordTap(500)!;
    patch('B', { track: track('manual00001'), bpm: tapped, bpmConfidence: 1 });
    expect(plan().strategy).toBe('eq-swap');
    patch('A', { bpmConfidence: 0.1 });
    expect(plan().operatorNote).toBe('Fundido sin BPM');
    patch('A', { bpm: engine.adjustHalfDouble(detected.bpm, 0.5), bpmConfidence: 1 });
    expect(plan().strategy).toBe('eq-swap');
    patch('A', { bpm: detected.bpm, bpmConfidence: null });
    expect(plan().strategy).toBe('smooth-fade');
  });
  it('confirms cached tempo only when fresh evidence agrees, including half/double time', () => {
    const estimate = { bpm: 120, confidence: 0.8 };
    expect(bpmConfidenceForEstimate(120, estimate)).toBe(0.8);
    expect(bpmConfidenceForEstimate(60, estimate)).toBe(0.8);
    expect(bpmConfidenceForEstimate(240, estimate)).toBe(0.8);
    expect(bpmConfidenceForEstimate(100, estimate)).toBe(0);
    expect(bpmConfidenceForEstimate(120, { ...estimate, confidence: NaN })).toBe(0);
  });

});
