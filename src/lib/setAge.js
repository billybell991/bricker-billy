// How old a set is, from the year BrickLink says it was released (public/set_years.json, filled in by the daily sync).
// BrickLink doesn't say whether a set is retired, so this is only a hint: sets a few years old usually are.

export const OLDER_AFTER_YEARS = 3;

/** { year, years, older, text } or null when the year isn't known. */
export function setAge(year, now = new Date()) {
  const y = Number(year);
  if (!(y >= 1949)) return null;
  const years = Math.max(0, now.getUTCFullYear() - y);
  const older = years >= OLDER_AFTER_YEARS;
  return { year: y, years, older, text: years === 0 ? `Released ${y}` : `Released ${y} · ${years} yr${years === 1 ? "" : "s"} old` };
}
