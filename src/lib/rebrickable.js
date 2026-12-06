// Rebrickable API client. Used to pull a set's parts list and map each part and color to BrickLink IDs so they
// can go straight onto a BrickLink wanted list. Calls go through /api/rebrickable, which adds the server's key.

import { itemKey } from "./usedParts.js";

// Where older versions of the app kept the key. It's moved to the server once, then removed.
const LEGACY_KEY_STORAGE = "rebrickable_api_key";

const API = "https://rebrickable.com/api/v3/lego";
const PROXY = "/api/rebrickable";

/** Saves a key on the server (checked against Rebrickable first). Throws with the server's message on failure. */
export async function saveRebrickableKey(key) {
  const resp = await fetch("/api/settings/rebrickable-key", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key }),
  });
  if (!resp.ok) throw Object.assign(new Error((await resp.json().catch(() => ({}))).error || `Saving failed (${resp.status}).`), { status: resp.status });
}

let migration = null;
/** Hands a key saved in this browser by an older version to the server. Resolves true if one was moved. */
export function migrateLocalRebrickableKey() {
  const key = localStorage.getItem(LEGACY_KEY_STORAGE);
  if (!key) return Promise.resolve(false);
  migration ??= (async () => {
    try {
      await saveRebrickableKey(key);
      localStorage.removeItem(LEGACY_KEY_STORAGE);
      return true;
    } catch (e) {
      if (e.status === 400) localStorage.removeItem(LEGACY_KEY_STORAGE); // Rebrickable rejected it, so it's useless
      return false;
    } finally {
      migration = null;
    }
  })();
  return migration;
}

async function rbGet(path, params = {}, retried = false) {
  const url = path.startsWith(API) ? path.replace(API, PROXY) : `${PROXY}${path}?${new URLSearchParams(params)}`;
  const resp = await fetch(url, { headers: { Accept: "application/json" } });
  const fail = (message, extra = {}) => Object.assign(new Error(message), { status: resp.status, ...extra });
  if (resp.status === 503) {
    if (!retried && (await migrateLocalRebrickableKey())) return rbGet(path, params, true);
    throw fail("Rebrickable isn't connected yet. Paste your key below.", { needsKey: true });
  }
  if (resp.status === 401 || resp.status === 403) throw fail("Rebrickable rejected the saved key. Paste a new one below.", { needsKey: true });
  if (resp.status === 404) throw fail("Rebrickable doesn't know that set or part number.");
  if (resp.status === 429) throw fail("Rebrickable is rate limiting requests. Try again in a minute.");
  if (!resp.ok) throw fail(`Rebrickable responded ${resp.status}.`);
  return resp.json();
}

async function rbGetAll(path, params) {
  const results = [];
  let page = await rbGet(path, { page_size: 1000, ...params });
  results.push(...page.results);
  while (page.next) {
    page = await rbGet(page.next);
    results.push(...page.results);
  }
  return results;
}

const firstBrickLinkPartId = (part) => part?.external_ids?.BrickLink?.[0] || part?.part_num || "";
const brickLinkColorId = (color) => {
  const id = color?.external_ids?.BrickLink?.ext_ids?.[0];
  return Number.isFinite(Number(id)) && id !== undefined ? Number(id) : null;
};

// Turns Rebrickable inventory rows into one entry per BrickLink part+color (spares kept separate).
export function mapSetParts(rows) {
  const merged = new Map();
  for (const row of rows) {
    const itemNo = firstBrickLinkPartId(row.part);
    if (!itemNo) continue;
    const colorId = brickLinkColorId(row.color);
    const spare = !!row.is_spare;
    const entry = {
      type: "P",
      item_no: itemNo,
      color_id: colorId ?? 0,
      color_name: row.color?.name || "",
      colorUnmapped: colorId === null,
      name: row.part?.name || "",
      img: row.part?.part_img_url || "",
      qty: Number(row.quantity) || 1,
      spare,
    };
    const key = `${itemKey(entry)}|${spare}`;
    const existing = merged.get(key);
    if (existing) existing.qty += entry.qty;
    else merged.set(key, entry);
  }
  return [...merged.values()].sort(
    (a, b) => Number(a.spare) - Number(b.spare) || a.name.localeCompare(b.name) || a.color_name.localeCompare(b.color_name)
  );
}

// Minifigs need a second lookup each to find their BrickLink number; failures are skipped silently
// because the set's parts list is the important part.
async function fetchMinifigs(setId) {
  let figs = [];
  try {
    figs = await rbGetAll(`/sets/${encodeURIComponent(setId)}/minifigs/`);
  } catch {
    return [];
  }
  const out = [];
  for (const fig of figs) {
    try {
      const detail = await rbGet(`/minifigs/${encodeURIComponent(fig.set_num)}/`);
      const blId = detail?.external_ids?.BrickLink?.[0];
      if (blId) {
        out.push({
          type: "M",
          item_no: blId,
          color_id: 0,
          color_name: "",
          colorUnmapped: false,
          name: fig.set_name || detail.name || "",
          img: fig.set_img_url || detail.set_img_url || "",
          qty: Number(fig.quantity) || 1,
          spare: false,
        });
      }
    } catch {
      // skip this figure
    }
  }
  return out;
}

export async function fetchSetInventory(setId) {
  const [info, rows, minifigs] = await Promise.all([
    rbGet(`/sets/${encodeURIComponent(setId)}/`),
    rbGetAll(`/sets/${encodeURIComponent(setId)}/parts/`, { inc_part_details: 1, inc_color_details: 1 }),
    fetchMinifigs(setId),
  ]);
  return { name: info?.name || "", year: info?.year || null, items: [...minifigs, ...mapSetParts(rows)] };
}

// ── Single-part lookups (used by the photo identifier) ───────────────────────

// Rebrickable part → the number BrickLink knows it by (falls back to Rebrickable's own).
const toCatalogPart = (p) => ({
  item_no: p?.external_ids?.BrickLink?.[0] || p?.part_num || "",
  rb_part_num: p?.part_num || "",
  name: p?.name || "",
  img: p?.part_img_url || "",
});

/** A part by number, or null when Rebrickable doesn't have it. Other errors (bad key, rate limit) propagate. */
export async function lookupPart(partNum) {
  try {
    return toCatalogPart(await rbGet(`/parts/${encodeURIComponent(partNum)}/`));
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

/** Best text matches for a part description, most relevant first. */
export async function searchParts(query, limit = 6) {
  const page = await rbGet("/parts/", { search: query, page_size: limit });
  return (page.results || []).map(toCatalogPart).filter((p) => p.item_no);
}
