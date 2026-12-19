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
  directKey = null;
  proxyBlocked = false;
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

let proxyBlocked = false;
let directKey = null;
/** The server's key, fetched once so this browser can call Rebrickable itself when the server is blocked. */
function getDirectKey() {
  directKey ??= fetch("/api/settings/rebrickable-key")
    .then((r) => (r.ok ? r.json() : {}))
    .then((j) => j.key || "")
    .catch(() => "");
  return directKey;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const MAX_RATE_RETRIES = 4;

async function rbGet(path, params = {}, retried = false, attempt = 0) {
  const apiUrl = path.startsWith(API) ? path : `${API}${path}?${new URLSearchParams(params)}`;
  let resp = proxyBlocked ? null : await fetch(apiUrl.replace(API, PROXY), { headers: { Accept: "application/json" } });
  // Rebrickable's firewall turns away requests from our server (HTML 403); the browser's own requests get through.
  if (resp?.status === 403 && (await resp.clone().json().catch(() => ({}))).upstreamStatus === 403) {
    proxyBlocked = true;
    resp = null;
  }
  if (!resp) {
    const key = await getDirectKey();
    if (!key) throw Object.assign(new Error("Rebrickable isn't connected yet. Paste your key below."), { status: 503, needsKey: true });
    resp = await fetch(apiUrl, { headers: { Authorization: `key ${key}`, Accept: "application/json" } });
  }
  const fail = (message, extra = {}) => Object.assign(new Error(message), { status: resp.status, ...extra });
  if (resp.status === 503) {
    if (!retried && (await migrateLocalRebrickableKey())) return rbGet(path, params, true, attempt);
    throw fail("Rebrickable isn't connected yet. Paste your key below.", { needsKey: true });
  }
  if (resp.status === 429 && attempt < MAX_RATE_RETRIES) {
    // Rebrickable allows about one request a second, so wait it out instead of giving up.
    const wait = Number(resp.headers.get("Retry-After")) || 1.5 * (attempt + 1);
    await sleep(Math.min(wait, 10) * 1000);
    return rbGet(path, params, retried, attempt + 1);
  }
  if (resp.status === 401 || resp.status === 403) {
    const { detail } = await resp.json().catch(() => ({}));
    throw fail(`Rebrickable rejected the saved key (${resp.status}${detail ? `: ${detail}` : ""}). Paste a new one below.`, { needsKey: true });
  }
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

// BrickLink lists a set's figures by its own numbers in one lookup, which is what the lists need. Rebrickable doesn't
// map newer figures to BrickLink, so it is only the fallback (BrickLink not set up, failing, or listing none).
async function fetchBrickLinkMinifigs(setId) {
  try {
    const resp = await fetch(`/api/bl-set-minifigs?${new URLSearchParams({ set_no: setId })}`, { cache: "no-store" });
    if (!resp.ok) return [];
    const { minifigs } = await resp.json();
    return (minifigs || []).map((f) => ({
      type: "M",
      item_no: f.item_no,
      color_id: 0,
      color_name: "",
      colorUnmapped: false,
      name: f.name || "",
      img: "",
      qty: Number(f.qty) || 1,
      spare: false,
    }));
  } catch {
    return [];
  }
}

// Minifigs need a second lookup each to find their BrickLink number. A figure that can't be resolved is left out of
// the list but reported in `notes`, so the parts list still loads and the gap is visible rather than silent.
async function fetchMinifigs(setId) {
  const fromBrickLink = await fetchBrickLinkMinifigs(setId);
  if (fromBrickLink.length) return { items: fromBrickLink, notes: [] };

  const notes = [];
  let figs = [];
  try {
    figs = await rbGetAll(`/sets/${encodeURIComponent(setId)}/minifigs/`);
  } catch (e) {
    return { items: [], notes: [`Couldn't load this set's minifigures (${e.message})`] };
  }
  const items = [];
  for (const fig of figs) {
    const label = fig.set_name || fig.set_num;
    try {
      const detail = await rbGet(`/minifigs/${encodeURIComponent(fig.set_num)}/`);
      const blId = detail?.external_ids?.BrickLink?.[0];
      if (!blId) {
        notes.push(`${label} has no BrickLink number on Rebrickable`);
        continue;
      }
      items.push({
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
    } catch (e) {
      notes.push(`Couldn't load ${label} (${e.message})`);
    }
  }
  return { items, notes };
}

// Switching between sets in progress reloads each one, so a finished lookup is kept for the session.
const inventoryCache = new Map(); // setId → Promise<inventory>

export function fetchSetInventory(setId, { fresh = false } = {}) {
  if (fresh) inventoryCache.delete(setId);
  if (!inventoryCache.has(setId)) {
    const pending = loadSetInventory(setId);
    pending.catch(() => inventoryCache.delete(setId));
    pending.then((inv) => inv.minifigNotes.length && inventoryCache.delete(setId), () => {}); // retry incomplete lists next time
    inventoryCache.set(setId, pending);
  }
  return inventoryCache.get(setId);
}

async function loadSetInventory(setId) {
  const [info, rows] = await Promise.all([
    rbGet(`/sets/${encodeURIComponent(setId)}/`),
    rbGetAll(`/sets/${encodeURIComponent(setId)}/parts/`, { inc_part_details: 1, inc_color_details: 1 }),
  ]);
  // After the parts so the two lookups don't hit Rebrickable's rate limit together.
  const minifigs = await fetchMinifigs(setId);
  return {
    name: info?.name || "",
    year: info?.year || null,
    items: [...minifigs.items, ...mapSetParts(rows)],
    minifigNotes: minifigs.notes,
  };
}

/** What a set's bag label needs beyond what the dashboard already holds: { name, theme, year, pieces, minifigs, image } (empty/null when unknown). */
export async function fetchSetLabelInfo(setId) {
  const info = await rbGet(`/sets/${encodeURIComponent(setId)}/`);
  const theme = await fetchRootTheme(info?.theme_id);
  const figs = await fetchBrickLinkMinifigs(setId);
  return {
    name: info?.name || "",
    theme,
    pieces: Number(info?.num_parts) || null,
    year: Number(info?.year) || null,
    minifigs: figs.reduce((n, f) => n + f.qty, 0) || null,
    image: info?.set_img_url || "",
  };
}

// A theme's top-level name ("Star Wars", "City"), which is what the sets are filed under. Left blank if it can't be found.
async function fetchRootTheme(themeId) {
  let name = "";
  try {
    for (let id = themeId, hops = 0; id && hops < 4; hops++) {
      const theme = await rbGet(`/themes/${encodeURIComponent(id)}/`);
      name = theme?.name || name;
      id = theme?.parent_id;
    }
  } catch {
    // the label is still useful without a theme
  }
  return name;
}
