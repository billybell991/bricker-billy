// Canada Post domestic Lettermail, paid with stamps. Rates in cents, in force since 2025-01-13 and unchanged through 2026.
// Standard: up to 245 x 156 x 5 mm. Oversize: up to 380 x 270 x 20 mm. Heavier or thicker than that is a parcel.
export const RATES_AS_OF = "January 13, 2025";
export const MAX_LETTER_GRAMS = 500;

export const STANDARD_RATES = [
  { upTo: 30, cents: 124 },
  { upTo: 50, cents: 175 },
];

export const OVERSIZE_RATES = [
  { upTo: 100, cents: 261 },
  { upTo: 200, cents: 429 },
  { upTo: 300, cents: 598 },
  { upTo: 400, cents: 685 },
  { upTo: 500, cents: 736 },
];

/** Postage for an envelope. Returns { cents, band, size } or { tooHeavy: true }. A standard envelope over 50 g is oversize. */
export function postageFor(grams, size = "oversize") {
  if (!(grams > 0)) return null;
  const std = size === "standard" ? STANDARD_RATES.find((r) => grams <= r.upTo) : null;
  if (std) return { cents: std.cents, band: `up to ${std.upTo} g`, size: "standard" };
  const over = OVERSIZE_RATES.find((r) => grams <= r.upTo);
  if (!over) return { tooHeavy: true };
  return { cents: over.cents, band: `up to ${over.upTo} g`, size: "oversize" };
}

/**
 * Pick stamps from stock that cover `target` cents: the least overpay first, then the fewest stamps.
 * stamps: [{ id, cents, qty }]. Returns { picks: [{ id, count }], total, over } or null when the stock can't cover it.
 */
export function planStamps(target, stamps) {
  const usable = stamps.filter((s) => s.cents > 0 && s.qty > 0);
  if (!usable.length) return null;
  // The cheapest combination that reaches the target is below target + the smallest stamp, so this bound is enough.
  const limit = target + Math.max(...usable.map((s) => s.cents));
  const dp = new Array(limit + 1).fill(null);
  dp[0] = { n: 0, counts: usable.map(() => 0) };
  usable.forEach((s, i) => {
    const copies = Math.min(s.qty, Math.ceil(limit / s.cents));
    for (let c = 0; c < copies; c++) {
      for (let t = limit; t >= s.cents; t--) {
        const from = dp[t - s.cents];
        if (from && (!dp[t] || from.n + 1 < dp[t].n)) {
          const counts = from.counts.slice();
          counts[i] += 1;
          dp[t] = { n: from.n + 1, counts };
        }
      }
    }
  });
  for (let t = target; t <= limit; t++) {
    if (!dp[t]) continue;
    const picks = usable.map((s, i) => ({ id: s.id, count: dp[t].counts[i] })).filter((p) => p.count > 0);
    return { picks, total: t, over: t - target };
  }
  return null;
}

export const money = (cents) => `$${(cents / 100).toFixed(2)}`;
