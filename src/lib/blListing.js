// Listing a set in your BrickLink store through /api/bl-add-set.

/** BrickLink's page for one lot in your store inventory. */
export const inventoryLotUrl = (inventoryId) => `https://www.bricklink.com/v2/inventory_detail.page?invID=${encodeURIComponent(inventoryId)}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_WAITS_MS = [5000, 15000, 30000];

/** POSTs one lot. When BrickLink rate limits (429), waits and tries again (onWait(seconds) reports each pause). */
async function postLot(url, fields, onWait = () => {}) {
  for (let attempt = 0; ; attempt++) {
    const resp = await fetch(url, {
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

/** Returns { inventory_id, item_no }; throws with the server's (or BrickLink's) message. */
export const addSetToBrickLink = (fields, onWait) => postLot("/api/bl-add-set", fields, onWait);

/** One loose-parts lot → { action: "merged" | "created", inventory_id }; throws with the server's message. */
export const addLotToBrickLink = (fields, onWait) => postLot("/api/bl-add-lot", fields, onWait);

/** Changes one store lot's price → { inventory_id, unit_price }; `was` is logged so the change can be undone. */
export const repriceLotOnBrickLink = (inventoryId, unitPrice, was) => postLot("/api/bl-reprice", { inventory_id: inventoryId, unit_price: unitPrice, was });

/** Pause between lots so a big batch stays under BrickLink's request limit. */
export const LOT_GAP_MS = 1200;
export const pause = sleep;
