/**
 * "Promos del negocio": flyers (images with a schedule) and a generated card. Pure logic
 * shared by the main process (phone page, cloud info), the settings panel and Screen 2.
 * Contract: PromoCard goes to the cloud; a flyer only travels on the venue WiFi.
 */
import { z } from 'zod';

export type PromoType = '2x1' | 'percent' | 'coupon' | 'happyhour' | 'text';
export const PROMO_TYPES: PromoType[] = ['2x1', 'percent', 'coupon', 'happyhour', 'text'];

export const PROMO_TYPE_LABEL: Record<PromoType, string> = {
  '2x1': '2x1',
  percent: '% de descuento',
  coupon: 'Cupón',
  happyhour: 'Happy hour',
  text: 'Texto libre'
};

/** Short label drawn on the card's badge. */
export const PROMO_BADGE: Record<PromoType, string> = {
  '2x1': '2x1',
  percent: 'DESCUENTO',
  coupon: 'CUPÓN',
  happyhour: 'HAPPY HOUR',
  text: 'PROMO'
};

export interface PromoCard {
  kind: 'card';
  type: PromoType;
  title: string;
  detail: string;
  code?: string;
  until?: string;
  accent?: string;
}

export interface FlyerPromo {
  kind: 'flyer';
  id: string;
  title?: string;
}

export const MAX_FLYERS = 6;
export const MAX_FLYER_DATA_URL = 700_000;
export const FLYER_DATA_URL = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

export const FlyerSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{6,24}$/),
  title: z.string().trim().max(60).default(''),
  dataUrl: z.string().max(MAX_FLYER_DATA_URL).regex(FLYER_DATA_URL),
  enabled: z.boolean().default(true),
  /** Days 0 (Sunday) to 6 (Saturday); empty = every day. */
  days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  /** Same time for both = all day; "to" earlier than "from" crosses midnight. */
  from: z.string().regex(HHMM).default('00:00'),
  to: z.string().regex(HHMM).default('00:00')
});
export type Flyer = z.infer<typeof FlyerSchema>;

export const PromoCardConfigSchema = z.object({
  enabled: z.boolean().default(false),
  type: z.enum(['2x1', 'percent', 'coupon', 'happyhour', 'text']).default('2x1'),
  title: z.string().trim().max(60).default(''),
  detail: z.string().trim().max(140).default(''),
  code: z.string().trim().max(24).default(''),
  /** Last day it is valid (YYYY-MM-DD); empty = no end. */
  until: z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).default(''),
  accent: z.string().regex(HEX).default('#22e1f0')
});
export type PromoCardConfig = z.infer<typeof PromoCardConfigSchema>;

export const PromosConfigSchema = z.object({
  flyers: z.array(FlyerSchema).max(MAX_FLYERS).default([]),
  card: PromoCardConfigSchema.default(() => PromoCardConfigSchema.parse({})),
  /** Show the active promo on Screen 2. */
  screenEnabled: z.boolean().default(true),
  /** Minutes between appearances on Screen 2. */
  everyMin: z.number().int().min(2).max(60).default(10)
});
export type PromosConfig = z.infer<typeof PromosConfigSchema>;

export const PROMOS_SETTING_KEY = 'promos';

export function defaultPromosConfig(): PromosConfig {
  return PromosConfigSchema.parse({});
}

/** What was saved, or the defaults when it is missing or damaged. */
export function cleanPromosConfig(raw: unknown): PromosConfig {
  const parsed = PromosConfigSchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  // keep what still validates (one bad flyer must not wipe the rest)
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const flyers = Array.isArray(obj.flyers)
    ? obj.flyers.flatMap((f) => {
        const r = FlyerSchema.safeParse(f);
        return r.success ? [r.data] : [];
      })
    : [];
  const rest = PromosConfigSchema.safeParse({ ...obj, flyers: flyers.slice(0, MAX_FLYERS) });
  return rest.success ? rest.data : defaultPromosConfig();
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Does the flyer's day/time window include `date` (venue local time)? */
export function scheduleMatches(f: Pick<Flyer, 'days' | 'from' | 'to'>, date: Date): boolean {
  const day = date.getDay();
  const prev = (day + 6) % 7;
  const every = f.days.length === 0;
  const has = (d: number): boolean => every || f.days.includes(d);
  const from = toMinutes(f.from);
  const to = toMinutes(f.to);
  const now = date.getHours() * 60 + date.getMinutes();
  if (from === to) return has(day);
  if (from < to) return has(day) && now >= from && now < to;
  // crosses midnight: the evening belongs to `day`, the early hours to the day before
  return (has(day) && now >= from) || (has(prev) && now < to);
}

export function activeFlyer(cfg: PromosConfig, date: Date): Flyer | null {
  return cfg.flyers.find((f) => f.enabled && scheduleMatches(f, date)) ?? null;
}

function endOfDay(isoDay: string): number {
  const [y, m, d] = isoDay.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

/** The generated card, when it is on, has a title and has not expired. */
export function activeCard(cfg: PromosConfig, date: Date): PromoCard | null {
  const c = cfg.card;
  if (!c.enabled || !c.title.trim()) return null;
  if (c.until && endOfDay(c.until) < date.getTime()) return null;
  const card: PromoCard = { kind: 'card', type: c.type, title: c.title.trim().slice(0, 60), detail: c.detail.trim().slice(0, 140) };
  if (c.code.trim()) card.code = c.code.trim().slice(0, 24);
  if (c.until) card.until = new Date(endOfDay(c.until)).toISOString();
  if (HEX.test(c.accent)) card.accent = c.accent.toLowerCase();
  return card;
}

/** Venue WiFi: an active flyer beats the card; nothing configured gives null. */
export function pickLocalPromo(cfg: PromosConfig, date: Date): FlyerPromo | PromoCard | null {
  const flyer = activeFlyer(cfg, date);
  if (flyer) return flyer.title ? { kind: 'flyer', id: flyer.id, title: flyer.title } : { kind: 'flyer', id: flyer.id };
  return activeCard(cfg, date);
}

/** Cloud: only the card travels (never an image). */
export function pickCloudPromo(cfg: PromosConfig, date: Date): PromoCard | null {
  return activeCard(cfg, date);
}

export function newFlyerId(): string {
  return Math.random().toString(36).slice(2, 10).padEnd(8, '0');
}

export const DAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
