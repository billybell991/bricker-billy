// Estimating an order's mailing weight from BrickLink catalog weights, so the postage calculator can be filled in.

export const PACKAGING_KEY = "packaging_grams";
export const DEFAULT_PACKAGING_G = 8; // envelope plus padding

const TYPE_LETTER = { PART: "P", MINIFIG: "M", SET: "S" };

/** Key into the /api/bl-weights result for an order item. */
export const weightKey = (it) => `${TYPE_LETTER[it.type] || it.type}|${it.item_no}`;

/**
 * { items, grams, missing } for an order: catalog weight × quantity for every line, plus packaging.
 * `missing` lists the lines BrickLink has no weight for (counted as 0, so weigh the envelope to be sure).
 */
export function orderWeight(order, weights, packaging = DEFAULT_PACKAGING_G) {
  let items = 0;
  const missing = [];
  for (const it of order.items || []) {
    const each = weights[weightKey(it)];
    if (each > 0) items += each * (Number(it.qty) || 0);
    else missing.push(it);
  }
  return { items: Math.round(items * 10) / 10, grams: Math.ceil(items + (Number(packaging) || 0)), missing };
}

/** Catalog weights for the items of the given orders → { "P|3001": 2.35 }. Throws with the server's message. */
export async function fetchWeights(items) {
  const unique = new Map();
  for (const it of items) if (TYPE_LETTER[it.type]) unique.set(weightKey(it), { type: TYPE_LETTER[it.type], item_no: it.item_no });
  const list = [...unique.values()];
  const weights = {};
  for (let i = 0; i < list.length; i += 80) {
    const resp = await fetch("/api/bl-weights", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: list.slice(i, i + 80) }) });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(body.error || `Weight lookup failed (${resp.status}).`);
    Object.assign(weights, body.weights);
  }
  return weights;
}
