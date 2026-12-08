import type { Genre } from '../automix/genreOf';

export type EnergyProfile = 'auto' | 'warmup' | 'peak' | 'closing';

export const ENERGY_PROFILE_LABEL: Record<EnergyProfile, string> = {
  auto: 'Auto',
  warmup: 'Suave',
  peak: 'Fiesta',
  closing: 'Remate'
};

/** Explicit base energy (1 = chill/low, 5 = high-energy peak) for every genre in genreOf.ts. */
export const GENRE_ENERGY: Record<Genre, number> = {
  balada: 1,
  popular: 2,
  vallenato: 3,
  'rock-es': 3,
  bachata: 3,
  'pop-latino': 3,
  'pop-anglo': 3,
  'regional-mx': 3,
  salsa: 4,
  merengue: 4,
  reggaeton: 4,
  champeta: 5,
  'rap-hiphop': 3,
  cumbia: 4,
  electronica: 5,
  otros: 3
};

/** Target energy (1..5) according to profile and hour of day (0..23) in 'auto' mode. */
export function targetEnergyFor(profile: EnergyProfile, hourOfDay: number): number {
  if (profile === 'warmup') return 2.0;
  if (profile === 'peak') return 4.5;
  if (profile === 'closing') return 2.8;

  const h = ((Math.floor(hourOfDay) % 24) + 24) % 24;
  // 16:00 - 19:59: warm-up
  if (h >= 16 && h < 20) return 2.2;
  // 20:00 - 23:59: progressive ramp up toward dancefloor peak
  if (h >= 20) return Number((3.2 + (h - 20) * 0.4).toFixed(2));
  // 00:00 - 00:59: peak
  if (h === 0) return 4.5;
  // 01:00 - 05:59: high hits + closing wind-down
  if (h >= 1 && h < 6) return h === 1 ? 4.2 : h === 2 ? 3.7 : 3.1;
  // 06:00 - 15:59: daytime background
  return 2.4;
}

/** Score adjustment in [-0.20, +0.20] favoring genres aligned with the current energy target. */
export function energyFitScore(genre: Genre, profile: EnergyProfile, hourOfDay: number): number {
  const base = GENRE_ENERGY[genre] ?? 3;
  const target = targetEnergyFor(profile, hourOfDay);
  const diff = Math.abs(base - target);
  return Math.max(-0.2, Math.min(0.2, Number((0.2 - diff * 0.1).toFixed(3))));
}
