// Orders to fill: your unshipped BrickLink orders (/api/orders) turned into a per-order list and a picklist in room order.

import { locate, zoneOrder } from "./locations.js";

export const STATUSES = ["PENDING", "UPDATED", "PROCESSING", "READY", "PAID", "PACKED"];
export const STATUS_LABEL = { PENDING: "Pending", UPDATED: "Updated", PROCESSING: "Processing", READY: "Ready", PAID: "Paid", PACKED: "Packed" };
export const DONE_KEY = "picklist_done";

export async function fetchOrders(fresh = false) {
  let resp;
  try {
    resp = await fetch(`/api/orders${fresh ? "?fresh=1" : ""}`, { cache: "no-store" });
  } catch {
    throw new Error("Couldn't reach the server. Check your connection and try again.");
  }
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(body.error || `Couldn't load orders (${resp.status}).`);
  return body;
}

/** Same item/color/condition, whichever order or lot it came from. */
export const itemKey = (it) => [it.type, it.item_no, it.type === "PART" ? Number(it.color_id) || 0 : 0, it.condition].join("|");

/** Matches stockKey() in storeInventory.jsx (type letter P/M/S). */
export const storeKeyFor = (it) => {
  const t = it.type === "PART" ? "P" : it.type === "MINIFIG" ? "M" : it.type === "SET" ? "S" : "";
  return t ? `${t}|${it.item_no}|${t === "P" ? Number(it.color_id) || 0 : 0}` : "";
};

const bySpot = (a, b) => a.spot.localeCompare(b.spot, undefined, { numeric: true }) || a.item_no.localeCompare(b.item_no, undefined, { numeric: true });

/**
 * Picklist for the chosen orders: one row per item/color/condition/spot with the total to pull and which orders need it,
 * grouped by zone in the order you walk the room. Rows with no known spot come last in their zone.
 */
export function buildPicklist(orders, ctx = {}) {
  const rows = new Map();
  for (const order of orders) {
    for (const it of order.items) {
      const loc = locate(it, ctx);
      const key = `${itemKey(it)}|${loc.zone}|${loc.spot}`;
      let row = rows.get(key);
      if (!row) {
        row = { key, zone: loc.zone, spot: loc.spot, source: loc.source, note: loc.note, ...pick(it), qty: 0, orders: [] };
        rows.set(key, row);
      }
      row.qty += it.qty;
      row.orders.push({ order_id: order.order_id, qty: it.qty });
    }
  }
  const zones = new Map();
  for (const row of rows.values()) (zones.get(row.zone) || zones.set(row.zone, []).get(row.zone)).push(row);
  return [...zones.entries()]
    .sort((a, b) => zoneOrder(a[0]) - zoneOrder(b[0]))
    .map(([zone, list]) => ({ zone, rows: list.sort((a, b) => (a.source === "unmapped") - (b.source === "unmapped") || bySpot(a, b)) }));
}

const pick = (it) => ({
  type: it.type,
  item_no: it.item_no,
  name: it.name,
  color_id: it.color_id,
  color_name: it.color_name,
  condition: it.condition,
  completeness: it.completeness,
});

/** Where an item's picture lives on BrickLink. */
export function imageUrl(it) {
  if (it.type === "PART") return `https://img.bricklink.com/ItemImage/PN/${Number(it.color_id) || 0}/${it.item_no}.png`;
  if (it.type === "MINIFIG") return `https://img.bricklink.com/ItemImage/MN/0/${it.item_no}.png`;
  if (it.type === "SET") return `https://img.bricklink.com/ItemImage/SN/0/${it.item_no}.png`;
  return "";
}

export const readDone = () => {
  try {
    const done = JSON.parse(localStorage.getItem(DONE_KEY) || "{}");
    return done && typeof done === "object" ? done : {};
  } catch {
    return {};
  }
};

export const writeDone = (done) => {
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify(done));
  } catch {
    /* private mode: the ticks just won't survive a reload */
  }
};

/** Drops ticks for rows that are no longer on any open order, so the saved list doesn't grow forever. */
export function pruneDone(done, picklist) {
  const live = new Set(picklist.flatMap((g) => g.rows.map((r) => r.key)));
  return Object.fromEntries(Object.entries(done).filter(([key]) => live.has(key)));
}
