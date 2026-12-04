import { describe, expect, it } from 'vitest';
import { cleanSingerName, containsProfanity, maskProfanity } from '../../../src/main/services/karaoke/profanityFilter';

describe('profanity filter (es-CO + en)', () => {
  it('catches plain, accented, leet and repeated spellings', () => {
    for (const bad of ['puta', 'MALPARIDO', 'p3nd3jo', 'pu7a', 'mierrrda', 'puuuuta', 'f u c k', 'm.i.e.r.d.a', 'hijueputa', 'fvck'.replace('v', 'u'), 'Sh1t', 'GONORREA']) {
      expect(containsProfanity(bad), bad).toBe(true);
    }
  });

  it('keeps ordinary names and words', () => {
    for (const ok of ['Ana', 'María José', 'Carlos Pérez', 'Pera', 'Ridículo', 'Scunthorpe', 'Classic', 'Cuadro', 'Pepe', 'Juan D.']) {
      expect(containsProfanity(ok), ok).toBe(false);
    }
  });

  it('masks only the offending words', () => {
    expect(maskProfanity('hola puta madre')).toBe('hola **** madre');
    expect(maskProfanity('Ana y Luis')).toBe('Ana y Luis');
  });

  it('cleans singer names: 20 characters, no markup, no insults', () => {
    expect(cleanSingerName('  Ana   María  ')).toEqual({ ok: true, name: 'Ana María' });
    const long = cleanSingerName('A'.repeat(40));
    expect(long.ok && long.name.length).toBe(20);
    const tag = cleanSingerName('<b>Ana</b>');
    expect(tag.ok && /[<>]/.test(tag.name)).toBe(false);
    expect(cleanSingerName('   ').ok).toBe(false);
    expect(cleanSingerName('Gonorrea')).toMatchObject({ ok: false });
    expect(cleanSingerName(42).ok).toBe(false);
  });
});
