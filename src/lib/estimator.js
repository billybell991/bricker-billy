// Browser side of the value estimator: asks the server for a set's BrickLink value (see functions/_lib/estimator.js).

/** { set_no, name, image_url, avg, min, max, qty_sold, source: "sold" | "stock" | "none", kind, barcode? } for a set number or barcode. */
export async function fetchEstimate(query, { fetchImpl = fetch } = {}) {
  let resp;
  try {
    resp = await fetchImpl(`/api/set-estimate?${new URLSearchParams({ q: String(query).trim() })}`, { cache: "no-store" });
  } catch {
    throw new Error("Couldn't reach the price lookup. Check your connection and try again.");
  }
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(body.error || `Price lookup failed (${resp.status}).`);
  return body;
}
