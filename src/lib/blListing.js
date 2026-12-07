// Listing a set in your BrickLink store through /api/bl-add-set.

/** BrickLink's page for one lot in your store inventory. */
export const inventoryLotUrl = (inventoryId) => `https://www.bricklink.com/v2/inventory_detail.page?invID=${encodeURIComponent(inventoryId)}`;

/** Returns { inventory_id, item_no }; throws with the server's (or BrickLink's) message. */
export async function addSetToBrickLink(fields) {
  const resp = await fetch("/api/bl-add-set", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fields),
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(body.error || `Adding failed (${resp.status}).`);
  return body;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_WAITS_MS = [5000, 15000, 30000];

/**
 * One loose-parts lot → { action: "merged" | "created", inventory_id }; throws with the server's message.
 * When BrickLink rate limits, waits and tries again (onWait(seconds) reports each pause).
 */
export async function addLotToBrickLink(fields, onWait = () => {}) {
  for (let attempt = 0; ; attempt++) {
    const resp = await fetch("/api/bl-add-lot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fields),
    });
    const body = await resp.json().catch(() => ({}));
    if (resp.ok) return body;
    if (resp.status === 429 && attempt < RETRY_WAITS_MS.length) {
      onWait(RETRY_WAITS_MS[attempt] / 1000);
      await sleep(RETRY_WAITS_MS[attempt]);
      continue;
    }
    throw new Error(resp.status === 429 ? "BrickLink is still rate limiting. Wait a few minutes, then add the rest." : body.error || `Adding failed (${resp.status}).`);
  }
}

/** Pause between lots so a big batch stays under BrickLink's request limit. */
export const LOT_GAP_MS = 1200;
export const pause = sleep;
