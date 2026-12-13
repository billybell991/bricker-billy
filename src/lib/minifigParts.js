// A minifigure's individual parts (BrickLink numbers and colors), so lists can show or act on a figure part by part.
// The server asks BrickLink once per figure and caches it (see lookupMinifigParts in functions/_lib/bricklink.js).

import { colorName } from "./usedParts.js";

const cache = new Map(); // lower-case figure number → Promise<parts>

// Phones drop in-flight requests when the screen locks; a few quiet retries beat an error message.
const RETRY_DELAYS_MS = [1000, 3000];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, fetchImpl, delays) {
  for (let attempt = 0; ; attempt++) {
    let resp;
    try {
      resp = await fetchImpl(url, { cache: "no-store" });
    } catch {
      if (attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }
      throw new Error("Couldn't reach the parts lookup. Check your connection and try again.");
    }
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(body.error || `Parts lookup failed (${resp.status}).`);
    return body;
  }
}

/** [{ item_no, color_id, name, qty }] making up ONE copy of the minifigure; [] when BrickLink has no breakdown. */
export function fetchMinifigParts(itemNo, { fetchImpl = fetch, retryDelays = RETRY_DELAYS_MS } = {}) {
  const key = String(itemNo).trim().toLowerCase();
  if (!cache.has(key)) {
    const pending = request(`/api/bl-minifig-parts?${new URLSearchParams({ item_no: String(itemNo).trim() })}`, fetchImpl, retryDelays).then((b) => b.parts || []);
    pending.catch(() => cache.delete(key)); // let a failed lookup be retried
    cache.set(key, pending);
  }
  return cache.get(key);
}

/**
 * What to put on a wanted list for the parts judged missing. When every loose part of an assembly BrickLink sells whole
 * (legs, torso with arms and hands) is missing, the assembly itself is listed; otherwise just the missing loose parts.
 * isMissing(i) says whether parts[i] is missing.
 */
export function missingToOrder(parts, isMissing) {
  const out = [];
  const groups = new Map();
  parts.forEach((p, i) => {
    if (!p.of) {
      if (isMissing(i)) out.push({ ...p });
      return;
    }
    const key = `${p.of.item_no}|${p.of.color_id}`;
    if (!groups.has(key)) groups.set(key, { of: p.of, idx: [] });
    groups.get(key).idx.push(i);
  });
  for (const { of, idx } of groups.values()) {
    if (idx.every(isMissing)) out.push({ item_no: of.item_no, color_id: of.color_id, name: of.name, qty: of.qty, assembly: true });
    else out.push(...idx.filter(isMissing).map((i) => ({ ...parts[i] })));
  }
  return out;
}

/** Parts of `count` copies of the figure, shaped like the parts-list rows the pickers use (each tagged with its figure). */
export function figPartItems(parts, figNo, count = 1) {
  return parts.map((p) => ({
    type: "P",
    item_no: p.item_no,
    color_id: p.color_id,
    color_name: colorName(p.color_id),
    colorUnmapped: false,
    name: p.name,
    img: "",
    qty: p.qty * count,
    spare: false,
    fig: figNo,
  }));
}
