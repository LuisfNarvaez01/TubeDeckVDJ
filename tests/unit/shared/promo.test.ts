import { describe, expect, it } from 'vitest';
import {
  activeCard,
  cleanPromosConfig,
  defaultPromosConfig,
  pickCloudPromo,
  pickLocalPromo,
  scheduleMatches,
  type Flyer,
  type PromosConfig
} from '../../../src/shared/promo';

const PNG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
function flyer(over: Partial<Flyer> = {}): Flyer {
  return { id: 'flyer00001', title: '', dataUrl: PNG, enabled: true, days: [], from: '00:00', to: '00:00', ...over };
}
function cfg(over: Partial<PromosConfig> = {}): PromosConfig {
  return { ...defaultPromosConfig(), ...over };
}
// 2026-12-04 is a Friday (day 5)
const at = (h: number, m = 0, dayOffset = 0): Date => new Date(2026, 11, 4 + dayOffset, h, m);

describe('scheduleMatches', () => {
  it('no days and equal times means always', () => {
    expect(scheduleMatches(flyer(), at(3))).toBe(true);
  });
  it('limits days and hours (vie-sáb 20:00-23:00)', () => {
    const f = flyer({ days: [5, 6], from: '20:00', to: '23:00' });
    expect(scheduleMatches(f, at(21))).toBe(true);
    expect(scheduleMatches(f, at(19, 59))).toBe(false);
    expect(scheduleMatches(f, at(23))).toBe(false);
    expect(scheduleMatches(f, at(21, 0, 1))).toBe(true); // Saturday
    expect(scheduleMatches(f, at(21, 0, 2))).toBe(false); // Sunday
  });
  it('a window that crosses midnight belongs to the day it started', () => {
    const f = flyer({ days: [5], from: '22:00', to: '02:00' });
    expect(scheduleMatches(f, at(23))).toBe(true);
    expect(scheduleMatches(f, at(1, 0, 1))).toBe(true); // Saturday 01:00, started Friday
    expect(scheduleMatches(f, at(1))).toBe(false); // Friday 01:00 started Thursday
  });
});

describe('promo selection', () => {
  const card = { enabled: true, type: '2x1' as const, title: '2x1 en cervezas', detail: 'Hoy', code: 'ABC', until: '', accent: '#22e1f0' };
  it('none configured gives null', () => {
    expect(pickLocalPromo(defaultPromosConfig(), at(21))).toBeNull();
    expect(pickCloudPromo(defaultPromosConfig(), at(21))).toBeNull();
  });
  it('an active flyer beats the card on the local network', () => {
    const c = cfg({ flyers: [flyer({ title: 'Viernes' })], card });
    expect(pickLocalPromo(c, at(21))).toEqual({ kind: 'flyer', id: 'flyer00001', title: 'Viernes' });
  });
  it('falls back to the card when the flyer is off or out of schedule', () => {
    const off = cfg({ flyers: [flyer({ enabled: false })], card });
    expect(pickLocalPromo(off, at(21))).toMatchObject({ kind: 'card', title: '2x1 en cervezas', code: 'ABC' });
    const later = cfg({ flyers: [flyer({ days: [6] })], card });
    expect(pickLocalPromo(later, at(21))?.kind).toBe('card');
  });
  it('the cloud only ever gets the card, never an image', () => {
    const c = cfg({ flyers: [flyer()], card });
    const p = pickCloudPromo(c, at(21));
    expect(p?.kind).toBe('card');
    expect(JSON.stringify(p)).not.toContain('base64');
    expect(pickCloudPromo(cfg({ flyers: [flyer()] }), at(21))).toBeNull();
  });
  it('an expired or untitled card is not shown', () => {
    expect(activeCard(cfg({ card: { ...card, until: '2026-12-03' } }), at(21))).toBeNull();
    expect(activeCard(cfg({ card: { ...card, until: '2026-12-04' } }), at(23, 30))).not.toBeNull();
    expect(activeCard(cfg({ card: { ...card, title: ' ' } }), at(21))).toBeNull();
  });
  it('limits the card fields to the contract (title 60, detail 140, code 24)', () => {
    const parsed = cleanPromosConfig({ card: { ...card, title: 'x'.repeat(200) } });
    expect(parsed.card.title).toBe(defaultPromosConfig().card.title); // invalid -> defaults
  });
});

describe('cleanPromosConfig', () => {
  it('survives garbage and keeps the valid flyers', () => {
    expect(cleanPromosConfig(null)).toEqual(defaultPromosConfig());
    expect(cleanPromosConfig('x')).toEqual(defaultPromosConfig());
    const c = cleanPromosConfig({ flyers: [flyer(), { id: 'bad' }] });
    expect(c.flyers).toHaveLength(1);
  });
});
