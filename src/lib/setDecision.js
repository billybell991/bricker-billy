// Used set: is it worth completing, or should it be parted out? Compares what the complete set sells for with what you
// would have in it: what you paid plus the cost of buying back the missing pieces. Every price is 90% of the BrickLink
// 6-month average sold (see pricing.js). Pieces you already hold as loose parts cost nothing to "buy".

import { listPrice } from "./pricing.js";
import { looseKey, priceKey } from "./looseParts.js";

/** The set must sell for at least this much more than you'd have in it (a ballpark: 10-20%). */
export const MARGIN_PCT = 15;

/** What to price for a missing part or minifigure (used condition). */
export const missingPriceItem = (item) => ({ type: item.type, item_no: item.item_no, color_id: item.type === "P" ? item.color_id : 0, condition: "U" });

/** The complete used set. */
export const setPriceItem = (setId) => ({ type: "S", item_no: setId, color_id: 0, condition: "U" });

const cents = (n) => Math.round(n * 100) / 100;

function priceState(entry, failed) {
  if (failed) return { state: "failed", unit: 0 };
  if (!entry) return { state: "pending", unit: 0 };
  const unit = listPrice(entry.avg);
  return unit > 0 ? { state: "priced", unit, entry } : { state: "none", unit: 0, entry };
}

/**
 * missing: [{ item, qty }] (see missingFromHave); prices: { priceKey: entry }; failed: { priceKey: true };
 * loose: looseCounts() of the loose parts stock; costPaid: what you paid for this copy of the set (0 when not entered).
 * verdict: "complete" (nothing missing), "unknown" (the set has no price yet), "partout" or "finish".
 */
export function evaluateCompletion({ setId, missing, prices = {}, failed = {}, loose = {}, costPaid = 0 }) {
  const setKey = priceKey(setPriceItem(setId));
  const setPrice = priceState(prices[setKey], failed[setKey]);

  const pool = Object.fromEntries(Object.entries(loose).map(([k, v]) => [k, v.qty]));
  const lines = missing.map(({ item, qty }) => {
    const key = priceKey(missingPriceItem(item));
    const price = priceState(prices[key], failed[key]);
    const poolKey = looseKey(item);
    const covered = Math.min(qty, pool[poolKey] || 0);
    pool[poolKey] = (pool[poolKey] || 0) - covered;
    const toBuy = qty - covered;
    return { item, qty, covered, toBuy, unit: price.unit, state: price.state, cost: price.unit * toBuy, coveredValue: price.unit * covered };
  });

  const sum = (rows, field) => cents(rows.reduce((n, l) => n + l[field], 0));
  const buyLines = lines.filter((l) => l.toBuy > 0);
  const buyValue = sum(buyLines, "cost");
  const figValue = sum(buyLines.filter((l) => l.item.type === "M"), "cost");
  const unpriced = buyLines.filter((l) => l.state === "none" || l.state === "failed").length;
  const pending = buyLines.filter((l) => l.state === "pending").length;

  const paid = Math.max(0, Number(costPaid) || 0);
  const outlay = cents(paid + buyValue);
  const needed = cents(outlay * (1 + MARGIN_PCT / 100));
  let verdict = "complete";
  if (missing.length) verdict = setPrice.unit <= 0 ? "unknown" : setPrice.unit >= needed ? "finish" : "partout";

  return {
    verdict,
    setPrice,
    lines,
    buyValue,
    figValue,
    partsValue: cents(buyValue - figValue),
    coveredValue: sum(lines, "coveredValue"),
    coveredPieces: lines.reduce((n, l) => n + l.covered, 0),
    paid,
    outlay,
    needed,
    profit: setPrice.unit > 0 ? cents(setPrice.unit - outlay) : null,
    unpriced,
    pending,
  };
}
