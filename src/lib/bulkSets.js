// Rows for the "List several sets" screen: your sets not yet on BrickLink, one row per set and condition.

import { listPrice } from "./pricing.js";
import { isSetNumber } from "./usedParts.js";

const SIGNAL_ORDER = { "Strong Sell": 0, Consider: 1, Hold: 2, "No Data": 3 };

export const onBrickLink = (s) => /BL|Both/.test(s.selling_on || "");

/** The BrickLink item number for a set row ("75192" becomes "75192-1"). */
export const bulkItemNo = (s) => {
  const no = String(s.set_id || s.set_number).trim();
  return /-\d+$/.test(no) ? no : `${no}-1`;
};

/**
 * Groups unlisted copies of the same set and condition into one row with a quantity.
 * A row's price is 90% of the 6-month average (empty when there's no sales data), best signals first.
 */
export function bulkRows(sets) {
  const byKey = new Map();
  for (const s of sets) {
    if (!isSetNumber(s.set_number) || onBrickLink(s)) continue;
    const key = `${s.set_id || s.set_number}|${s.condition === "used" ? "used" : "new"}`;
    const row = byKey.get(key);
    if (row) {
      row.quantity += 1;
      row.copyIds.push(s.id);
      // copies bought at different costs can differ in signal; the row shows the best one
      if ((SIGNAL_ORDER[s.signal] ?? 9) < (SIGNAL_ORDER[row.signal] ?? 9)) row.signal = s.signal;
    } else {
      const price = listPrice(s.current_value);
      byKey.set(key, { key, set: s, signal: s.signal, quantity: 1, copyIds: [s.id], suggested: price > 0 ? price : 0 });
    }
  }
  return [...byKey.values()].sort(
    (a, b) =>
      (SIGNAL_ORDER[a.signal] ?? 9) - (SIGNAL_ORDER[b.signal] ?? 9) ||
      (b.set.profit || 0) - (a.set.profit || 0) ||
      String(a.set.name).localeCompare(String(b.set.name))
  );
}

/** The request body for /api/bl-add-set, same defaults as the single-set screen. */
export function bulkRequest(row, unitPrice) {
  const isNew = row.set.condition !== "used";
  return {
    set_no: bulkItemNo(row.set),
    condition: isNew ? "N" : "U",
    completeness: isNew ? "S" : "C",
    quantity: row.quantity,
    unit_price: Number(unitPrice),
    description: "",
    remarks: "",
    stock_room: false,
  };
}
