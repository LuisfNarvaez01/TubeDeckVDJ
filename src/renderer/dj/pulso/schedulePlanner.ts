import type { Genre } from '../automix/genreLexicon';
import { ENERGY_PROFILE_LABEL, type EnergyProfile } from './energyCurve';

export interface PulsoScheduleSlot {
  id: string;
  label: string;
  /** Minute of day 0..1439 (e.g. 21:00 = 1260). */
  startMinute: number;
  /** Minute of day 0..1439. If `startMinute > endMinute`, the range crosses midnight (e.g. 22:00 a 02:00). */
  endMinute: number;
  /** One or more genres allowed in this time block. */
  genres: Genre[];
  /** Optional energy profile override while this schedule block is active. */
  energyProfile?: EnergyProfile;
  enabled: boolean;
  /** Optional guest-facing banner and quick genre chips on the QR page while active. */
  guestNoticeEnabled?: boolean;
  guestNoticeTitle?: string;
  guestNoticeBody?: string;
}

export interface GuestSlotMoment {
  title: string;
  body: string;
  genres: string[];
}

/** Builds the guest-facing moment banner for an active schedule slot, or null when disabled. */
export function buildGuestMomentFromSlot(slot: PulsoScheduleSlot | null | undefined): GuestSlotMoment | null {
  if (!slot || !slot.enabled || !slot.guestNoticeEnabled) return null;
  const genres = slot.genres
    .map((g) => GENRE_LABELS[g] ?? g)
    .filter((g) => g.length > 0 && g !== 'Mix')
    .slice(0, 6);
  const title = (slot.guestNoticeTitle ?? '').trim().slice(0, 60) || slot.label.trim().slice(0, 60);
  if (!title) return null;
  const fallbackBody = genres.length > 0 ? `Pide ${genres.slice(0, 3).join(', ')}` : '';
  const body = (slot.guestNoticeBody ?? '').trim().slice(0, 140) || fallbackBody;
  return { title, body, genres };
}

export const SELECTABLE_PULSO_GENRES: Exclude<Genre, 'otros'>[] = [
  'reggaeton',
  'salsa',
  'vallenato',
  'popular',
  'merengue',
  'bachata',
  'champeta',
  'cumbia',
  'pop-latino',
  'rap-hiphop',
  'electronica',
  'regional-mx',
  'rock-es',
  'pop-anglo',
  'balada'
];

export const GENRE_LABELS: Record<Genre, string> = {
  reggaeton: 'Reggaetón',
  'pop-latino': 'Pop Latino',
  salsa: 'Salsa',
  merengue: 'Merengue',
  bachata: 'Bachata',
  vallenato: 'Vallenato',
  popular: 'Popular',
  balada: 'Balada',
  'rock-es': 'Rock',
  'pop-anglo': 'Pop Anglo',
  electronica: 'Electrónica',
  'regional-mx': 'Regional',
  champeta: 'Champeta',
  'rap-hiphop': 'Rap / Hip-Hop',
  cumbia: 'Cumbia',
  otros: 'Mix'
};

export const GENRE_ARTIST_QUERIES: Record<Exclude<Genre, 'otros'>, readonly string[]> = {
  reggaeton: [
    'Karol G video oficial',
    'Bad Bunny video oficial',
    'Feid video oficial',
    'Daddy Yankee video oficial',
    'J Balvin video oficial',
    'Maluma video oficial'
  ],
  'pop-latino': [
    'Shakira video oficial',
    'Sebastian Yatra video oficial',
    'Camilo video oficial',
    'Juanes video oficial',
    'Morat video oficial'
  ],
  salsa: [
    'Marc Anthony video oficial',
    'Grupo Niche video oficial',
    'Joe Arroyo salsa',
    'Frankie Ruiz salsa',
    'Willie Colon salsa',
    'Gilberto Santa Rosa video oficial'
  ],
  merengue: [
    'Elvis Crespo video oficial',
    'Olga Tanon merengue',
    'Eddy Herrera merengue',
    'Sergio Vargas merengue',
    'Wilfrido Vargas merengue'
  ],
  bachata: [
    'Romeo Santos video oficial',
    'Aventura bachata oficial',
    'Prince Royce video oficial',
    'Juan Luis Guerra bachata',
    'Zacarias Ferreira bachata'
  ],
  vallenato: [
    'Diomedes Diaz vallenato',
    'Carlos Vives video oficial',
    'Silvestre Dangond video oficial',
    'Binomio de Oro vallenato',
    'Jorge Celedon video oficial'
  ],
  popular: [
    'Yeison Jimenez video oficial',
    'Jessi Uribe video oficial',
    'Paola Jara video oficial',
    'Dario Gomez musica popular',
    'Pipe Bueno video oficial',
    'Luis Alfonso video oficial'
  ],
  balada: [
    'Luis Miguel video oficial',
    'Sin Bandera video oficial',
    'Camila video oficial',
    'Reik video oficial',
    'Ricardo Arjona video oficial'
  ],
  'rock-es': [
    'Soda Stereo oficial',
    'Enanitos Verdes rock',
    'Heroes del Silencio oficial',
    'Mana video oficial',
    'Aterciopelados oficial'
  ],
  'pop-anglo': [
    'Dua Lipa official video',
    'The Weeknd official video',
    'Bruno Mars official video',
    'Coldplay official video',
    'Rihanna official video',
    'Ed Sheeran official video'
  ],
  electronica: [
    'Calvin Harris official video',
    'David Guetta official video',
    'Avicii official video',
    'Tiesto official video',
    'Martin Garrix official video'
  ],
  'regional-mx': [
    'Christian Nodal video oficial',
    'Peso Pluma video oficial',
    'Grupo Frontera video oficial',
    'Carin Leon video oficial',
    'Banda MS video oficial'
  ],
  champeta: [
    'Mr Black champeta video oficial',
    'Kevin Florez champeta',
    'Twister El Rey champeta',
    'Bazurto All Stars champeta',
    'Papo Man champeta'
  ],
  'rap-hiphop': [
    'Nanpa Basico video oficial',
    'Canserbero oficial',
    'Alcolirykoz oficial',
    'Residente video oficial',
    'Nach rap oficial'
  ],
  cumbia: [
    'Los Angeles Azules video oficial',
    'Sonora Dinamita cumbia',
    'Pastor Lopez cumbia',
    'Rodolfo Aicardi cumbia',
    'Los Hispanos cumbia'
  ]
};

export const GENRE_SEARCH_QUERIES: Record<Exclude<Genre, 'otros'>, string> = Object.fromEntries(
  Object.entries(GENRE_ARTIST_QUERIES).map(([genre, queries]) => [genre, queries[0]])
) as Record<Exclude<Genre, 'otros'>, string>;

/** Rotates through real iconic artists per genre so Pulso finds standalone tracks instead of mixes/compilations. */
export function pickGenreSearchQuery(
  genre: Exclude<Genre, 'otros'>,
  random: () => number = Math.random
): string {
  const list = GENRE_ARTIST_QUERIES[genre];
  if (!list || list.length === 0) return `${genre} video oficial`;
  const idx = Math.floor(Math.min(0.9999, Math.max(0, random())) * list.length);
  return list[idx];
}

const VALID_GENRE_SET = new Set<Genre>(SELECTABLE_PULSO_GENRES);
const VALID_PROFILE_SET = new Set<EnergyProfile>(
  Object.keys(ENERGY_PROFILE_LABEL) as EnergyProfile[]
);

export function minutesOfDay(nowMs: number): number {
  const d = new Date(nowMs);
  return d.getHours() * 60 + d.getMinutes();
}

export function isMinuteInRange(minute: number, startMinute: number, endMinute: number): boolean {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  const s = ((Math.floor(startMinute) % 1440) + 1440) % 1440;
  const e = ((Math.floor(endMinute) % 1440) + 1440) % 1440;
  if (s === e) return true;
  if (s < e) return m >= s && m < e;
  return m >= s || m < e;
}

export function getActiveScheduleSlot(
  slots: PulsoScheduleSlot[],
  nowMs: number = Date.now()
): PulsoScheduleSlot | null {
  if (!Array.isArray(slots) || slots.length === 0) return null;
  const min = minutesOfDay(nowMs);
  for (const slot of slots) {
    if (!slot?.enabled || !Array.isArray(slot.genres) || slot.genres.length === 0) continue;
    if (isMinuteInRange(min, slot.startMinute, slot.endMinute)) {
      return slot;
    }
  }
  return null;
}

/**
 * Chooses the next genre within an active schedule slot:
 * - Single genre: stays on that genre.
 * - Multiple genres: rotates to a different genre in `slot.genres`, preferring the least recently played.
 */
export function chooseScheduledNextGenre(
  slot: PulsoScheduleSlot,
  currentGenre: Genre,
  recentGenres: Genre[],
  random: () => number = Math.random
): Genre {
  const valid = slot.genres.filter((g) => VALID_GENRE_SET.has(g));
  if (valid.length === 0) return 'reggaeton';
  if (valid.length === 1) return valid[0];

  const others = valid.filter((g) => g !== currentGenre);
  const pool = others.length > 0 ? others : valid;

  // Score each candidate by how long ago it appeared in `recentGenres` (higher = longer ago / never).
  const scored = pool.map((genre) => {
    let stepsAgo = recentGenres.length + 1;
    for (let i = recentGenres.length - 1; i >= 0; i -= 1) {
      if (recentGenres[i] === genre) {
        stepsAgo = recentGenres.length - 1 - i;
        break;
      }
    }
    return { genre, stepsAgo };
  });
  const maxSteps = Math.max(...scored.map((s) => s.stepsAgo));
  const tied = scored.filter((s) => s.stepsAgo === maxSteps).map((s) => s.genre);
  const idx = Math.floor(Math.min(0.9999, Math.max(0, random())) * tied.length);
  return tied[idx];
}

export function formatMinuteHHMM(minute: number): string {
  const m = ((Math.floor(minute) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function parseHHMMToMinute(hhmm: string, fallback = 0): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return fallback;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isFinite(hh) || !Number.isFinite(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return fallback;
  }
  return hh * 60 + mm;
}

export function sanitizeScheduleSlots(raw: unknown): PulsoScheduleSlot[] {
  if (!Array.isArray(raw)) return [];
  const out: PulsoScheduleSlot[] = [];
  raw.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const rawGenres = Array.isArray(obj.genres) ? obj.genres : [];
    const genres: Genre[] = [];
    for (const g of rawGenres) {
      if (VALID_GENRE_SET.has(g as Genre) && !genres.includes(g as Genre)) {
        genres.push(g as Genre);
      }
    }
    if (genres.length === 0) return;

    const startMinute =
      typeof obj.startMinute === 'number' && Number.isFinite(obj.startMinute)
        ? Math.max(0, Math.min(1439, Math.floor(obj.startMinute)))
        : 0;
    const endMinute =
      typeof obj.endMinute === 'number' && Number.isFinite(obj.endMinute)
        ? Math.max(0, Math.min(1439, Math.floor(obj.endMinute)))
        : 0;
    const label =
      typeof obj.label === 'string' && obj.label.trim().length > 0
        ? obj.label.trim().slice(0, 40)
        : `Horario ${idx + 1}`;
    const id =
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `slot-${idx + 1}`;
    const energyProfile = VALID_PROFILE_SET.has(obj.energyProfile as EnergyProfile)
      ? (obj.energyProfile as EnergyProfile)
      : undefined;
    const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
    const guestNoticeEnabled = typeof obj.guestNoticeEnabled === 'boolean' ? obj.guestNoticeEnabled : undefined;
    const guestNoticeTitle =
      typeof obj.guestNoticeTitle === 'string' ? obj.guestNoticeTitle.trim().slice(0, 60) : undefined;
    const guestNoticeBody =
      typeof obj.guestNoticeBody === 'string' ? obj.guestNoticeBody.trim().slice(0, 140) : undefined;

    out.push({
      id,
      label,
      startMinute,
      endMinute,
      genres,
      ...(energyProfile ? { energyProfile } : {}),
      enabled,
      ...(guestNoticeEnabled !== undefined ? { guestNoticeEnabled } : {}),
      ...(guestNoticeTitle ? { guestNoticeTitle } : {}),
      ...(guestNoticeBody ? { guestNoticeBody } : {})
    });
  });
  return out;
}

export function createDefaultBarSchedule(): PulsoScheduleSlot[] {
  return [
    {
      id: 'bar-tardeo',
      label: 'Tardeo',
      startMinute: 17 * 60,
      endMinute: 21 * 60,
      genres: ['vallenato', 'popular', 'pop-latino'],
      energyProfile: 'warmup',
      enabled: true,
      guestNoticeEnabled: false,
      guestNoticeTitle: '¡Tardeo en vivo!',
      guestNoticeBody: 'Pide tu vallenato, popular o pop latino favorito.'
    },
    {
      id: 'bar-fiesta',
      label: 'Calentamiento',
      startMinute: 21 * 60,
      endMinute: 0,
      genres: ['salsa', 'merengue', 'bachata'],
      energyProfile: 'auto',
      enabled: true,
      guestNoticeEnabled: false,
      guestNoticeTitle: '¡Empieza el baile!',
      guestNoticeBody: 'Pide tu salsa, merengue o bachata favorita.'
    },
    {
      id: 'bar-pico',
      label: 'Hora pico',
      startMinute: 0,
      endMinute: 3 * 60,
      genres: ['reggaeton', 'champeta', 'electronica'],
      energyProfile: 'peak',
      enabled: true,
      guestNoticeEnabled: false,
      guestNoticeTitle: '¡Hora loca!',
      guestNoticeBody: 'Pide reggaetón, champeta o electrónica para prender la pista.'
    }
  ];
}
