// Live BrickLink prices for parts that aren't in stock yet (the review list after a photo). Stock itself is priced by the
// "Loose part prices" Action; both use the same 6-month sold average, so the numbers match.

import { priceKey } from "./looseParts.js";

const cache = new Map(); // priceKey → Promise<entry>

/** { avg, min, max, qty_sold, source: "sold" | "stock" | "none" } for one part/color/condition. */
export function fetchLivePrice(item) {
  const key = priceKey(item);
  if (!cache.has(key)) {
    const q = new URLSearchParams({ type: item.type, item_no: item.item_no, color_id: String(item.color_id || 0), condition: item.condition });
    const request = fetch(`/api/bl-price?${q}`, { cache: "no-store" }).then(async (resp) => {
      const body = await resp.json().catch(() => ({}));
      if (!resp.ok) throw new Error(body.error || `Price lookup failed (${resp.status}).`);
      return body;
    });
    request.catch(() => cache.delete(key)); // let a failed lookup be retried
    cache.set(key, request);
  }
  return cache.get(key);
}
