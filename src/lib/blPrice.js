// Live BrickLink prices for parts that aren't in stock yet (the review list after a photo). Stock itself is priced by the
// "Loose part prices" Action; both use the same 6-month sold average, so the numbers match.

import { priceKey } from "./looseParts.js";

const cache = new Map(); // priceKey → Promise<entry>

// Phones drop in-flight requests when the screen locks or another app (like the camera) takes over; the browser then
// rejects with a TypeError ("Failed to fetch" / "Load failed") and no response. Those are worth a few quiet retries.
const RETRY_DELAYS_MS = [1000, 3000, 6000];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function request(url, fetchImpl, delays) {
  for (let attempt = 0; ; attempt++) {
    let resp;
    try {
      resp = await fetchImpl(url, { cache: "no-store" });
    } catch (e) {
      if (attempt < delays.length) {
        await sleep(delays[attempt]);
        continue;
      }
      throw new Error("Couldn't reach the price lookup. Check your connection and tap Retry.");
    }
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(body.error || `Price lookup failed (${resp.status}).`);
    return body;
  }
}

/** { avg, min, max, qty_sold, source: "sold" | "stock" | "none" } for one part/color/condition. */
export function fetchLivePrice(item, { fetchImpl = fetch, retryDelays = RETRY_DELAYS_MS } = {}) {
  const key = priceKey(item);
  if (!cache.has(key)) {
    const q = new URLSearchParams({ type: item.type, item_no: item.item_no, color_id: String(item.color_id || 0), condition: item.condition });
    const pending = request(`/api/bl-price?${q}`, fetchImpl, retryDelays);
    pending.catch(() => cache.delete(key)); // let a failed lookup be retried
    cache.set(key, pending);
  }
  return cache.get(key);
}
