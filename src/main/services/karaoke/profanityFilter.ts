/**
 * Word filter for names and texts that end up on Screen 2 (es-CO + en). Normalises accents,
 * leet digits/symbols and repeated letters, so "P3ND3JOOO" or "p u t a" are caught, while
 * whole-word matching keeps "ridículo" or "Scunthorpe" safe.
 */

const TERMS = [
  // es-CO
  'puta', 'puto', 'putas', 'putos', 'hijueputa', 'hijoputa', 'gonorrea', 'malparido', 'malparida', 'pendejo', 'pendeja',
  'marica', 'maricon', 'mierda', 'verga', 'carechimba', 'careverga', 'mamaverga', 'culo', 'cono', 'cabron', 'joder', 'jodete',
  'pirobo', 'piroba', 'gilipollas', 'zorra', 'perra', 'prostituta', 'hpta', 'hdp', 'ctm', 'csm', 'hptas', 'follar', 'coger',
  'violador', 'violar', 'nazi',
  // en
  'fuck', 'fucker', 'fucking', 'motherfucker', 'shit', 'bitch', 'asshole', 'ass', 'cunt', 'dick', 'pussy', 'nigger', 'nigga',
  'faggot', 'fag', 'whore', 'slut', 'bastard', 'cock', 'retard', 'rape', 'rapist', 'porn'
];
/** Terms that are common words in another reading; only blocked as a whole word with exact spelling. */
const EXACT_ONLY = new Set(['coger', 'cono', 'ass', 'cock', 'dick', 'fag', 'nazi', 'rape', 'violar']);

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's', '!': 'i', '€': 'e' };

/** Lowercase, no accents, leet mapped to letters. Keeps spaces and letters only. */
export function normalizeForFilter(text: string): string {
  const base = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  let out = '';
  for (const ch of base) {
    if (LEET[ch]) out += LEET[ch];
    else if (/[a-z]/.test(ch) || ch === 'ñ') out += ch === 'ñ' ? 'n' : ch;
    else out += ' ';
  }
  return out;
}

function termRegex(term: string): RegExp {
  // each letter may repeat ("puuuta"), but double letters of the term stay double ("perra" != "pera")
  const body = [...term].map((c) => `${c}+`).join('');
  return new RegExp(`^${body}(s|es)?$`);
}
const REGEXES = TERMS.filter((t) => !EXACT_ONLY.has(t)).map(termRegex);
const EXACT = new Set(TERMS.filter((t) => EXACT_ONLY.has(t)));
const LONG = TERMS.filter((t) => t.length >= 6).map((t) => new RegExp([...t].map((c) => `${c}+`).join('')));

function tokenIsBad(norm: string): boolean {
  return REGEXES.some((r) => r.test(norm)) || EXACT.has(norm);
}

export function containsProfanity(text: string): boolean {
  const norm = normalizeForFilter(text);
  const tokens = norm.split(/\s+/).filter(Boolean);
  if (tokens.some(tokenIsBad)) return true;
  // "f u c k", "m.i.e.r.d.a": runs of single letters are read as one word
  let run = '';
  for (const t of [...tokens, '']) {
    if (t.length === 1) run += t;
    else {
      if (run.length >= 3 && tokenIsBad(run)) return true;
      run = '';
    }
  }
  // letters spaced out or separated by symbols: "p.u.t.a" / "m i e r d a" (long terms only)
  const squashed = tokens.join('');
  return LONG.some((r) => r.test(squashed));
}

/** Replaces each offending word by asterisks (keeps the rest of the text). */
export function maskProfanity(text: string): string {
  return text
    .split(/(\s+)/)
    .map((part) => (part.trim() && containsProfanityToken(part) ? '*'.repeat(Math.min(part.length, 6)) : part))
    .join('');
}

function containsProfanityToken(part: string): boolean {
  const norm = normalizeForFilter(part).replace(/\s+/g, '');
  return norm.length > 0 && tokenIsBad(norm);
}

export type CleanName = { ok: true; name: string } | { ok: false; error: string };

/** Singer name: trimmed, single spaces, at most 20 characters, no offensive words. */
export function cleanSingerName(raw: unknown): CleanName {
  const name = (typeof raw === 'string' ? raw : '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 20).trim();
  if (name.length < 1) return { ok: false, error: 'Escribe tu nombre para cantar.' };
  if (containsProfanity(name)) return { ok: false, error: 'Ese nombre no está permitido. Usa otro.' };
  return { ok: true, name };
}
