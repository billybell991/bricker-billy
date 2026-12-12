// Value estimator: a set number (or a box barcode) → the BrickLink 6-month sold average for NEW, the same basis
// as the daily sync. Sets are tried as a BrickLink set first, then as gear (polybags and promos are often gear
// with no "-1" suffix), like sync_lego.py does.

import { lookupItemInfo, lookupPrice } from "./bricklink.js";

const BARCODE_TTL = 30 * 24 * 3600;
const UPC_LOOKUP = "https://api.upcitemdb.com/prod/trial/lookup";

/** "75366", "75366-1" or " 30637 " → { setNo: "75366-1", base: "75366" }, or null when it isn't a set number. */
export function parseSetNumber(raw) {
  const m = /^(\d{3,7})(?:-(\d{1,2}))?$/.exec(String(raw ?? "").trim());
  return m ? { setNo: `${m[1]}-${m[2] || 1}`, base: m[1] } : null;
}

/** Box barcodes are 8-14 digit GTINs (EAN-13 / UPC-A); set numbers are shorter. */
export const isBarcode = (raw) => /^\d{8,14}$/.test(String(raw ?? "").trim());

/** Likely set numbers in a product title, most likely first ("LEGO City 60337 Express Train" → ["60337"]). */
export function setNumbersFromTitle(title) {
  const found = [];
  for (const m of String(title ?? "").matchAll(/(?<![\d.,$-])(\d{4,6})(?![\d.,%])/g)) {
    const n = Number(m[1]);
    const looksLikeYear = m[1].length === 4 && n >= 1950 && n <= 2100;
    if (!looksLikeYear && !found.includes(m[1])) found.push(m[1]);
  }
  return found;
}

/** Finds the BrickLink item (set, then gear) for a set number, with its price. Returns null when BrickLink doesn't list it. */
export async function estimateSet(env, raw, fetchImpl = fetch) {
  const parsed = parseSetNumber(raw);
  if (!parsed) return null;
  for (const item of [{ type: "S", item_no: parsed.setNo }, { type: "G", item_no: parsed.base }]) {
    const info = await lookupItemInfo(env, item, fetchImpl);
    if (!info) continue;
    const price = await lookupPrice(env, { ...item, color_id: 0, condition: "N" }, fetchImpl);
    return { set_no: item.item_no, kind: item.type === "S" ? "set" : "gear", name: info.name, image_url: info.image_url, ...price };
  }
  return null;
}

/** GTIN → candidate set numbers, via UPCitemdb's free lookup (cached; its quota is small). Throws a user-readable error when busy. */
export async function setNumbersForBarcode(env, gtin, fetchImpl = fetch) {
  const cacheKey = `gtin:${gtin}`;
  const cached = await env.DASHBOARD_KV.get(cacheKey, "json");
  if (cached) return cached;

  const resp = await fetchImpl(`${UPC_LOOKUP}?upc=${gtin}`, { headers: { Accept: "application/json" } });
  if (resp.status === 429) throw new Error("The barcode lookup is busy right now. Type the set number from the box instead.");
  const payload = await resp.json().catch(() => null);
  if (!resp.ok && resp.status !== 404) throw new Error("The barcode lookup isn't available. Type the set number from the box instead.");
  const candidates = [];
  for (const item of payload?.items || []) {
    for (const n of setNumbersFromTitle(item.title)) if (!candidates.includes(n)) candidates.push(n);
  }
  if (candidates.length) await env.DASHBOARD_KV.put(cacheKey, JSON.stringify(candidates), { expirationTtl: BARCODE_TTL });
  return candidates;
}

/** Estimate for whatever was typed or scanned. Returns { estimate } or { error, status }. */
export async function estimateFromInput(env, raw, fetchImpl = fetch) {
  const text = String(raw ?? "").trim();
  if (isBarcode(text)) {
    let candidates;
    try {
      candidates = await setNumbersForBarcode(env, text, fetchImpl);
    } catch (e) {
      return { error: e.message, status: 503 };
    }
    for (const candidate of candidates) {
      const estimate = await estimateSet(env, candidate, fetchImpl);
      if (estimate) return { estimate: { ...estimate, barcode: text } };
    }
    return { error: "Couldn't match that barcode to a BrickLink set. Type the set number from the box instead.", status: 404 };
  }
  if (!parseSetNumber(text)) return { error: "That doesn't look like a set number or a barcode.", status: 400 };
  const estimate = await estimateSet(env, text, fetchImpl);
  return estimate ? { estimate } : { error: `BrickLink doesn't list a set ${text}. Check the number on the box.`, status: 404 };
}
