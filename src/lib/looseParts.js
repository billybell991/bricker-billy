// Loose parts: individual pieces (identified from photos) held as store stock to sell on BrickLink.
//
// The stock is an array of lots, kept on the server (/api/loose-parts) so every device shares it:
//   { id, type ("P" part | "M" minifig), item_no, color_id, name, qty, condition ("N" | "U"), price (null = automatic),
//     note (private remark), description (shown to buyers on the BrickLink lot), collection (name of the bin/lot it belongs to; "" = Unsorted),
//     checked (true once reviewed in the list; only present when true) }
// Automatic prices come live from BrickLink (/api/bl-price, see blPrice.js).

import { newId } from "./usedParts.js";
import { listPrice } from "./pricing.js";
import { binTag, siblingColorRemark } from "./locations.js";

export const LOOSE_LOCAL_KEY = "loose_parts";
export const LOOSE_DIRTY_KEY = "loose_parts_dirty";
export const LOOSE_REMOVED_KEY = "loose_parts_removed";
export const LOOSE_OFFERED_KEY = "loose_remarks_offered";

export const CONDITION_LABEL = { N: "New", U: "Used" };

/** Must match priceKey() in functions/_lib/bricklink.js: live prices are cached under this key. */
export const priceKey = (lot) =>
  [lot.type, lot.item_no, lot.type === "P" ? Number(lot.color_id) || 0 : 0, lot.condition].join("|");

/** Identity of a lot for merging duplicates (price is deliberately not part of it). */
export const lotKey = priceKey;

/** Same item and color, either condition: how a missing set part is matched to loose stock. */
export const looseKey = ({ type, item_no, color_id }) => `${type}|${String(item_no).trim()}|${type === "P" ? Number(color_id) || 0 : 0}`;

/** { looseKey: { qty, note, where } }: pieces on hand per part/color, the first private remark (where to find it), and the
 *  count in each collection ([{ name, qty }], biggest first) so a set's missing part can say which bin it's in. */
export function looseCounts(stock) {
  const counts = {};
  for (const lot of stock) {
    const entry = (counts[looseKey(lot)] ??= { qty: 0, note: "", where: [] });
    entry.qty += lot.qty;
    if (!entry.note && lot.note) entry.note = lot.note;
    const name = cleanCollection(lot.collection);
    const spot = entry.where.find((w) => w.name.toLowerCase() === name.toLowerCase());
    if (spot) spot.qty += lot.qty;
    else entry.where.push({ name, qty: lot.qty });
  }
  for (const entry of Object.values(counts)) entry.where.sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  return counts;
}

export function createLot(fields = {}) {
  const price = fields.price === null || fields.price === undefined || fields.price === "" ? null : Number(fields.price);
  return {
    id: newId(),
    type: fields.type === "M" ? "M" : "P",
    item_no: String(fields.item_no || "").trim(),
    color_id: fields.type === "M" ? 0 : Number(fields.color_id) || 0,
    name: String(fields.name || "").trim(),
    qty: Math.max(1, parseInt(fields.qty, 10) || 1),
    condition: fields.condition === "N" ? "N" : "U",
    price: Number.isFinite(price) && price > 0 ? price : null,
    note: String(fields.note || "").trim(),
    description: String(fields.description || "").trim().slice(0, 255),
    collection: cleanCollection(fields.collection),
    ...(fields.checked ? { checked: true } : {}),
  };
}

/** BrickLink caps a lot's internal remark at 50 characters. */
export const BL_REMARK_MAX = 50;

/**
 * Where the lots with an empty private remark are kept, as Map(lot id → bin tag): the craft box or labelled drawer from the
 * store lot, the same part in another color, or the part's name; "Minifigures" for a whole figure. Parts found by number in the
 * cabinets get none. A lot that will top up a store lot gets none either: that lot keeps its own remark.
 * storeItems: the store summary ({ "<stockKey>": { remarks, lot: { N, U } } }).
 */
export function binTagsFor(stock, storeItems = {}) {
  const tags = new Map();
  for (const lot of stock) {
    if (lot.note) continue;
    const have = storeItems[looseKey(lot)];
    if (have?.lot?.[lot.condition] && !lot.description) continue;
    const remarks = have?.remarks || siblingColorRemark(storeItems, lot);
    const tag = binTag({ type: lot.type === "M" ? "MINIFIG" : "PART", item_no: lot.item_no, color_id: lot.color_id, name: lot.name, remarks });
    if (tag) tags.set(lot.id, tag);
  }
  return tags;
}

/**
 * Every lot is offered its "where it is kept" remark once, the first time it is seen with the store check loaded. `offered` is
 * the set of lot ids already seen, so a remark you empty afterwards stays empty. Returns null when no lot is new, else
 * { tags (see binTagsFor, for the new lots only), offered (the ids to remember: those still in stock) }.
 */
export function offerRemarks(stock, offered, storeItems) {
  const fresh = stock.filter((l) => !offered.has(l.id));
  if (!fresh.length) return null;
  return { tags: binTagsFor(fresh, storeItems), offered: new Set(stock.map((l) => l.id)) };
}

/**
 * Lots for a set being parted out: one per checked part with a count above zero, all in one collection named after the set.
 * The private remark says which set (number and name) so the baggie it's stored in can be found from the BrickLink lot.
 * rows: [{ item: { type, item_no, color_id, name }, qty }]
 */
export function partOutLots(setNumber, setName, rows) {
  const label = [setNumber, setName].filter(Boolean).join(" ");
  return rows
    .filter(({ qty, item }) => qty > 0 && item.item_no)
    .map(({ item, qty }) => createLot({ type: item.type, item_no: item.item_no, color_id: item.color_id, name: item.name, qty, condition: "U", note: label.slice(0, BL_REMARK_MAX), collection: label }));
}

/** A collection is a named group of lots (one bin or one purchase). "" is the unnamed one, shown as "Unsorted". */
export const UNSORTED = "Unsorted";
export const cleanCollection = (name) => String(name ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
export const collectionLabel = (name) => name || UNSORTED;
const sameCollection = (a, b) => cleanCollection(a).toLowerCase() === cleanCollection(b).toLowerCase();

/** [{ name, lots, pieces }] for every collection that has lots, A-Z with Unsorted last. */
export function collectionSummary(stock) {
  const byName = new Map();
  for (const lot of stock) {
    const name = cleanCollection(lot.collection);
    const entry = byName.get(name.toLowerCase()) ?? { name, lots: 0, pieces: 0 };
    entry.lots += 1;
    entry.pieces += lot.qty;
    byName.set(name.toLowerCase(), entry);
  }
  return [...byName.values()].sort((a, b) => (a.name === "") - (b.name === "") || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

export function sanitizeLooseParts(data) {
  if (!Array.isArray(data)) return [];
  return data
    .filter((l) => l && typeof l === "object" && l.id && l.item_no)
    .map((l) => ({ ...createLot(l), id: String(l.id) }));
}

/**
 * Adds lots to stock, folding quantities into an existing lot with the same part, color and condition in the same collection.
 * A lot with its own buyer remark or its own price stays separate: those describe that particular piece.
 */
export function addLots(stock, incoming) {
  const next = stock.map((l) => ({ ...l }));
  for (const lot of incoming) {
    const existing = next.find(
      (l) =>
        lotKey(l) === lotKey(lot) &&
        sameCollection(l.collection, lot.collection) &&
        (l.description || "") === (lot.description || "") &&
        (lot.price == null || lot.price === l.price)
    );
    if (existing) {
      existing.qty += lot.qty;
      if (!existing.name && lot.name) existing.name = lot.name;
      if (!existing.note && lot.note) existing.note = lot.note;
    } else {
      next.push({ ...lot });
    }
  }
  return next;
}

/** Moves lots (by id) into a collection, folding into matching lots already there. Same-named collections in any letter case are one. */
export function moveLots(stock, ids, collection) {
  const target = cleanCollection(collection);
  const moving = new Set(ids);
  const rest = stock.filter((l) => !moving.has(l.id));
  const moved = stock.filter((l) => moving.has(l.id)).map((l) => ({ ...l, collection: target }));
  return addLots(rest, moved);
}

/** The unit price to list at: your own override, else 90% of the 6-month average sold price (or the stock average). */
export function lotPrice(lot, prices) {
  if (lot.price) return { price: lot.price, source: "manual" };
  const entry = prices?.[priceKey(lot)];
  if (!entry) return { price: 0, source: "pending" };
  const price = listPrice(entry.avg);
  return price > 0 ? { price, source: entry.source, entry } : { price: 0, source: "none", entry };
}

export function stockTotals(stock, prices) {
  let pieces = 0;
  let value = 0;
  let unpriced = 0;
  for (const lot of stock) {
    pieces += lot.qty;
    const { price } = lotPrice(lot, prices);
    if (price > 0) value += price * lot.qty;
    else unpriced++;
  }
  return { lots: stock.length, pieces, value: Math.round(value * 100) / 100, unpriced };
}

const escapeXml = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** BrickLink store inventory upload XML (Inventory → Upload). Lots without a price are skipped and counted. */
export function buildStoreXml(stock, prices) {
  let skipped = 0;
  const items = [];
  for (const lot of stock) {
    const { price } = lotPrice(lot, prices);
    if (!(price > 0)) {
      skipped++;
      continue;
    }
    const lines = [`    <ITEMTYPE>${lot.type}</ITEMTYPE>`, `    <ITEMID>${escapeXml(lot.item_no)}</ITEMID>`];
    if (lot.type === "P") lines.push(`    <COLOR>${lot.color_id}</COLOR>`);
    lines.push(`    <CONDITION>${lot.condition}</CONDITION>`, `    <QTY>${lot.qty}</QTY>`, `    <PRICE>${price.toFixed(2)}</PRICE>`);
    if (lot.description) lines.push(`    <DESCRIPTION>${escapeXml(lot.description)}</DESCRIPTION>`);
    if (lot.note) lines.push(`    <REMARKS>${escapeXml(lot.note)}</REMARKS>`);
    items.push(`  <ITEM>\n${lines.join("\n")}\n  </ITEM>`);
  }
  return { xml: `<INVENTORY>\n${items.join("\n")}\n</INVENTORY>\n`, count: items.length, skipped };
}

/**
 * Combines another device's copy with this device's unsaved one. This device's lots win; lots only the other copy has
 * are added (folding into a matching part/color/condition), except ones this device deliberately removed.
 */
export function mergeLooseParts(remote, local, removedIds = []) {
  const skip = new Set([...local.map((l) => l.id), ...removedIds]);
  return addLots(local, remote.filter((l) => !skip.has(l.id)));
}
