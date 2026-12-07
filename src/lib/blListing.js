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

/** One loose-parts lot → { action: "merged" | "created", inventory_id }; throws with the server's message. */
export async function addLotToBrickLink(fields) {
  const resp = await fetch("/api/bl-add-lot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fields),
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(body.error || `Adding failed (${resp.status}).`);
  return body;
}
