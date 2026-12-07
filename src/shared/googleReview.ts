import { z } from 'zod';

export const DEFAULT_GOOGLE_REVIEW_MESSAGE = '¿La estás pasando bien? Déjanos 5 estrellas en Google.';
export const GOOGLE_REVIEW_MAX_MESSAGE_LEN = 120;
export const GOOGLE_REVIEW_COOLDOWN_DISMISS_DAYS = 30;
export const GOOGLE_REVIEW_COOLDOWN_RATED_DAYS = 180;

export type GoogleReviewSource = 'ecosystem' | 'local';

export interface GoogleReviewConfig {
  enabled: boolean;
  url: string;
  message: string;
  source?: GoogleReviewSource;
}

export interface GuestGoogleReviewPayload {
  url: string;
  venueName: string;
  message: string;
  source: GoogleReviewSource;
}

const EXACT_GOOGLE_REVIEW_HOSTS = new Set(['g.page', 'search.google.com', 'maps.app.goo.gl']);
const GOOGLE_DOMAIN_RE = /^(?:[a-z0-9-]+\.)?google\.(?:com|net|org|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/**
 * Validates and normalizes an HTTPS Google review URL.
 * Rejects non-HTTPS schemes, embedded credentials, non-standard ports, and lookalike hosts.
 */
export function parseGoogleReviewUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port !== '') return null;

  const host = parsed.hostname.toLowerCase();
  if (EXACT_GOOGLE_REVIEW_HOSTS.has(host)) {
    return parsed.toString();
  }

  if (!GOOGLE_DOMAIN_RE.test(host)) return null;

  const path = parsed.pathname;
  if (path.startsWith('/maps') || path.startsWith('/search')) {
    return parsed.toString();
  }
  if (host.startsWith('maps.google.') && path === '/') {
    return parsed.toString();
  }

  return null;
}

/** Strips line breaks, collapses whitespace, and caps at 120 characters. */
export function sanitizeGoogleReviewMessage(raw?: string): string {
  if (typeof raw !== 'string') return DEFAULT_GOOGLE_REVIEW_MESSAGE;
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (!collapsed) return DEFAULT_GOOGLE_REVIEW_MESSAGE;
  return collapsed.slice(0, GOOGLE_REVIEW_MAX_MESSAGE_LEN).trim() || DEFAULT_GOOGLE_REVIEW_MESSAGE;
}

export const googleReviewSchema = z.object({
  enabled: z.boolean().default(false),
  url: z
    .string()
    .trim()
    .max(500)
    .default('')
    .transform((v) => parseGoogleReviewUrl(v) ?? ''),
  message: z
    .string()
    .max(300)
    .optional()
    .transform((v) => sanitizeGoogleReviewMessage(v)),
  source: z.enum(['ecosystem', 'local']).optional()
});

/**
 * Resolves the effective Google Review config with ecosystem taking priority over local
 * whenever the ecosystem has a valid Google review URL configured.
 */
export function resolveEffectiveGoogleReview(
  ecosystem: GoogleReviewConfig | null | undefined,
  local: GoogleReviewConfig | null | undefined
): GoogleReviewConfig | null {
  if (ecosystem) {
    const ecoUrl = parseGoogleReviewUrl(ecosystem.url);
    if (ecoUrl) {
      return {
        enabled: Boolean(ecosystem.enabled),
        url: ecoUrl,
        message: sanitizeGoogleReviewMessage(ecosystem.message),
        source: 'ecosystem'
      };
    }
  }

  if (local) {
    const localUrl = parseGoogleReviewUrl(local.url);
    return {
      enabled: Boolean(local.enabled) && Boolean(localUrl),
      url: localUrl ?? '',
      message: sanitizeGoogleReviewMessage(local.message),
      source: 'local'
    };
  }

  return null;
}
