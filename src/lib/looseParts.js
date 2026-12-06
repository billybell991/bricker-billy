// Loose parts: individual pieces (identified from photos) held as store stock to sell on BrickLink.
//
// public/loose_parts.json is an array of lots:
//   { id, type ("P" part | "M" minifig), item_no, color_id, name, qty, condition ("N" | "U"), price (null = automatic), note }
// public/loose_prices.json (written by the "Loose part prices" GitHub Action, never by the browser):
//   { updated, items: { "<priceKey>": { avg, min, max, qty_sold, source: "sold" | "stock" | "none", updated } } }

import { listPrice } from "./pricing.js";
import { newId } from "./usedParts.js";
import { fetchRepoJson, putRepoJson } from "./githubFile.js";

export const LOOSE_PARTS_FILE = "public/loose_parts.json";
export const LOOSE_PRICES_FILE = "public/loose_prices.json";
export const LOOSE_LOCAL_KEY = "loose_parts";
export const LOOSE_DIRTY_KEY = "loose_parts_dirty";
export const PRICES_WORKFLOW = "loose-prices.yml";

export const CONDITION_LABEL = { N: "New", U: "Used" };

/** Must match price_key() in scripts/loose_prices.py: the Action files prices under this key. */
export const priceKey = (lot) =>
  [lot.type, lot.item_no, lot.type === "P" ? Number(lot.color_id) || 0 : 0, lot.condition].join("|");

/** Identity of a lot for merging duplicates (price is deliberately not part of it). */
export const lotKey = priceKey;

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
  };
}

export function sanitizeLooseParts(data) {
  if (!Array.isArray(data)) return [];
  return data
    .filter((l) => l && typeof l === "object" && l.id && l.item_no)
    .map((l) => ({ ...createLot(l), id: String(l.id) }));
}

/** Adds lots to stock, folding quantities into an existing lot with the same part, color and condition. */
export function addLots(stock, incoming) {
  const next = stock.map((l) => ({ ...l }));
  for (const lot of incoming) {
    const existing = next.find((l) => lotKey(l) === lotKey(lot));
    if (existing) {
      existing.qty += lot.qty;
      if (!existing.name && lot.name) existing.name = lot.name;
    } else {
      next.push({ ...lot });
    }
  }
  return next;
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
    if (lot.note) lines.push(`    <REMARKS>${escapeXml(lot.note)}</REMARKS>`);
    items.push(`  <ITEM>\n${lines.join("\n")}\n  </ITEM>`);
  }
  return { xml: `<INVENTORY>\n${items.join("\n")}\n</INVENTORY>\n`, count: items.length, skipped };
}

// ── Persistence ──────────────────────────────────────────────────────────────

export async function fetchLoosePartsFile(token) {
  const file = await fetchRepoJson(LOOSE_PARTS_FILE, token);
  if (!file || file.unauthorized) return file;
  return { sha: file.sha, list: sanitizeLooseParts(file.data) };
}

export const persistLoosePartsRaw = (list, token) =>
  putRepoJson(LOOSE_PARTS_FILE, list, token, "chore: update loose parts stock");

/** Prices computed by the Action. With a token the repo copy is read (fresher than the deployed site). */
export async function fetchLoosePrices(token) {
  const file = await fetchRepoJson(LOOSE_PRICES_FILE, token);
  if (file?.data) return file.data;
  try {
    const r = await fetch(`./loose_prices.json?t=${Date.now()}`, { cache: "no-store" });
    if (r.ok) return await r.json();
  } catch {
    // not published yet
  }
  return null;
}
