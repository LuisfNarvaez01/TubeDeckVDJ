/**
 * Reads a YouTube views label as a number: "1,2 M de vistas", "1.2M views",
 * "345 mil vistas", "1.234.567 vistas". Returns null when there is no number.
 */
export function parseViews(text: string | undefined | null): number | null {
  if (!text) return null;
  const s = text.toLowerCase().replace(/ /g, ' ').trim();
  const m = s.match(/(\d[\d.,\s]*)\s*(mil millones|millones|millón|mill\.?|miles|mil|bn|b|m|k)?\b/);
  if (!m) return null;
  const unit = m[2] ?? '';
  let raw = m[1].replace(/\s/g, '');
  let value: number;
  if (unit) {
    // With a unit the number is a short decimal: "1,2" / "1.2" (never a thousands separator).
    value = Number(raw.replace(',', '.'));
  } else {
    // No unit: "1.234.567" / "1,234,567" are thousands separators.
    const groups = raw.split(/[.,]/);
    const grouped = groups.length > 1 && groups.slice(1).every((g) => g.length === 3);
    raw = grouped ? groups.join('') : raw.replace(',', '.');
    value = Number(raw);
  }
  if (!Number.isFinite(value)) return null;
  const mult =
    unit === 'mil millones' || unit === 'bn' || unit === 'b'
      ? 1e9
      : /^(m|millones|millón|mill\.?)$/.test(unit)
        ? 1e6
        : unit === 'mil' || unit === 'miles' || unit === 'k'
          ? 1e3
          : 1;
  return Math.round(value * mult);
}
