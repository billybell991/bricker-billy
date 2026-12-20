// Store check: lots that have sat unsold a long time and are priced away from the market, and parts with no bin tag.

import { listPrice } from "./pricing.js";
import { locate } from "./locations.js";

const DAY_MS = 24 * 3600 * 1000;
const TYPE_LETTER = { PART: "P", MINIFIG: "M", SET: "S" };

export const ageDays = (created, now = new Date()) => {
  const t = Date.parse(created);
  return Number.isFinite(t) ? Math.floor((now - t) / DAY_MS) : null;
};

/** The fields the live price lookup needs. */
export const priceItem = (lot) => ({ type: TYPE_LETTER[lot.type], item_no: lot.item_no, color_id: lot.color_id || 0, condition: lot.condition === "N" ? "N" : "U" });

/** Visible lots listed at least `days` ago, oldest first. Stockroom lots are left out: they aren't for sale yet. */
export function staleLots(lots, { days = 180, now = new Date() } = {}) {
  return (lots || [])
    .filter((l) => !l.stock_room && TYPE_LETTER[l.type])
    .map((l) => ({ ...l, age: ageDays(l.created, now) }))
    .filter((l) => l.age !== null && l.age >= days)
    .sort((a, b) => b.age - a.age);
}

/**
 * Compares a lot's price with the market. `entry` is a price-guide summary ({ avg, source }); the suggestion is the usual
 * listing price (90% of the average). Only changes of 10% or more are suggested, so rounding noise stays quiet.
 */
export function repriceSuggestion(lot, entry, minChangePct = 10) {
  const current = Number(lot.price) || 0;
  const suggested = entry?.avg > 0 ? listPrice(entry.avg) : 0;
  if (!(suggested > 0) || !(current > 0)) return { suggested, current, change: null, worth: false };
  const change = Math.round(((suggested - current) / current) * 100);
  return { suggested, current, change, worth: Math.abs(change) >= minChangePct };
}

/** Parts with no bin tag that the location rules can't place either: the ones you'd have to find by part number. */
export function untaggedParts(lots) {
  return (lots || []).filter((l) => {
    if (l.type !== "PART" || l.stock_room) return false;
    if ((l.remarks || "").trim()) return false;
    return locate({ ...l, remarks: "" }, {}).source === "unmapped";
  });
}
