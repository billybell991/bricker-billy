// Price trend for a set: its market value over time, from public/price_history.json (a point each time the value changed).

const DAY_MS = 24 * 3600 * 1000;
const dayMs = (iso) => Date.parse(`${iso}T00:00:00Z`);

export const historyKey = (set) => `${set.set_id}|${set.condition === "used" ? "used" : "new"}`;

/**
 * { series: [[ms, value], ...], change, since, flat } or null when there's not enough history to say anything.
 * The line runs to `today` at the latest value. change is the % move from `days` ago (or from the first point when
 * history is shorter); since is that starting day.
 */
export function priceTrend(points, today = new Date(), days = 30) {
  if (!Array.isArray(points) || points.length === 0) return null;
  const series = points.map(([d, v]) => [dayMs(d), v]).filter(([t, v]) => Number.isFinite(t) && v > 0);
  if (series.length === 0) return null;
  const last = series[series.length - 1];
  const todayMs = Math.max(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()), last[0]);
  if (series.length === 1 && todayMs - series[0][0] < 7 * DAY_MS) return null;
  series.push([todayMs, last[1]]);
  const cutoff = todayMs - days * DAY_MS;
  const ref = [...series].reverse().find(([t]) => t <= cutoff) || series[0];
  const change = Math.round(((last[1] - ref[1]) / ref[1]) * 100);
  return { series, change, since: new Date(ref[0]).toISOString().slice(0, 10), flat: series.every(([, v]) => v === last[1]) };
}

/** SVG polyline points for a series, scaled into width × height with a little padding. */
export function sparkPoints(series, width = 100, height = 24, pad = 2) {
  const t0 = series[0][0];
  const span = series[series.length - 1][0] - t0 || 1;
  const values = series.map(([, v]) => v);
  const lo = Math.min(...values);
  const range = Math.max(...values) - lo || 1;
  return series
    .map(([t, v]) => `${(pad + ((t - t0) / span) * (width - 2 * pad)).toFixed(1)},${(height - pad - ((v - lo) / range) * (height - 2 * pad)).toFixed(1)}`)
    .join(" ");
}
